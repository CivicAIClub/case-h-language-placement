// The mouth drawings and how the mouth moves between them.
//
// Each shape is a small set of numbers (how open, how wide or round, how much of the
// upper teeth, lower teeth and tongue show, and whether the lower lip tucks under the
// teeth). Every frame the mouth eases toward the target shape, and mouthPaths() draws it
// as SVG paths. Because every shape uses the same numbers, one shape melts into the next
// the way a real mouth does, instead of jumping between pictures.
//
// The shapes are drawn far apart on purpose, so they stay easy to tell apart on a phone:
//   a          tall and open, tongue showing
//   e          wide and half open, upper teeth showing
//   i          very wide and narrow, corners up, both rows of teeth (a grin)
//   o          a round, open "o" with pushed-out lips
//   u          a small, tight round pucker
//   consonant  (t d s n l r) a small, narrow opening with the tongue up behind the teeth
//   f          wide and flat: the upper teeth resting on the tucked-in lower lip
//   closed     (m b p) lips together

export const SHAPES = Object.freeze({
  closed:    {open:0,   wide:0,    round:0,   teeth:0,  lower:0,  tongue:0,   tuck:0},
  a:         {open:1,   wide:.08,  round:.12, teeth:.35,lower:0,  tongue:.55, tuck:0},
  e:         {open:.5,  wide:.62,  round:0,   teeth:1,  lower:.15,tongue:.3,  tuck:0},
  i:         {open:.3,  wide:1,    round:0,   teeth:1,  lower:1,  tongue:0,   tuck:0},
  o:         {open:.78, wide:-.62, round:1,   teeth:0,  lower:0,  tongue:.25, tuck:0},
  u:         {open:.36, wide:-1,   round:1,   teeth:0,  lower:0,  tongue:0,   tuck:0},
  consonant: {open:.46, wide:-.32, round:.15, teeth:.55,lower:0,  tongue:1,   tuck:0},
  f:         {open:.24, wide:.5,   round:0,   teeth:1,  lower:0,  tongue:0,   tuck:1}
});

const CHANNELS = ['open','wide','round','teeth','lower','tongue','tuck'];
export const restingMouth = () => ({...SHAPES.closed});

// sample comes from sampleTimeline(): {shape, level, voiced}.
export function mouthTarget(sample, {reduced = false} = {}) {
  if (!sample?.voiced) return restingMouth();
  // Reduced motion: one shape that only opens and closes.
  if (reduced) return {...SHAPES.closed, open:.55, teeth:.4, tongue:.4};
  const shape = SHAPES[sample.shape] ?? SHAPES.closed;
  // Quiet syllables still show their shape clearly; loud ones open the jaw further.
  return {...shape, open: shape.open * (.6 + .4 * Math.max(0, Math.min(1, sample.level)))};
}

// Ease the mouth toward its target. Opening is quick, closing a touch slower, and a
// nearly closed mouth snaps shut, so the mouth is closed well within 120 ms of silence.
export function stepMouth(current, target, dtMs, {reduced = false} = {}) {
  if (reduced) return {...target};
  const next = {};
  for (const channel of CHANNELS) {
    const from = current[channel] ?? 0, to = target[channel] ?? 0;
    const tau = channel === 'open' ? (to > from ? 24 : 32) : 30;
    next[channel] = from + (to - from) * (1 - Math.exp(-Math.max(0, dtMs) / tau));
  }
  if (target.open === 0 && next.open < .06) next.open = 0;
  return next;
}

const round1 = value => Math.round(value * 10) / 10;
const lerp = (a, b, t) => a + (b - a) * t;
const path = parts => parts.flat().map(value => typeof value === 'number' ? round1(value) : value).join(' ');

// One quarter of the opening, from a corner to the middle of the top or bottom edge.
// round 0 gives the pointed corners of a smile; round 1 gives an ellipse.
function quarter(corner, middle, round, bottom) {
  const [cx, cy] = corner, [mx, my] = middle;
  const sharp = bottom
    ? [[cx + (mx - cx) * .1, cy + (my - cy) * .62], [mx - (mx - cx) * .58, my]]
    : [[cx + (mx - cx) * .42, cy + (my - cy) * .95], [mx - (mx - cx) * .3, my]];
  const oval = [[cx, cy + (my - cy) * .552], [mx - (mx - cx) * .552, my]];
  return [
    [lerp(sharp[0][0], oval[0][0], round), lerp(sharp[0][1], oval[0][1], round)],
    [lerp(sharp[1][0], oval[1][0], round), lerp(sharp[1][1], oval[1][1], round)]
  ];
}

// geometry: {x, y, width, depth, smileLift, notch, lip, lipRound}
//   x, y      the middle of the top lip, where the mouth opens
//   width     the closed mouth's width; depth: how far the jaw drops on a wide-open "a"
//   smileLift how far the corners rise at a full smile; notch: a cat's "w" under the nose
//   lip       the lip line's width; lipRound: how much thicker it gets for "o" and "u"
//   jawDrop   how far the chin follows the opening down (a share of its height)
export function mouthPaths(geometry, mouth, smile = 0) {
  const {x, y, width, depth, smileLift = 6, notch = false, lip = 2.4, lipRound = 4, jawDrop = .86} = geometry;
  const round = Math.max(0, Math.min(1, mouth.round));
  const w = width * (1 + .34 * mouth.wide) * (1 - .12 * round);
  const h = depth * Math.max(0, mouth.open);
  const lift = smileLift * smile * (1 - .8 * round);
  const top = y - 1.5 - round * h * .12;
  const bottom = y + h;
  const cornerY = y - lift + round * h * .42;
  const left = [x - w / 2, cornerY], right = [x + w / 2, cornerY];
  const T = [x, top], B = [x, bottom];
  const [ul1, ul2] = quarter(left, T, round, false);
  const [ur1, ur2] = quarter(right, T, round, false);
  const [br1, br2] = quarter(right, B, round, true);
  const [bl1, bl2] = quarter(left, B, round, true);
  const open = h >= .6;
  const inner = open ? path(['M', left, 'C', ul1, ul2, T, 'C', ur2, ur1, right,
    'C', br1, br2, B, 'C', bl2, bl1, left, 'Z']) : '';

  // Upper teeth hang from the top edge; lower teeth rise from the bottom edge. A dark gap
  // stays between them unless the lower lip is tucked under the upper teeth ("f").
  const tuck = Math.max(0, Math.min(1, mouth.tuck));
  const upperH = Math.min(depth * .22, h * (.4 + .35 * tuck)) * mouth.teeth;
  const lowerH = Math.min(depth * .16, h * .32) * mouth.lower;
  const span = w * .5 + 2;
  const teeth = open && upperH > .3 ? path(['M', [x - span, top - 4], 'L', [x + span, top - 4], 'L', [x + span, y + upperH],
    'Q', [x, y + upperH + 2.5], [x - span, y + upperH], 'Z']) : '';
  const lower = open && lowerH > .3 ? path(['M', [x - span, bottom + 4], 'L', [x + span, bottom + 4], 'L', [x + span, bottom - lowerH],
    'Q', [x, bottom - lowerH - 1.5], [x - span, bottom - lowerH], 'Z']) : '';
  // The tongue rises from the floor of the mouth; with the tip up it shows between the teeth.
  const tongueTop = bottom - h * .62 * mouth.tongue;
  const tongueW = w * .34;
  const tongue = open && mouth.tongue > .02 ? path(['M', [x - tongueW, bottom + 6], 'C', [x - tongueW, tongueTop], [x + tongueW, tongueTop], [x + tongueW, bottom + 6], 'Z']) : '';
  // "f": the lower lip comes up under the upper teeth.
  const tuckTop = bottom - h * .62 * tuck;
  const tuckLip = open && tuck > .02 ? path(['M', [x - span, bottom + 6], 'L', [x - span, tuckTop + 2], 'Q', [x, tuckTop - 2], [x + span, tuckTop + 2], 'L', [x + span, bottom + 6], 'Z']) : '';

  const dip = 1 + smile * smileLift * .9;
  const closedLeft = [x - w / 2, y - lift], closedRight = [x + w / 2, y - lift];
  const line = notch
    ? ['M', closedLeft, 'Q', [x - w / 4, y + dip + 2], [x, y], 'Q', [x + w / 4, y + dip + 2], closedRight]
    : ['M', closedLeft, 'Q', [x, y + dip], closedRight];
  return {
    inner, teeth, lower, tongue, tuck: tuckLip,
    lipWidth: open ? Math.min(1, h / 2) * (lip + lipRound * round) : 0,
    line: path(line),
    lineOpacity: Math.max(0, 1 - mouth.open * 7),
    jaw: round1(h * jawDrop),
    width: w / width,
    height: open ? bottom - top : 0
  };
}
