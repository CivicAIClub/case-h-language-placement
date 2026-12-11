// Shared drawing helpers for the guides: eyes, eyebrows and the mouth.
//
// Every moving part carries a data-rig name. guide.js finds those parts once and moves
// them on each frame. Each guide draws on a 400 × 400 canvas, head and shoulders, like a
// person on a video call. `p` is a prefix that keeps clip-path ids unique on the page.

const n = value => Math.round(value * 10) / 10;

// An eye: white, a coloured iris that looks around, two highlights, an upper lid that
// blinks and a lower lid that rises into smiling eyes. Lids and iris stay inside the eye.
export function eye(p, side, {x, y, rx, ry}, {iris, irisDark, pupil = '#1c120c', lid, lidLine = '#2a1a12', under, outline = '#2a1a12', irisR = rx * .7}) {
  const id = `${p}-eye-${side}`;
  const pupilR = irisR * .52;
  return `
  <g data-rig="eye-${side}">
    <clipPath id="${id}"><ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/></clipPath>
    <ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#fffdf8"/>
    <g clip-path="url(#${id})">
      <path d="M${x - rx} ${y - ry * .2} Q${x} ${y - ry * .62} ${x + rx} ${y - ry * .2} L${x + rx} ${y - ry - 2} L${x - rx} ${y - ry - 2}Z" fill="#e9e1d6"/>
      <g data-rig="pupil-${side}">
        <circle cx="${x}" cy="${y + 1}" r="${n(irisR)}" fill="${iris}"/>
        <circle cx="${x}" cy="${y + 1}" r="${n(irisR)}" fill="none" stroke="${irisDark}" stroke-width="${n(irisR * .22)}"/>
        <circle cx="${x}" cy="${y + 1}" r="${n(pupilR)}" fill="${pupil}"/>
        <circle cx="${n(x - irisR * .38)}" cy="${n(y - irisR * .36)}" r="${n(irisR * .34)}" fill="#fff"/>
        <circle cx="${n(x + irisR * .42)}" cy="${n(y + irisR * .4)}" r="${n(irisR * .14)}" fill="#fff"/>
      </g>
      <g data-rig="lowerlid-${side}">
        <path d="M${x - rx - 4} ${y + ry * 1.75} Q${x} ${y + ry * .3} ${x + rx + 4} ${y + ry * 1.75} L${x + rx + 4} ${y + ry * 3.2} L${x - rx - 4} ${y + ry * 3.2}Z" fill="${under}"/>
        <path d="M${x - rx - 4} ${y + ry * 1.75} Q${x} ${y + ry * .3} ${x + rx + 4} ${y + ry * 1.75}" fill="none" stroke="${lidLine}" stroke-width="2.6" stroke-linecap="round"/>
      </g>
      <g data-rig="lid-${side}">
        <path d="M${x - rx - 4} ${y - ry * 3.2} L${x + rx + 4} ${y - ry * 3.2} L${x + rx + 4} ${y - ry * 1.75} Q${x} ${y - ry * .3} ${x - rx - 4} ${y - ry * 1.75}Z" fill="${lid}"/>
        <path d="M${x + rx + 4} ${y - ry * 1.75} Q${x} ${y - ry * .3} ${x - rx - 4} ${y - ry * 1.75}" fill="none" stroke="${lidLine}" stroke-width="3" stroke-linecap="round"/>
      </g>
    </g>
    <ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="none" stroke="${outline}" stroke-width="3"/>
  </g>`;
}

// An eyebrow: a tapered shape that rises and tilts. Pivot is its middle.
export function brow(side, {x, y, length = 34, thickness = 7, arch = 5}, color) {
  const dir = side === 'l' ? 1 : -1;               // inner end points toward the nose
  const outer = x - dir * length / 2, inner = x + dir * length / 2;
  const t = thickness;
  return `<g data-rig="brow-${side}"><path d="M${outer} ${y + t * .2} Q${x} ${y - arch - t * .55} ${inner} ${y - t * .15} Q${inner + dir * 1.5} ${y + t * .55} ${inner - dir * 2} ${y + t * .5} Q${x} ${y - arch + t * .75} ${outer} ${y + t * .2}Z" fill="${color}"/></g>`;
}

// The inside of the mouth (dark), with the tongue and the upper teeth clipped inside it.
// guide.js rewrites the two paths every frame from mouth.js.
// incisors: two big front teeth (Río) instead of a row of teeth.
export function mouthInside(p, {x, y, width, depth}, {inside = '#4a1a1c', tongue = '#e07a7f', teeth = '#fffaf0', incisors = false}) {
  const id = `${p}-mouth`;
  const upper = incisors
    ? `<path d="M${x - 9} ${y - 4} h8.4 v${n(depth * .42 + 4)} a2 2 0 0 1 -2 2 h-4.4 a2 2 0 0 1 -2 -2Z M${x + .6} ${y - 4} h8.4 v${n(depth * .42 + 4)} a2 2 0 0 1 -2 2 h-4.4 a2 2 0 0 1 -2 -2Z" fill="${teeth}"/>`
    : `<rect x="${n(x - width * .7)}" y="${y - 4}" width="${n(width * 1.4)}" height="${n(depth * .2 + 5)}" fill="${teeth}"/>`;
  return `
  <clipPath id="${id}"><path data-rig="mouth-clip" d=""/></clipPath>
  <path data-rig="mouth-inner" d="" fill="${inside}"/>
  <g clip-path="url(#${id})">
    <g data-rig="tongue"><ellipse cx="${x}" cy="${y + depth * .62}" rx="${n(width * .36)}" ry="${n(depth * .36)}" fill="${tongue}"/></g>
    <g data-rig="teeth">${upper}</g>
  </g>`;
}

// The line of a closed mouth. It fades out as the mouth opens.
export function mouthLine(color, width = 3) {
  return `<path data-rig="mouth-line" d="" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

// A flat wall behind the guide, wide enough to fill any video tile.
export function wall(color, floor) {
  return `<g data-part="backdrop"><rect x="-1200" y="-800" width="2800" height="2000" fill="${color}"/>${floor ? `<rect x="-1200" y="352" width="2800" height="900" fill="${floor}"/>` : ''}</g>`;
}
