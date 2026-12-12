// Local timing hints only. No recognition, language checks or grading.
const FRAME_MS = 20;
const ECHO_GUARD_MS = 240;
const ONSET_MS = 140;
export const MIN_SPEECH_MS = 500;
const PAUSE_MS = 1700;
const QUIET_MS = 9000;

export function createTurnDetector(rate, onActivity) {
  if (!Number.isFinite(rate) || rate < 8000) throw new RangeError('Unsupported microphone sample rate.');
  const frameSize = Math.round(rate * FRAME_MS / 1000);
  const lowCutoff = 4 * Math.sin(Math.PI * 70 / rate) ** 2;
  let elapsed = 0, inactivity = 0, speechMs = 0, candidate = 0;
  let floor = 0.002, voiced = false, notifiedQuiet = false, speaking = false;
  let used = 0, sum = 0, squares = 0, changes = 0, previous = 0;

  function evaluate(level, roughness) {
    elapsed += FRAME_MS;
    inactivity += FRAME_MS;
    // Skip the prompt tail. Limit calibration so an immediate reply cannot
    // teach the detector to treat an entire answer as background noise.
    if (elapsed <= ECHO_GUARD_MS) {
      floor += 0.25 * (Math.min(level, 0.012) - floor);
      return;
    }
    // Ignore steady hum, broadband hiss and isolated impulses. Use a lower
    // threshold during speech to avoid treating softer syllables as breaks.
    const threshold = voiced ? Math.max(0.004, floor * 1.6) : Math.max(0.007, floor * 2.6);
    const active = level >= threshold && roughness >= lowCutoff && roughness < 1.15;
    if (!active) {
      floor += (level < floor ? 0.12 : 0.025) * (Math.min(level, 0.05) - floor);
      candidate = 0;
      if (inactivity >= 100) voiced = false;
    } else {
      candidate += FRAME_MS;
      if (voiced || candidate >= ONSET_MS) {
        voiced = true;
        speechMs += candidate;
        candidate = inactivity = 0;
        if (!speaking) {
          speaking = true;
          return 'speaking';
        }
      }
    }
    if (speaking && inactivity >= PAUSE_MS) {
      speaking = false;
      return speechMs >= MIN_SPEECH_MS ? 'pause' : 'brief';
    }
    if (!notifiedQuiet && !speechMs && inactivity >= QUIET_MS) {
      notifiedQuiet = true;
      return 'quiet';
    }
  }

  return {
    get speechMs() { return speechMs; },
    resetInactivity() { inactivity = 0; },
    push(samples) {
      // Frames span worklet messages. Count microphone samples, independent
      // of the browser's message delivery timing or the main thread's load.
      for (let i = 0; i < samples.length; i++) {
        const value = Number.isFinite(samples[i]) ? samples[i] : 0;
        sum += value;
        squares += value * value;
        changes += (value - previous) ** 2;
        previous = value;
        if (++used < frameSize) continue;
        const power = Math.max(0, squares - sum * sum / used);
        const event = evaluate(Math.sqrt(power / used), power ? changes / power : 0);
        used = sum = squares = changes = 0;
        if (event) onActivity?.({type:event, speechMs});
      }
    }
  };
}
