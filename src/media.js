// Local-only capture and speech. Calling this module never opens a device.
const now = () => globalThis.performance?.now?.() ?? Date.now();

function errorWithCode(message, code, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = code;
  return error;
}

function deviceError(error, camera) {
  if (typeof error?.code === 'string' && error.code) return error;
  const devices = camera ? 'camera and microphone' : 'microphone';
  const known = {
    NotAllowedError: [`Allow ${devices} access in this browser, then try again.`, 'permission-denied'],
    PermissionDeniedError: [`Allow ${devices} access in this browser, then try again.`, 'permission-denied'],
    NotFoundError: [camera ? 'Check your microphone and camera, or choose audio only.' : 'Connect a microphone and try again.', 'device-not-found'],
    NotReadableError: [camera ? 'The camera or microphone is busy. Close the other app and try again.' : 'The microphone is busy. Close the other app and try again.', 'device-busy'],
    OverconstrainedError: ['This device cannot provide the requested camera or microphone. Try another device.', 'device-unsupported'],
    SecurityError: ['Device access is blocked. Open this prototype on localhost in a supported browser.', 'device-blocked'],
  };
  const [message, code] = known[error?.name] || [`Check ${devices} permissions in this browser and try again.`, 'device-failed'];
  return errorWithCode(message, code, error);
}

export function createMediaController({ onError = () => {}, onState = () => {}, onChunk } = {}) {
  let input = null;
  let recorder = null;
  let active = false;
  let closed = false;
  let generation = 0;
  let started = null;
  let ended = null;
  let resultPromise = null;
  let operation = null;
  let trackListeners = [];
  const chunkHook = typeof onChunk === 'function' ? onChunk : null;
  const MAX_PENDING_BYTES = 16 * 1024 * 1024;

  const emit = event => {
    if (closed && event.state !== 'closed') return;
    try { onState(event); } catch { /* UI callbacks cannot prevent cleanup. */ }
  };
  const report = error => {
    if (!closed) {
      try { onError(error); } catch { /* Still release the capture resources. */ }
    }
    emit({ state: 'error', message: error.message, code: error.code });
    return error;
  };
  const removeTrackListeners = () => {
    for (const [track, listener] of trackListeners) track.removeEventListener?.('ended', listener);
    trackListeners = [];
  };
  const releaseTracks = () => {
    removeTrackListeners();
    for (const track of input?.getTracks?.() || []) {
      try { track.stop(); } catch { /* Continue releasing other tracks. */ }
    }
    input = null;
  };
  const elapsedMs = () => started === null ? 0 : Math.max(0, Math.round((ended ?? now()) - started));

  function abortRecording(error) {
    if (operation) operation.abort(error);
    else { active = false; releaseTracks(); report(error); }
  }

  async function open({ camera = true } = {}) {
    if (closed) throw errorWithCode('This media session is closed. Start a new practice session.', 'closed');
    if (active || operation) throw errorWithCode('Wait for the current recording to finish before changing devices.', 'recording-active');
    const requestGeneration = ++generation;
    releaseTracks();
    emit({ state: 'opening' });
    let next;
    try {
      const devices = globalThis.navigator?.mediaDevices;
      if (!devices?.getUserMedia) throw errorWithCode('Device access is unavailable. Use HTTPS or localhost in a supported browser.', 'unsupported');
      next = await devices.getUserMedia({ audio: true, video: Boolean(camera) });
      if (closed || requestGeneration !== generation) {
        for (const track of next.getTracks()) track.stop();
        throw errorWithCode('Device request cancelled because this media session was closed or replaced.', 'cancelled');
      }
      // A microphone-only choice must never leave an extra camera track running.
      if (!camera) for (const track of next.getVideoTracks?.() || []) {
        track.stop();
        next.removeTrack?.(track);
      }
      const hasAudio = next.getAudioTracks?.().some(track => track.readyState === 'live');
      const hasVideo = next.getVideoTracks?.().some(track => track.readyState === 'live');
      if (!hasAudio || (camera && !hasVideo)) {
        for (const track of next.getTracks()) track.stop();
        throw errorWithCode(camera ? 'The microphone or camera did not start. Check your devices or choose audio only.' : 'The microphone did not start. Check the device and try again.', 'device-not-found');
      }
      input = next;
      for (const track of input.getTracks()) {
        const listener = () => abortRecording(errorWithCode(`The ${camera ? 'camera or microphone' : 'microphone'} disconnected. Capture stopped. Previously received clips are being preserved.`, 'device-disconnected'));
        track.addEventListener?.('ended', listener);
        trackListeners.push([track, listener]);
      }
      emit({ state: 'ready' });
      return input;
    } catch (cause) {
      const error = deviceError(cause, camera);
      if (error.code !== 'cancelled') report(error);
      throw error;
    }
  }

  function start({guided = false} = {}) {
    if (active) return true;
    if (operation) throw errorWithCode('Wait for the previous recording to finish saving before starting again.', 'recording-settling');
    if (closed || !input) throw report(errorWithCode('Turn on the camera and microphone before recording.', 'not-ready'));
    const Constructor = globalThis.MediaRecorder;
    if (!Constructor) throw report(errorWithCode('This browser cannot record media. Use a recent supported browser or continue without a recording.', 'recording-unsupported'));

    const video = input.getVideoTracks?.().some(track => track.readyState === 'live');
    const types = video
      ? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
      : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];
    const mimeType = types.find(type => Constructor.isTypeSupported?.(type));
    try {
      const options = mimeType ? { mimeType } : {};
      // Keep longer guided interviews within the existing recording budget.
      if (guided) {
        options.audioBitsPerSecond = 64000;
        if (video) options.videoBitsPerSecond = 1250000;
      }
      recorder = new Constructor(input, options);
    } catch (cause) {
      throw report(errorWithCode('The browser could not start its recorder. Try another browser or continue without recording.', 'recording-unsupported', cause));
    }

    const current = recorder;
    const chunks = [];
    let finished = false;
    let draining = false;
    let stopSeen = false;
    let failure = null;
    let stopTimer = null;
    let hookTail = Promise.resolve();
    let pendingBytes = 0;
    let chunkIndex = 0;
    let resolveResult;
    resultPromise = new Promise(resolve => { resolveResult = resolve; });
    started = now(); ended = null;
    const recordingType = blob => {
      const type = current.mimeType || blob?.type || mimeType || (video ? 'video/webm' : 'audio/webm');
      // Some recorders report an audio-only MP4/WebM container as video.
      return video ? type : type.replace(/^video\//i, 'audio/');
    };

    const cleanup = () => {
      clearTimeout(stopTimer); stopTimer = null;
      current.removeEventListener('dataavailable', onData);
      current.removeEventListener('stop', onStop);
      current.removeEventListener('error', onRecorderError);
    };
    const finish = result => {
      if (finished) return;
      finished = true;
      active = false;
      ended ??= now();
      cleanup();
      operation = null;
      resolveResult(result);
      if (result) emit({ state: 'stopped', durationMs: result.durationMs });
    };
    const fail = error => {
      if (finished || failure) return;
      failure = error;
      ended ??= now();
      active = false;
      releaseTracks();
      report(error);
    };
    const drain = async () => {
      if (draining || finished) return;
      draining = true;
      // A recorder stop event follows its final data event. A timed-out recorder
      // loses any later tail; callbacks for data already accepted still drain.
      cleanup();
      await hookTail;
      if (failure) { finish(null); return; }
      const type = recordingType(chunks[0]);
      const blob = new Blob(chunks, { type });
      if (!blob.size) {
        fail(errorWithCode('The browser produced an empty recording. Check your devices and try again.', 'empty-recording'));
        finish(null);
        return;
      }
      finish({ blob, mimeType: type, durationMs: elapsedMs() });
    };
    const requestStop = () => {
      if (finished || stopSeen) return;
      ended ??= now();
      active = false;
      if (!stopTimer) stopTimer = setTimeout(() => {
        fail(errorWithCode('The recorder did not finish in time. Only previously acknowledged recovery chunks may be available.', 'recording-timeout'));
        stopSeen = true;
        drain();
      }, 2500);
      try {
        if (current.state !== 'inactive') current.stop();
      } catch (cause) {
        fail(errorWithCode('The recorder could not finish. Previously received recovery chunks are retained for review.', 'recording-failed', cause));
        stopSeen = true;
        drain();
      }
    };
    const abort = error => {
      if (finished) return;
      fail(error);
      requestStop();
    };
    const onData = event => {
      if (finished || stopSeen || !(event.data?.size > 0)) return;
      const blob = event.data;
      chunks.push(blob);
      if (!chunkHook) return;
      const payload = { blob, index: chunkIndex++, mimeType: recordingType(blob), elapsedMs: elapsedMs() };
      pendingBytes += blob.size;
      // Recoverable chunks must be handed off in order, even after another hook
      // fails or a device disconnects. The caller retains its own retry buffer.
      hookTail = hookTail.then(async () => {
        try { await chunkHook(payload); }
        catch (cause) { abort(errorWithCode('Recovery storage could not acknowledge a recording chunk. Capture stopped; keep this page open to retry or download retained work.', 'recovery-failed', cause)); }
        finally { pendingBytes -= blob.size; }
      });
      if (pendingBytes > MAX_PENDING_BYTES) {
        abort(errorWithCode('Recovery storage is falling behind. Capture stopped while received chunks finish saving; review the last durable save point.', 'recovery-backpressure'));
      }
    };
    const onStop = () => {
      if (finished || stopSeen) return;
      stopSeen = true;
      ended ??= now();
      if (active) fail(errorWithCode('Recording stopped unexpectedly. Previously received recovery chunks are retained; a complete recording was not confirmed.', 'recording-interrupted'));
      active = false;
      drain();
    };
    const onRecorderError = event => abort(errorWithCode('Recording failed. Previously received recovery chunks are retained; a complete recording was not confirmed.', 'recording-failed', event.error));
    operation = { abort, requestStop };
    current.addEventListener('dataavailable', onData);
    current.addEventListener('stop', onStop);
    current.addEventListener('error', onRecorderError);
    try {
      current.start(1000);
      active = true;
      emit({ state: 'recording' });
      return true;
    } catch (cause) {
      const error = errorWithCode('The recorder could not begin. Check the device and try again.', 'recording-failed', cause);
      fail(error);
      stopSeen = true;
      drain();
      throw error;
    }
  }

  function stop() {
    operation?.requestStop();
    return resultPromise || Promise.resolve(null);
  }

  function dispose() {
    if (closed) return;
    closed = true;
    generation++;
    // Dispose closes devices immediately. stop() still waits for durable hooks;
    // callers preserving data should await it before starting another session.
    stop();
    releaseTracks();
    emit({ state: 'closed' });
  }

  return { open, start, stop, dispose, elapsedMs, get stream() { return input; }, get recording() { return active; } };
}

let activeSpeech = null;

export function cancelSpeech() {
  const pending = activeSpeech;
  activeSpeech = null;
  pending?.cancel();
  try { globalThis.speechSynthesis?.cancel(); } catch { /* No queued speech remains in our state. */ }
}

export function speakSpanish(text) {
  cancelSpeech();
  if (typeof text !== 'string' || !text.trim()) return Promise.resolve({ spoken: false, reason: 'No question text to read.' });
  const synthesis = globalThis.speechSynthesis;
  const Utterance = globalThis.SpeechSynthesisUtterance;
  if (!synthesis || !Utterance) return Promise.resolve({ spoken: false, reason: 'Speech is unavailable in this browser. Read the question on screen.' });

  return new Promise(resolve => {
    let finished = false;
    let timer;
    let voicesListener;
    let utterance;
    const finish = result => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (voicesListener) synthesis.removeEventListener?.('voiceschanged', voicesListener);
      if (utterance) { utterance.onend = null; utterance.onerror = null; }
      if (activeSpeech === operation) activeSpeech = null;
      resolve(result);
    };
    const operation = { cancel: () => finish({ spoken: false, reason: 'cancelled' }) };
    activeSpeech = operation;

    const getLocalVoice = () => {
      let voices;
      try { voices = synthesis.getVoices(); } catch { return null; }
      return voices.find(voice => /^es(?:[-_]|$)/i.test(voice.lang || '') && voice.localService === true) || null;
    };

    const play = voice => {
      if (finished) return;
      clearTimeout(timer);
      if (voicesListener) synthesis.removeEventListener?.('voiceschanged', voicesListener);
      try {
        utterance = new Utterance(text);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.rate = 0.9;
        utterance.onend = () => finish({ spoken: true, voiceName: voice.name });
        utterance.onerror = () => finish({ spoken: false, reason: 'The local voice could not play. Read the question on screen.' });
        const maxMs = Math.min(30000, Math.max(8000, text.length * 110));
        timer = setTimeout(() => {
          finish({ spoken: false, reason: 'Speech timed out. Read the question on screen.' });
          try { synthesis.cancel(); } catch { /* Already finished locally. */ }
        }, maxMs);
        synthesis.speak(utterance);
      } catch {
        finish({ spoken: false, reason: 'The local voice could not play. Read the question on screen.' });
      }
    };

    const voice = getLocalVoice();
    if (voice) { play(voice); return; }
    voicesListener = () => { const available = getLocalVoice(); if (available) play(available); };
    synthesis.addEventListener?.('voiceschanged', voicesListener);
    timer = setTimeout(() => {
      const available = getLocalVoice();
      if (available) play(available);
      else finish({ spoken: false, reason: 'No local Spanish voice is installed on this device. Read the question on screen.' });
    }, 700);
  });
}
