// The mouth drawings and how the mouth moves between them.
//
// Each shape is a small set of numbers (how open, how wide or round, how much teeth and
// tongue show). Every frame the mouth eases toward the target shape, and mouthPaths()
// draws it as SVG paths. Because every shape uses the same numbers, one shape melts into
// the next the way a real mouth does, instead of jumping between pictures.

export const SHAPES = Object.freeze({
  closed:    {open:0,   wide:0,    round:0,  teeth:0,  tongue:0,   tuck:0},
  a:         {open:1,   wide:.15,  round:0,  teeth:.25,tongue:.55, tuck:0},
  e:         {open:.55, wide:.55,  round:0,  teeth:.75,tongue:.35, tuck:0},
  i:         {open:.32, wide:1,    round:0,  teeth:1,  tongue:.15, tuck:0},
  o:         {open:.72, wide:-.45, round:.8, teeth:.1, tongue:.3,  tuck:0},
  u:         {open:.4,  wide:-.9,  round:1,  teeth:0,  tongue:0,   tuck:0},
  consonant: {open:.24, wide:.35,  round:0,  teeth:.9, tongue:.8,  tuck:0},
  f:         {open:.16, wide:.25,  round:0,  teeth:1,  tongue:0,   tuck:1}
});

const CHANNELS = ['open','wide','round','teeth','tongue','tuck'];
export const restingMouth = () => ({...SHAPES.closed});

// sample comes from sampleTimeline(): {shape, level, voiced}.
export function mouthTarget(sample, {reduced = false} = {}) {
  if (!sample?.voiced) return restingMouth();
  // Reduced motion: one shape that only opens and closes.
  if (reduced) return {...SHAPES.closed, open:.55, teeth:.3, tongue:.4};
  const shape = SHAPES[sample.shape] ?? SHAPES.closed;
  return {...shape, open: shape.open * (.45 + .55 * Math.max(0, Math.min(1, sample.level)))};
}

// Ease the mouth toward its target. Opening is quick, closing a touch slower, and a
// nearly closed mouth snaps shut, so the mouth is closed well within 120 ms of silence.
export function stepMouth(current, target, dtMs, {reduced = false} = {}) {
  if (reduced) return {...target};
  const next = {};
  for (const channel of CHANNELS) {
    const from = current[channel] ?? 0, to = target[channel] ?? 0;
    const tau = channel === 'open' ? (to > from ? 26 : 34) : 45;
    next[channel] = from + (to - from) * (1 - Math.exp(-Math.max(0, dtMs) / tau));
  }
  if (target.open === 0 && next.open < .06) next.open = 0;
  return next;
}

const round1 = value => Math.round(value * 10) / 10;

// geometry: {x, y, width, depth, smileLift, notch}
//   x, y      the middle of the top lip, where the mouth opens
//   width     the closed mouth's width; depth: how far the jaw drops on a wide-open "a"
//   smileLift how far the corners rise at a full smile; notch: a cat's "w" under the nose
export function mouthPaths(geometry, mouth, smile = 0) {
  const {x, y, width, depth, smileLift = 6, notch = false} = geometry;
  const w = width * (1 + .28 * mouth.wide) * (1 - .22 * mouth.round);
  const h = depth * mouth.open;
  const lift = smileLift * smile * (1 - .6 * mouth.round);
  const left = [x - w / 2, y - lift], right = [x + w / 2, y - lift];
  const arch = 2 + h * .35 * mouth.round;
  const inset = w * (.04 + .2 * mouth.round);
  const inner = h < .6 ? '' : [
    'M', left, 'C', [x - w * .28, y - arch], [x + w * .28, y - arch], right,
    'C', [right[0] - inset, y + h * 1.33], [left[0] + inset, y + h * 1.33], left, 'Z'
  ].flat().map(value => typeof value === 'number' ? round1(value) : value).join(' ');
  const dip = 1 + smile * smileLift * .9;
  const line = notch
    ? ['M', left, 'Q', [x - w / 4, y + dip + 2], [x, y], 'Q', [x + w / 4, y + dip + 2], right]
    : ['M', left, 'Q', [x, y + dip], right];
  return {
    inner,
    line: line.flat().map(value => typeof value === 'number' ? round1(value) : value).join(' '),
    lineOpacity: Math.max(0, 1 - mouth.open * 7),
    jaw: round1(h * .82),
    width: w / width
  };
}
