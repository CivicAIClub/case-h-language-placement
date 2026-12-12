import {PROMPTS} from './examples.js';

export const SOL_GREETING = '¡Hola! Soy Sol. Vamos a conversar un poco en español.';
export const STUDENT_PROMPTS = new Map(PROMPTS.filter(prompt => !prompt.activityId).map(prompt => [prompt.id, prompt.es]));
export function solAudioUrl(id) {
  if (id !== 'greeting' && !STUDENT_PROMPTS.has(id)) return null;
  return '/case-h-language-placement/assets/sol-' + id + '-v1.mp3';
}

// One audio element, reused for every clip of one kind (the guide's lines, or the passages).
// Safari lets an element play sound by itself only after it has played once from a tap, so
// unlock() runs inside the Start conversation tap. Then the guide can ask each question out
// loud without another tap. The unlock plays muted and is paused straight away.
export function createGuideAudio(make = () => new Audio()) {
  let element = null, unlocking = null;
  const get = () => element ??= make();
  return {
    get element() { return get(); },
    createAudio: url => {
      const audio = get();
      unlocking = null;
      audio.muted = false;
      audio.src = url;
      return audio;
    },
    unlock(url) {
      const audio = get();
      if (!audio.paused || !url) return;
      const token = unlocking = {};
      try {
        audio.muted = true;
        audio.src = url;
        Promise.resolve(audio.play()).then(() => { if (unlocking === token) audio.pause(); }, () => {})
          .finally(() => { if (unlocking === token) { audio.muted = false; unlocking = null; } });
      } catch { audio.muted = false; unlocking = null; }
    }
  };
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
