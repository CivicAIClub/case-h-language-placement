import {PROMPTS} from './examples.js';
import {listeningAudioUrl} from './listening.js';

export const SOL_GREETING = '¡Hola! Soy Sol. Vamos a conversar un poco en español.';
export const STUDENT_PROMPTS = new Map(PROMPTS.filter(prompt => !prompt.activityId).map(prompt => [prompt.id, prompt.es]));
export function solAudioUrl(id) {
  if (id !== 'greeting' && !STUDENT_PROMPTS.has(id)) return null;
  return '/assets/sol-' + id + '-v1.mp3';
}

// Only the local server advertises alternate audio. Keep the original URL helpers
// independent of the page so public builds and faculty materials stay reproducible.
const LOCAL_VOICE = 'elevenlabs-v1';
const ORIGINAL_VOICE = 'original-v1';
export function createVoiceRouting(doc) {
  const enabled = doc.querySelector('meta[name="habla-voice"]')?.content === LOCAL_VOICE;
  const subset = doc.querySelector('meta[name="habla-voice-clips"]')?.content;
  const knownClip = id => solAudioUrl(id) || listeningAudioUrl(id);
  const available = subset == null ? null :
    new Set(subset.split(',').map(id => id.trim()).filter(knownClip));
  const selection = enabled ? {voiceEdition:LOCAL_VOICE, ...(available && {voiceClips:[...available]})} :
    {voiceEdition:ORIGINAL_VOICE};

  function forStart(invitation) {
    // A new or previously unversioned, unused invitation takes today's selection.
    // Once started, a legacy attempt without an edition keeps its original voice.
    if (!invitation?.voiceEdition && !invitation?.studentStarted) return selection;
    if (invitation.voiceEdition !== LOCAL_VOICE) return {voiceEdition:ORIGINAL_VOICE};
    return {voiceEdition:LOCAL_VOICE, ...(Array.isArray(invitation.voiceClips) &&
      {voiceClips:invitation.voiceClips.filter(knownClip)})};
  }

  function bundled(conditions) {
    return enabled && conditions?.voiceEdition === LOCAL_VOICE;
  }

  function url(id, conditions = selection) {
    const original = knownClip(id);
    if (!original || !bundled(conditions) || (available && !available.has(id)) ||
        (conditions.voiceClips != null && (!Array.isArray(conditions.voiceClips) || !conditions.voiceClips.includes(id)))) return original;
    return '/assets/local-voice/' + (solAudioUrl(id) ? 'sol-' : 'listening-') + id + '.mp3';
  }
  return {forStart, bundled, url};
}

// The studio awaits each question. Stopping the player's audio clears its callbacks,
// so cancellation also has to settle the waiting UI.
export function playStudioClip(player, url, signal) {
  if (signal.aborted || !url) return Promise.resolve({spoken:false});
  return new Promise(resolve => {
    const finish = spoken => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', stop);
      resolve({spoken});
    };
    const stop = () => { player.stop(); finish(false); };
    const timeout = setTimeout(stop, 30000);
    signal.addEventListener('abort', stop, {once:true});
    player.play(url, event => {
      if (event !== 'start') finish(event === 'complete');
    });
  });
}

// The graph ends at the analyser. A student's microphone is never connected to a speaker.
export function createMicMeter(browser = globalThis) {
  let context, stream, fill, feedback, frame = null;
  let detected = false, lastLevel = '';
  function stop() {
    if (frame !== null) browser.cancelAnimationFrame(frame);
    if (context) context.close().catch(() => {});
    context = stream = fill = feedback = frame = null;
    detected = false;
    lastLevel = '';
  }
  function attach(input, meter, label) {
    if (!input || !meter) { stop(); return; }
    const newStream = stream !== input;
    if (newStream) stop();
    if (fill !== meter.firstElementChild || feedback !== label) {
      lastLevel = '';
      meter.hidden = false;
      label.textContent = detected ? 'Microphone input detected' : 'Say a few words to test your microphone';
    }
    fill = meter.firstElementChild;
    feedback = label;
    if (!newStream) return;
    stream = input;
    function unavailable() {
      if (stream !== input) return;
      fill.parentElement.hidden = true;
      feedback.textContent = 'Microphone connected. The level check is unavailable.';
      stop();
    }
    try {
      context = new browser.AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(input).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const reduced = browser.matchMedia('(prefers-reduced-motion: reduce)');
      let lastSample = -Infinity, signalSamples = 0;
      function draw(now) {
        if (stream !== input) return;
        if (now - lastSample >= 40) {
          lastSample = now;
          analyser.getFloatTimeDomainData(samples);
          const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
          if (!detected) {
            signalSamples = rms >= .012 ? signalSamples + 1 : 0;
            if (signalSamples >= 3) {
              detected = true;
              feedback.textContent = 'Microphone input detected';
            }
          }
          const level = reduced.matches ? (detected ? '1' : '0') : Math.min(1, rms * 7).toFixed(2);
          if (level !== lastLevel) {
            fill.style.transform = 'scaleX(' + level + ')';
            lastLevel = level;
          }
        }
        frame = browser.requestAnimationFrame(draw);
      }
      context.resume().catch(unavailable);
      frame = browser.requestAnimationFrame(draw);
    } catch { unavailable(); }
  }
  return {attach,stop};
}
