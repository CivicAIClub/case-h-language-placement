// Shared drawing helpers for the guides: eyes, eyebrows and the mouth.
//
// Every moving part carries a data-rig name. guide.js finds those parts once and moves
// them on each frame. Each guide draws on a 400 × 400 canvas, head and shoulders, like a
// person on a video call. `p` is a prefix that keeps clip-path ids unique on the page.

const n = value => Math.round(value * 10) / 10;

// The outline of an eye opening.
//   round: a circle or oval (Río)
//   almond: pointed at both corners (Sol)
//   cat: almond with a sharper inner corner that dips toward the nose (Luna)
function eyeOutline(shape, x, y, rx, ry) {
  if (shape === 'round') return `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`;
  if (shape === 'cat') {
    return `<path d="M${n(x - rx)} ${n(y + ry * .18)} C${n(x - rx * .55)} ${n(y - ry * 1.25)} ${n(x + rx * .6)} ${n(y - ry * 1.3)} ${n(x + rx)} ${n(y - ry * .05)} C${n(x + rx * .55)} ${n(y + ry * 1.2)} ${n(x - rx * .5)} ${n(y + ry * 1.25)} ${n(x - rx)} ${n(y + ry * .18)}Z"/>`;
  }
  return `<path d="M${n(x - rx)} ${y} C${n(x - rx * .55)} ${n(y - ry * 1.32)} ${n(x + rx * .55)} ${n(y - ry * 1.32)} ${n(x + rx)} ${y} C${n(x + rx * .55)} ${n(y + ry * 1.28)} ${n(x - rx * .55)} ${n(y + ry * 1.28)} ${n(x - rx)} ${y}Z"/>`;
}

// How far the upper lid travels from its resting place to fully shut. guide.js uses this.
export const lidTravel = ({ry, rest = 0}) => (1 - rest) * ry * 2 + ry * .5 + 2;
// How far the lower lid rises at a full smile.
export const lowerLidTravel = ({ry}) => ry * 1.2;

// An eye with no ring around it: the white, a coloured iris that looks around, one soft
// highlight, an upper lid and a lower lid. The upper lid rests partway down (geometry
// `rest`, a share of the eye's height) so the iris top is covered and the guide looks calm.
// The lower lid rises into a smiling crescent. Lids and iris stay inside the eye opening.
//   geometry: {x, y, rx, ry, shape, tilt (degrees, outer corner up), rest, irisR}
//   style: {iris, irisShade, pupil, pupilShape ('round' or 'tall'), lid, liner, under, sclera}
export function eye(p, side, {x, y, rx, ry, shape = 'round', tilt = 0, rest = 0, irisR = Math.min(rx, ry) * .78}, style) {
  const {iris, irisShade, pupil = '#1c120c', pupilShape = 'round', lid, liner = '#2a1a12', linerWidth = 2.6,
    under, sclera = '#fffdf8', highlight = .26} = style;
  const id = `${p}-eye-${side}`;
  const outline = eyeOutline(shape, x, y, rx, ry);
  // The white and the iris sit a hair inside the lids' edge, so no pale seam shows round
  // the eye where a lid covers it.
  const inside = eyeOutline(shape, x, y, rx - .9, ry - .9);
  const turn = side === 'l' ? tilt : -tilt;
  const pupilR = irisR * .5;
  // The lid's lower edge follows the top of the eye, a little flatter, resting `rest` down.
  const edge = y - ry + rest * ry * 2;
  const wide = rx + 4;
  const lidEdge = `M${n(x - wide)} ${n(edge + ry * .75)} Q${x} ${n(edge - ry * .75)} ${n(x + wide)} ${n(edge + ry * .75)}`;
  // The lower lid is flatter than the upper one, so a smile leaves a curved band of eye open
  // in the middle and closes the corners first.
  const lowEdge = `M${n(x - wide)} ${n(y + ry * 1.45)} Q${x} ${n(y + ry * .6)} ${n(x + wide)} ${n(y + ry * 1.45)}`;
  const pupilShapeSvg = pupilShape === 'tall'
    ? `<ellipse cx="${x}" cy="${n(y + 1)}" rx="${n(pupilR * .62)}" ry="${n(pupilR * 1.25)}" fill="${pupil}"/>`
    : `<circle cx="${x}" cy="${n(y + 1)}" r="${n(pupilR)}" fill="${pupil}"/>`;
  return `
  <g data-rig="eye-${side}"><g transform="rotate(${turn} ${x} ${y})">
    <clipPath id="${id}">${outline}</clipPath>
    <clipPath id="${id}-in">${inside}</clipPath>
    <g clip-path="url(#${id}-in)">
      <rect x="${x - rx - 2}" y="${y - ry - 2}" width="${rx * 2 + 4}" height="${ry * 2 + 4}" fill="${sclera}"/>
      <g data-rig="pupil-${side}">
        <circle cx="${x}" cy="${n(y + 1)}" r="${n(irisR)}" fill="${iris}"/>
        <path d="M${n(x - irisR)} ${n(y + 1)} A${n(irisR)} ${n(irisR)} 0 0 1 ${n(x + irisR)} ${n(y + 1)} Q${x} ${n(y + 1 - irisR * .55)} ${n(x - irisR)} ${n(y + 1)}Z" fill="${irisShade}"/>
        ${pupilShapeSvg}
        <circle cx="${n(x - irisR * .32)}" cy="${n(y - irisR * .08)}" r="${n(irisR * highlight)}" fill="#fff"/>
        <circle cx="${n(x + irisR * .36)}" cy="${n(y + irisR * .42)}" r="${n(irisR * .11)}" fill="#fff" opacity=".85"/>
      </g>
    </g>
    <g clip-path="url(#${id})">
      <g data-rig="lowerlid-${side}">
        <path d="${lowEdge} L${n(x + wide)} ${n(y + ry * 3.4)} L${n(x - wide)} ${n(y + ry * 3.4)}Z" fill="${under}"/>
        <path d="${lowEdge}" fill="none" stroke="${liner}" stroke-width="${n(linerWidth * .7)}" stroke-linecap="round" opacity=".55"/>
      </g>
      <g data-rig="lid-${side}">
        <path d="${lidEdge} L${n(x + wide)} ${n(y - ry * 3.6)} L${n(x - wide)} ${n(y - ry * 3.6)}Z" fill="${lid}"/>
        <path d="${lidEdge}" fill="none" stroke="${liner}" stroke-width="${linerWidth}" stroke-linecap="round"/>
      </g>
    </g>
  </g></g>`;
}

// An eyebrow: a tapered shape that rises and tilts. Pivot is its middle.
export function brow(side, {x, y, length = 34, thickness = 7, arch = 5}, color) {
  const dir = side === 'l' ? 1 : -1;               // inner end points toward the nose
  const outer = x - dir * length / 2, inner = x + dir * length / 2;
  const t = thickness;
  return `<g data-rig="brow-${side}"><path d="M${outer} ${y + t * .2} Q${x} ${y - arch - t * .55} ${inner} ${y - t * .15} Q${inner + dir * 1.5} ${y + t * .55} ${inner - dir * 2} ${y + t * .5} Q${x} ${y - arch + t * .75} ${outer} ${y + t * .2}Z" fill="${color}"/></g>`;
}

// The open mouth: the dark inside, with the tongue, the upper and lower teeth and (for
// "f") the lower lip tucked under the teeth, all clipped to the opening. A lip line runs
// round the opening and thickens into pursed lips for "o" and "u". guide.js rewrites
// every path on each frame from mouth.js.
//   teeth: the colour of the upper and lower edges. Sol has a beak, so his "teeth" are the
//   pale inner edges of the beak.
export function mouthInside(p, {inside = '#4a1a1c', tongue = '#e07a7f', teeth = '#fffaf0', lip = '#2a1a12', tuck = '#c98074'}) {
  const id = `${p}-mouth`;
  return `
  <clipPath id="${id}"><path data-rig="mouth-clip" d=""/></clipPath>
  <path data-rig="mouth-inner" d="" fill="${inside}"/>
  <g clip-path="url(#${id})">
    <path data-rig="tongue" d="" fill="${tongue}"/>
    <path data-rig="teeth-lower" d="" fill="${teeth}"/>
    <path data-rig="teeth" d="" fill="${teeth}"/>
    <path data-rig="mouth-tuck" d="" fill="${tuck}"/>
  </g>
  <path data-rig="mouth-lip" d="" fill="none" stroke="${lip}" stroke-linejoin="round" stroke-linecap="round"/>`;
}

// The line of a closed mouth. It fades out as the mouth opens.
export function mouthLine(color, width = 3) {
  return `<path data-rig="mouth-line" d="" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

// A flat wall behind the guide, wide enough to fill any video tile.
export function wall(color, floor) {
  return `<g data-part="backdrop"><rect x="-1200" y="-800" width="2800" height="2000" fill="${color}"/>${floor ? `<rect x="-1200" y="352" width="2800" height="900" fill="${floor}"/>` : ''}</g>`;
}
