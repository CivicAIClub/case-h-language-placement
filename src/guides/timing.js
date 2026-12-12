// Lines up the mouth shapes from visemes.js with the loudness of a recording.
//
// 1. loudnessFromSamples() turns the decoded audio into one loudness value per 10 ms.
// 2. speechSegments() finds the stretches of speech between silences.
// 3. buildTimeline() spreads the text's mouth shapes over the speech, so that commas and
//    full stops land in the silences, and returns a list of cues (time + shape).
// 4. sampleTimeline() is called on every animation frame with the audio's current time.
//
// Nothing here is timed by hand, so any new clip works as long as we know its text.
import {phrases, spanishToShapes} from './visemes.js';

export const FRAME_MS = 10;
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';   // 36 loudness steps, one character each

export function loudnessFromSamples(samples, sampleRate, frameMs = FRAME_MS) {
  const size = Math.max(1, Math.round(sampleRate * frameMs / 1000));
  const frames = Math.ceil(samples.length / size);
  const rms = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0, count = 0;
    for (let index = frame * size; index < Math.min(samples.length, (frame + 1) * size); index++) { sum += samples[index] ** 2; count++; }
    rms[frame] = Math.sqrt(sum / Math.max(1, count));
  }
  const reference = percentile(rms, .98) || 1;
  // A gentle curve so quiet syllables still open the mouth a little.
  return rms.map(value => Math.min(1, value / reference) ** .7);
}

export function encodeLoudness(levels) {
  return Array.from(levels, value => DIGITS[Math.max(0, Math.min(35, Math.round(value * 35)))]).join('');
}

export function decodeLoudness(text) {
  return Float32Array.from(String(text), ch => Math.max(0, DIGITS.indexOf(ch)) / 35);
}

function percentile(values, fraction) {
  if (!values.length) return 0;
  const sorted = Float32Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
}

// Stretches of speech. Short dips (the closure before a "p" or "t") are bridged over;
// the mouth still closes during them because it follows the loudness frame by frame.
export function speechSegments(levels, frameMs = FRAME_MS, {bridgeMs = 90, shortestMs = 40} = {}) {
  const floor = percentile(levels, .1), peak = Math.max(percentile(levels, .95), floor + .2);
  const threshold = floor + .14 * (peak - floor);
  const runs = [];
  let start = -1;
  for (let frame = 0; frame <= levels.length; frame++) {
    const voiced = frame < levels.length && levels[frame] > threshold;
    if (voiced && start < 0) start = frame;
    if (!voiced && start >= 0) { runs.push({start: start * frameMs, end: frame * frameMs}); start = -1; }
  }
  const joined = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (last && run.start - last.end < bridgeMs) last.end = run.end;
    else joined.push({...run});
  }
  return {threshold, peak, segments: joined.filter(run => run.end - run.start >= shortestMs)};
}

export function buildTimeline(text, {levels, frameMs = FRAME_MS}) {
  const {threshold, peak, segments} = speechSegments(levels, frameMs);
  const groups = phrases(spanishToShapes(text));
  const timeline = {frameMs, levels, threshold, peak, segments, cues: [], durationMs: levels.length * frameMs};
  const tokens = groups.flat();
  if (!tokens.length || !segments.length) return timeline;

  // Positions along the text (by weight) and along the speech (by voiced time), both 0 to 1.
  const totalWeight = tokens.reduce((sum, token) => sum + token.weight, 0);
  const voicedTotal = segments.reduce((sum, segment) => sum + segment.end - segment.start, 0);
  let running = 0;
  const phraseEnds = groups.slice(0, -1).map(group => (running += group.reduce((sum, token) => sum + token.weight, 0)) / totalWeight);
  running = 0;
  const segmentEnds = segments.slice(0, -1).map(segment => (running += segment.end - segment.start) / voicedTotal);

  // Pin each pause in the text to the nearest silence in the clip, in order.
  const anchors = [[0, 0]];
  let nextSegment = 0;
  for (const phraseEnd of phraseEnds) {
    let best = -1;
    for (let index = nextSegment; index < segmentEnds.length; index++) {
      if (Math.abs(segmentEnds[index] - phraseEnd) <= .15 && (best < 0 || Math.abs(segmentEnds[index] - phraseEnd) < Math.abs(segmentEnds[best] - phraseEnd))) best = index;
    }
    if (best >= 0) { anchors.push([phraseEnd, segmentEnds[best]]); nextSegment = best + 1; }
  }
  anchors.push([1, 1]);
  const textToSpeech = position => {
    let index = 1;
    while (index < anchors.length - 1 && anchors[index][0] < position) index++;
    const [x0, y0] = anchors[index - 1], [x1, y1] = anchors[index];
    return x1 === x0 ? y1 : y0 + (position - x0) / (x1 - x0) * (y1 - y0);
  };
  const speechToMs = position => {
    let left = position * voicedTotal;
    for (const segment of segments) {
      const length = segment.end - segment.start;
      if (left < length || segment === segments.at(-1)) return segment.start + Math.min(left, length);
      left -= length;
    }
    return 0;
  };

  // A phrase that starts a new stretch of speech starts exactly when the voice does.
  const anchoredStarts = new Set(anchors.slice(1, -1).map(([x]) => x));
  running = 0;
  groups.forEach((group, groupIndex) => {
    group.forEach((token, tokenIndex) => {
      const startsPhrase = groupIndex > 0 && tokenIndex === 0;
      const position = startsPhrase ? phraseEnds[groupIndex - 1] : running / totalWeight;
      let at = speechToMs(textToSpeech(position));
      if (startsPhrase && anchoredStarts.has(position)) at = segments.find(segment => segment.start >= at - 1)?.start ?? at;
      timeline.cues.push({at: Math.round(at), shape: token.shape});
      running += token.weight;
    });
  });
  return timeline;
}

// What the mouth should do at a moment in the clip: which shape, and how loud it is (0 to 1).
export function sampleTimeline(timeline, ms) {
  if (!timeline || !(ms >= 0) || ms >= timeline.durationMs) return {shape: 'closed', level: 0, voiced: false};
  const position = ms / timeline.frameMs, frame = Math.floor(position), mix = position - frame;
  const level = (timeline.levels[frame] ?? 0) * (1 - mix) + (timeline.levels[frame + 1] ?? 0) * mix;
  const voiced = level > timeline.threshold;
  let low = 0, high = timeline.cues.length - 1, shape = 'closed';
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (timeline.cues[middle].at <= ms) { shape = timeline.cues[middle].shape; low = middle + 1; }
    else high = middle - 1;
  }
  const strength = Math.max(0, Math.min(1, (level - timeline.threshold) / Math.max(.05, timeline.peak - timeline.threshold)));
  return {shape: voiced ? shape : 'closed', level: voiced ? strength : 0, voiced};
}

// Used only until the real loudness is ready (or if the clip can't be read): a made-up
// loudness curve from the text, stretched over the clip's length.
// A damaged or streaming file can report a length of hours; no guide line is that long.
const LONGEST_ESTIMATE_MS = 10 * 60 * 1000;
export function estimatedLoudness(text, durationMs, frameMs = FRAME_MS) {
  const tokens = spanishToShapes(text);
  const length = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : tokens.length * 75;
  const frames = Math.max(1, Math.round(Math.min(length, LONGEST_ESTIMATE_MS) / frameMs));
  const levels = new Float32Array(frames);
  const lead = Math.min(6, frames), tail = Math.min(12, frames - lead);
  const usable = frames - lead - tail;
  const total = tokens.reduce((sum, token) => sum + token.weight, 0) || 1;
  let frame = lead;
  for (const token of tokens) {
    const length = Math.max(1, Math.round(token.weight / total * usable));
    const value = token.kind === 'pause' ? 0 : token.kind === 'vowel' ? .85 : token.shape === 'closed' ? .02 : .45;
    for (let step = 0; step < length && frame < frames - tail; step++) levels[frame++] = value;
  }
  return {frameMs, levels};
}
