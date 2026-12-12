import test from 'node:test';
import assert from 'node:assert/strict';

// A missing module is an explicit missing-feature assertion on the first run.
const media = await import('../src/media.js').catch(() => ({}));

function replaceGlobals(values) {
  const before = new Map();
  for (const [key, value] of Object.entries(values)) {
    before.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  return () => {
    for (const [key, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  };
}

class Track extends EventTarget {
  constructor(kind) { super(); this.kind = kind; this.readyState = 'live'; this.stops = 0; }
  stop() { this.stops++; this.readyState = 'ended'; }
  end() { this.readyState = 'ended'; this.dispatchEvent(new Event('ended')); }
}

function stream() {
  const tracks = [new Track('audio'), new Track('video')];
  return {
    getTracks: () => tracks,
    getAudioTracks: () => tracks.filter(t => t.kind === 'audio'),
    getVideoTracks: () => tracks.filter(t => t.kind === 'video'),
  };
}

class Recorder extends EventTarget {
  static instances = [];
  static empty = false;
  static isTypeSupported(type) { return type === 'video/webm'; }
  constructor(input, options = {}) {
    super(); this.stream = input; this.mimeType = options.mimeType || 'video/webm'; this.state = 'inactive';
    Recorder.instances.push(this);
  }
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    queueMicrotask(() => {
      const event = new Event('dataavailable');
      event.data = new Blob(Recorder.empty ? [] : ['recorded bytes'], { type: this.mimeType });
      this.dispatchEvent(event);
      this.dispatchEvent(new Event('stop'));
    });
  }
  fail() {
    const event = new Event('error');
    event.error = new Error('encoder failed');
    this.dispatchEvent(event);
  }
}

function installMedia(t, overrides = {}) {
  assert.equal(typeof media.createMediaController, 'function', 'createMediaController must be implemented');
  Recorder.instances = []; Recorder.empty = false;
  const input = stream();
  let now = 0;
  const requests = [];
  const restore = replaceGlobals({
    navigator: { mediaDevices: { getUserMedia: async constraints => { requests.push(constraints); return input; } } },
    MediaRecorder: Recorder,
    performance: { now: () => now },
    ...overrides,
  });
  t.after(restore);
  return { input, requests, setNow: n => { now = n; } };
}

function emitChunk(recorder, value) {
  const event = new Event('dataavailable');
  event.data = value instanceof Blob ? value : new Blob([value], { type: recorder.mimeType });
  recorder.dispatchEvent(event);
}

const nextTurn = () => new Promise(resolve => setImmediate(resolve));

test('chunk hooks serialize, include final data, and stop waits for durable acknowledgments', async t => {
  const { setNow } = installMedia(t);
  const received = [];
  let acknowledgeFirst;
  const firstCommit = new Promise(resolve => { acknowledgeFirst = resolve; });
  const controller = media.createMediaController({ onChunk: async chunk => {
    received.push({ ...chunk, text: await chunk.blob.text() });
    if (chunk.index === 0) await firstCommit;
  } });
  await controller.open(); controller.start();
  const recorder = Recorder.instances[0];
  setNow(1000); emitChunk(recorder, 'first');
  setNow(2100); emitChunk(recorder, 'second');
  await nextTurn();
  assert.deepEqual(received.map(chunk => chunk.index), [0]);
  setNow(2300);
  let resolved = false;
  const stopped = controller.stop().then(result => { resolved = true; return result; });
  assert.equal(controller.recording, false);
  assert.equal(recorder.state, 'inactive');
  await nextTurn();
  assert.equal(resolved, false);
  acknowledgeFirst();
  const result = await stopped;
  assert.deepEqual(received.map(chunk => chunk.index), [0, 1, 2]);
  assert.deepEqual(received.map(chunk => chunk.text), ['first', 'second', 'recorded bytes']);
  assert.deepEqual(received.map(chunk => chunk.elapsedMs), [1000, 2100, 2300]);
  assert.ok(received.every(chunk => chunk.mimeType === 'video/webm'));
  assert.equal(await result.blob.text(), 'firstsecondrecorded bytes');
  controller.dispose();
});

test('empty recorder events do not consume recovery chunk indexes', async t => {
  installMedia(t);
  const received = [];
  const controller = media.createMediaController({ onChunk: async chunk => received.push(chunk) });
  await controller.open(); controller.start();
  emitChunk(Recorder.instances[0], new Blob([]));
  emitChunk(Recorder.instances[0], 'one');
  await controller.stop();
  assert.deepEqual(received.map(chunk => chunk.index), [0, 1]);
  controller.dispose();
});

test('a failed final chunk acknowledgment cannot report a completed recording', async t => {
  installMedia(t);
  const errors = [], states = [];
  const controller = media.createMediaController({
    onChunk: async () => { throw new Error('Final transaction failed'); },
    onError: error => errors.push(error), onState: state => states.push(state.state)
  });
  await controller.open(); controller.start();
  assert.equal(await controller.stop(), null);
  assert.equal(errors[0].code, 'recovery-failed');
  assert.equal(states.includes('stopped'), false);
  controller.dispose();
});

test('each new recorder starts a separate zero-based chunk sequence and clock', async t => {
  const { setNow } = installMedia(t);
  const received = [];
  const controller = media.createMediaController({ onChunk: async chunk => received.push(chunk) });
  await controller.open(); controller.start();
  setNow(1000);
  await controller.stop();
  setNow(5000);
  controller.start();
  setNow(5300);
  await controller.stop();
  assert.deepEqual(received.map(chunk => chunk.index), [0, 0]);
  assert.deepEqual(received.map(chunk => chunk.elapsedMs), [1000, 300]);
  controller.dispose();
});

test('a failed chunk acknowledgment stops capture and retains previously handed-off chunks', async t => {
  const { input } = installMedia(t);
  const committed = [], received = [], errors = [], states = [];
  const controller = media.createMediaController({
    onError: error => errors.push(error), onState: state => states.push(state.state),
    onChunk: async chunk => {
      received.push(chunk.index);
      if (chunk.index === 1) throw new Error('IndexedDB transaction aborted');
      committed.push(await chunk.blob.text());
    }
  });
  await controller.open(); controller.start();
  emitChunk(Recorder.instances[0], 'durable first');
  await nextTurn();
  emitChunk(Recorder.instances[0], 'failed second');
  await nextTurn();
  assert.equal(controller.recording, false);
  assert.ok(input.getTracks().every(track => track.readyState === 'ended'));
  assert.equal(await controller.stop(), null);
  assert.equal(errors[0].code, 'recovery-failed');
  assert.deepEqual(received, [0, 1, 2]);
  assert.ok(committed.includes('durable first'));
  assert.equal(states.includes('stopped'), false);
  controller.dispose();
});

test('device failure drains pending and final hooks without returning a complete recording', async t => {
  const { input } = installMedia(t);
  const received = [];
  let acknowledge;
  const gate = new Promise(resolve => { acknowledge = resolve; });
  const controller = media.createMediaController({ onChunk: async chunk => {
    received.push(chunk.index);
    if (chunk.index === 0) await gate;
  } });
  await controller.open(); controller.start();
  emitChunk(Recorder.instances[0], 'before disconnect');
  emitChunk(Recorder.instances[0], 'queued before disconnect');
  input.getAudioTracks()[0].end();
  assert.equal(controller.recording, false);
  assert.ok(input.getTracks().every(track => track.readyState === 'ended'));
  let resolved = false;
  const stopped = controller.stop().then(result => { resolved = true; return result; });
  await nextTurn();
  assert.equal(resolved, false);
  acknowledge();
  assert.equal(await stopped, null);
  assert.deepEqual(received, [0, 1, 2]);
  controller.dispose();
});

test('a recorder timeout still waits for an already pending chunk transaction', async t => {
  installMedia(t);
  let acknowledge;
  const gate = new Promise(resolve => { acknowledge = resolve; });
  const errors = [];
  const controller = media.createMediaController({ onChunk: () => gate, onError: error => errors.push(error) });
  await controller.open(); controller.start();
  emitChunk(Recorder.instances[0], 'durable when acknowledged');
  Recorder.instances[0].stop = function () { this.state = 'inactive'; };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let resolved = false;
  const stopped = controller.stop().then(result => { resolved = true; return result; });
  t.mock.timers.tick(3000);
  await nextTurn();
  assert.equal(resolved, false);
  acknowledge();
  assert.equal(await stopped, null);
  assert.equal(errors[0].code, 'recording-timeout');
  controller.dispose();
});

test('durability backpressure stops capture visibly while accepted chunks drain', async t => {
  const { input } = installMedia(t);
  let acknowledge;
  const gate = new Promise(resolve => { acknowledge = resolve; });
  const received = [], errors = [];
  const controller = media.createMediaController({
    onError: error => errors.push(error),
    onChunk: async chunk => { received.push(chunk.index); if (chunk.index === 0) await gate; }
  });
  await controller.open(); controller.start();
  const bytes = new Blob([new Uint8Array(8 * 1024 * 1024)], { type: 'video/webm' });
  emitChunk(Recorder.instances[0], bytes);
  emitChunk(Recorder.instances[0], bytes);
  emitChunk(Recorder.instances[0], bytes);
  assert.equal(controller.recording, false);
  assert.ok(input.getTracks().every(track => track.readyState === 'ended'));
  acknowledge();
  assert.equal(await controller.stop(), null);
  assert.equal(errors[0].code, 'recovery-backpressure');
  assert.deepEqual(received, [0, 1, 2, 3]);
  controller.dispose();
});

test('does not request devices until open is explicitly called', async t => {
  const { requests, input } = installMedia(t);
  const controller = media.createMediaController();
  assert.equal(requests.length, 0);
  assert.equal(controller.stream, null);
  assert.equal(await controller.open({ camera: false }), input);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].video, false);
  assert.equal(requests[0].audio, true);
  controller.dispose();
});

test('a failed camera check waits for an explicit microphone-only choice, then captures Opus without camera access', async t => {
  const requests = [], input = stream(), chunks = [];
  input.getTracks().pop();
  class AudioRecorder extends Recorder {
    static isTypeSupported(type) { return type === 'audio/webm;codecs=opus'; }
  }
  installMedia(t, {
    navigator:{mediaDevices:{getUserMedia:async constraints => {
      requests.push(constraints);
      if (constraints.video) throw Object.assign(new Error('Missing camera'), {name:'NotFoundError'});
      return input;
    }}},
    MediaRecorder:AudioRecorder
  });
  const controller = media.createMediaController({onChunk:chunk => chunks.push(chunk)});
  await assert.rejects(controller.open(), /audio only/);
  assert.deepEqual(requests,[{audio:true,video:true}]);
  assert.equal(Recorder.instances.length,0);
  await controller.open({camera:false});
  assert.deepEqual(requests[1],{audio:true,video:false});
  assert.equal(controller.stream.getVideoTracks().length,0);
  assert.equal(Recorder.instances.length,0);
  controller.start();
  const result = await controller.stop();
  assert.equal(chunks.length,1);
  assert.equal(chunks[0].mimeType,'audio/webm;codecs=opus');
  assert.equal(result.blob.type,'audio/webm;codecs=opus');
  assert.equal(await result.blob.text(),'recorded bytes');
  controller.dispose();
  assert.equal(input.getAudioTracks()[0].readyState,'ended');
});

test('microphone-only capture stops unexpected camera tracks and keeps an audio container label', async t => {
  const {input} = installMedia(t);
  const controller = media.createMediaController();
  await controller.open({camera:false});
  assert.equal(input.getVideoTracks()[0].readyState,'ended');
  controller.start();
  assert.equal((await controller.stop()).mimeType,'audio/webm');
  controller.dispose();
});

test('microphone-only permission errors do not request permission for the camera', async t => {
  installMedia(t, {navigator:{mediaDevices:{getUserMedia:async () => {throw Object.assign(new Error(),{name:'NotAllowedError'});}}}});
  const controller = media.createMediaController();
  await assert.rejects(controller.open({camera:false}), error => /microphone/.test(error.message) && !/camera/.test(error.message));
  assert.equal(controller.stream, null);
  controller.dispose();
});

test('clock advances without recorder events; repeated stop shares one nonempty result', async t => {
  const { setNow } = installMedia(t);
  const states = [];
  const controller = media.createMediaController({ onState: state => states.push(state.state) });
  await controller.open(); controller.start();
  setNow(2100);
  assert.equal(controller.elapsedMs(), 2100);
  assert.equal(controller.recording, true);
  const [first, second] = await Promise.all([controller.stop(), controller.stop()]);
  assert.equal(first, second);
  assert.ok(first.blob.size > 0);
  assert.equal(first.durationMs, 2100);
  setNow(3000);
  assert.equal(controller.elapsedMs(), 2100);
  assert.equal(controller.recording, false);
  assert.ok(states.includes('recording'));
  assert.ok(states.includes('stopped'));
  controller.dispose();
});

test('denied devices surface a useful error and never report ready', async t => {
  const denied = new Error('blocked'); denied.name = 'NotAllowedError';
  installMedia(t, { navigator: { mediaDevices: { getUserMedia: async () => { throw denied; } } } });
  const errors = [], states = [];
  const controller = media.createMediaController({ onError: e => errors.push(e), onState: s => states.push(s.state) });
  await assert.rejects(controller.open(), /permission|allow/i);
  assert.equal(errors[0].code, 'permission-denied');
  assert.equal(states.includes('ready'), false);
  assert.equal(controller.stream, null);
});

test('encoder errors notify the UI and cannot return successful recording', async t => {
  installMedia(t);
  const errors = [], states = [];
  const controller = media.createMediaController({ onError: e => errors.push(e), onState: s => states.push(s.state) });
  await controller.open(); controller.start();
  Recorder.instances[0].fail();
  assert.equal(await controller.stop(), null);
  assert.equal(controller.recording, false);
  assert.equal(errors[0].code, 'recording-failed');
  assert.ok(states.includes('error'));
  controller.dispose();
});

test('error callbacks observe capture already stopped', async t => {
  installMedia(t);
  let activeWhenReported;
  const controller = media.createMediaController({ onError: () => { activeWhenReported = controller.recording; } });
  await controller.open(); controller.start();
  Recorder.instances[0].fail();
  assert.equal(activeWhenReported, false);
  controller.dispose();
});

test('an unsolicited recorder stop is an interruption, not successful completion', async t => {
  installMedia(t);
  const errors = [];
  const controller = media.createMediaController({ onError: e => errors.push(e) });
  await controller.open(); controller.start();
  Recorder.instances[0].stop();
  await Promise.resolve();
  assert.equal(await controller.stop(), null);
  assert.equal(errors[0].code, 'recording-interrupted');
  controller.dispose();
});

test('a new recording cannot start while previous media is still being finalized', async t => {
  installMedia(t);
  const controller = media.createMediaController();
  await controller.open(); controller.start();
  const stopping = controller.stop();
  assert.throws(() => controller.start(), /finish|saving/i);
  await assert.rejects(controller.open(), /finish/i);
  await stopping;
  controller.start();
  assert.ok((await controller.stop()).blob.size > 0);
  controller.dispose();
});

test('disposing suppresses late recording events from a screen that has been left', async t => {
  installMedia(t);
  const states = [];
  const controller = media.createMediaController({ onState: s => states.push(s.state) });
  await controller.open(); controller.start();
  controller.dispose();
  await controller.stop();
  assert.equal(states.at(-1), 'closed');
});

test('a recorder that never finishes resolves as failure within a bounded time', async t => {
  installMedia(t);
  const errors = [];
  const controller = media.createMediaController({ onError: e => errors.push(e) });
  await controller.open(); controller.start();
  Recorder.instances[0].stop = function () { this.state = 'inactive'; };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stopping = controller.stop();
  t.mock.timers.tick(3000);
  assert.equal(await stopping, null);
  assert.equal(errors[0].code, 'recording-timeout');
  controller.dispose();
});

test('empty data does not become a successful saved recording', async t => {
  installMedia(t); Recorder.empty = true;
  const errors = [];
  const controller = media.createMediaController({ onError: e => errors.push(e) });
  await controller.open(); controller.start();
  assert.equal(await controller.stop(), null);
  assert.equal(errors[0].code, 'empty-recording');
  controller.dispose();
});

test('unexpected device ending reports an interruption and closes remaining tracks', async t => {
  const { input } = installMedia(t);
  const errors = [];
  const controller = media.createMediaController({ onError: e => errors.push(e) });
  await controller.open(); controller.start();
  input.getAudioTracks()[0].end();
  assert.equal(controller.recording, false);
  assert.equal(errors[0].code, 'device-disconnected');
  assert.equal(await controller.stop(), null);
  assert.ok(input.getTracks().every(track => track.readyState === 'ended'));
  controller.dispose();
});

test('dispose stops every track and a late device-open result cannot resurrect capture', async t => {
  let resolveOpen;
  const lateStream = stream();
  installMedia(t, { navigator: { mediaDevices: { getUserMedia: () => new Promise(resolve => { resolveOpen = resolve; }) } } });
  const controller = media.createMediaController();
  const opening = controller.open();
  controller.dispose();
  resolveOpen(lateStream);
  await assert.rejects(opening, /cancel|closed/i);
  assert.ok(lateStream.getTracks().every(track => track.readyState === 'ended'));
  assert.equal(controller.stream, null);
});

function installSpeech(t, voices, speak) {
  assert.equal(typeof media.speakSpanish, 'function', 'speakSpanish must be implemented');
  const synthesis = new EventTarget();
  synthesis.getVoices = () => voices;
  synthesis.speak = utterance => speak?.(utterance);
  synthesis.cancel = () => {};
  const restore = replaceGlobals({ speechSynthesis: synthesis, SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } } });
  t.after(() => { media.cancelSpeech?.(); restore(); });
  return synthesis;
}

test('Spanish speech chooses a local voice and resolves only after successful playback', async t => {
  let selected;
  installSpeech(t, [
    { name: 'Remote Spanish', lang: 'es-ES', localService: false },
    { name: 'Local Spanish', lang: 'es-MX', localService: true },
  ], utterance => { selected = utterance.voice; queueMicrotask(() => utterance.onend()); });
  const result = await media.speakSpanish('Hola, ¿cómo estás?');
  assert.equal(selected.localService, true);
  assert.equal(result.spoken, true);
  assert.equal(result.voiceName, 'Local Spanish');
});

test('remote-only Spanish voices are never invoked', async t => {
  let calls = 0;
  installSpeech(t, [{ name: 'Online', lang: 'es-ES', localService: false }], () => calls++);
  const result = await media.speakSpanish('Hola');
  assert.equal(result.spoken, false);
  assert.match(result.reason, /local|device/i);
  assert.equal(calls, 0);
});

test('speech errors return caption fallback, not a successful spoken result', async t => {
  installSpeech(t, [{ name: 'Local', lang: 'es-ES', localService: true }], utterance => queueMicrotask(() => utterance.onerror({ error: 'synthesis-failed' })));
  const result = await media.speakSpanish('Hola');
  assert.equal(result.spoken, false);
  assert.match(result.reason, /play|voice|speech/i);
});

test('cancel resolves an unfinished utterance and does not leave callers waiting', async t => {
  installSpeech(t, [{ name: 'Local', lang: 'es-ES', localService: true }]);
  const speaking = media.speakSpanish('Hola');
  await Promise.resolve();
  media.cancelSpeech();
  assert.deepEqual(await speaking, { spoken: false, reason: 'cancelled' });
});

test('cancel also resolves while waiting for voices', async t => {
  installSpeech(t, []);
  const speaking = media.speakSpanish('Hola');
  media.cancelSpeech();
  assert.deepEqual(await speaking, { spoken: false, reason: 'cancelled' });
});

test('speech without an end event times out with a fallback', async t => {
  installSpeech(t, [{ name: 'Local', lang: 'es-ES', localService: true }]);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const speaking = media.speakSpanish('Hola');
  await Promise.resolve();
  t.mock.timers.tick(40000);
  const result = await speaking;
  assert.equal(result.spoken, false);
  assert.match(result.reason, /time/i);
});
