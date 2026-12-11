// Sol, a griffin: a round crimson eagle head with a gold crest and beak, warm brown
// eyes in gold rings, and a gold lion's chest between folded crimson wings.
// An original cartoon, drawn face-on. It is not based on any school or team griffin.
import {brow, eye, mouthInside, mouthLine, wall} from './art-parts.js';

const C = {
  crimson:'#aa182c', crimsonShade:'#86111f', crimsonDeep:'#6a0d18', crimsonLight:'#c4384a',
  gold:'#e5a630', goldShade:'#bd8320', goldLight:'#f5cd6c',
  cream:'#f8e6bb', creamShade:'#ebcd90',
  beak:'#f2b63e', beakShade:'#cd8b22', beakLight:'#fbd77f',
  iris:'#7a3f17', irisDark:'#4c240c', dark:'#2b130d',
  wall:'#ebe5da', floor:'#ddd5c6'
};

// The lion's mane round Sol's neck: soft pointed tufts on a half circle behind the head.
// reach: how far the tips reach from the middle of the head; count: how many tufts.
function mane(reach, count, offset = 0) {
  const cx = 200, cy = 226, base = reach * .62;
  const at = (angle, radius) => [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius].map(v => Math.round(v * 10) / 10);
  const from = Math.PI * .08, to = Math.PI * .92, step = (to - from) / count;
  let d = `M${at(from + offset * step, base)}`;
  for (let i = 0; i < count; i++) {
    const a = from + (i + offset) * step, tip = a + step * .5, next = a + step;
    d += ` Q${at(a + step * .1, reach * .92)} ${at(tip, reach)} Q${at(next - step * .1, reach * .92)} ${at(next, base)}`;
  }
  return d + ` L${cx} ${cy - 40}Z`;
}

export const sol = {
  id:'sol',
  geometry:{
    head:{x:200, y:288},
    eyes:{l:{x:158, y:166, rx:23, ry:26}, r:{x:242, y:166, rx:23, ry:26}, look:{x:7, y:6}},
    brows:{l:{x:156, y:128}, r:{x:244, y:128}},
    ears:{l:{x:172, y:96}, r:{x:228, y:96}},
    mouth:{x:200, y:232, width:50, depth:32, smileLift:4}
  },
  svg(p) {
    const g = sol.geometry;
    const crest = `
      <path d="M176 100 Q150 76 140 40 Q168 54 188 92 Z" fill="${C.crimson}"/>
      <path d="M148 56 Q143 47 140 40 Q152 46 158 54 Q152 52 148 56 Z" fill="${C.gold}"/>
      <path d="M176 100 Q158 82 150 62" fill="none" stroke="${C.crimsonShade}" stroke-width="3" stroke-linecap="round"/>`;
    const wing = `
      <path d="M28 410 C32 360 58 326 112 308 C128 330 132 360 126 410 Z" fill="${C.crimson}"/>
      <path d="M44 372 Q60 388 78 374 Q92 392 110 378 Q118 396 126 392 L126 410 L36 410 Z" fill="${C.crimsonShade}"/>
      <path d="M64 344 Q78 356 94 344 Q104 358 118 350" fill="none" stroke="${C.crimsonShade}" stroke-width="4" stroke-linecap="round"/>
      <path d="M56 322 C70 314 90 308 112 308 C96 316 80 324 66 334 Z" fill="${C.crimsonLight}"/>`;
    return `
    ${wall(C.wall, C.floor)}
    <g data-rig="body">
      <path d="M70 410 C76 350 120 312 200 306 C280 312 324 350 330 410 Z" fill="${C.gold}"/>
      <path d="M150 306 C176 300 224 300 250 306 C258 344 238 384 200 410 C162 384 142 344 150 306 Z" fill="${C.cream}"/>
      <path d="M168 326 Q178 336 188 326 Q198 338 208 326 Q218 336 230 326" fill="none" stroke="${C.creamShade}" stroke-width="4" stroke-linecap="round"/>
      <path d="M176 352 Q186 362 196 352 Q206 362 220 352" fill="none" stroke="${C.creamShade}" stroke-width="4" stroke-linecap="round"/>
      <path d="M70 410 C76 350 120 312 160 306 C130 330 118 372 120 410 Z" fill="${C.goldShade}" opacity=".6"/>
      ${wing}
      <g transform="translate(400 0) scale(-1 1)">${wing}</g>
      <path d="${mane(114, 10)}" fill="${C.gold}"/>
      <path d="${mane(96, 9, .5)}" fill="${C.goldShade}"/>
      <g data-rig="head">
        <path d="M188 92 Q186 60 200 30 Q214 60 212 92 Z" fill="${C.crimson}"/>
        <path d="M194 52 Q196 42 200 30 Q204 42 206 52 Q200 48 194 52 Z" fill="${C.gold}"/>
        <g data-rig="ear-l">${crest}</g>
        <g data-rig="ear-r"><g transform="translate(400 0) scale(-1 1)">${crest}</g></g>
        <path d="M200 82 C258 82 302 116 304 168 C305 192 300 212 290 230 L310 240 L286 248 L298 264 L270 262 C252 284 228 294 200 294 C172 294 148 284 130 262 L102 264 L114 248 L90 240 L110 230 C100 212 95 192 96 168 C98 116 142 82 200 82 Z" fill="${C.crimson}"/>
        <path d="M110 230 L90 240 L114 248 L102 264 L130 262 C148 284 172 294 200 294 C166 286 136 262 122 226 C112 196 112 160 124 130 C104 148 96 170 96 190 C97 206 102 218 110 230 Z" fill="${C.crimsonShade}"/>
        <path d="M134 110 C152 94 176 88 196 88 C176 96 156 108 142 124 Z" fill="${C.crimsonLight}"/>
        <path d="M290 230 L310 240 L286 248 L298 264 L270 262 C262 272 254 278 246 282 C262 266 276 250 284 232 Z" fill="${C.crimsonDeep}" opacity=".5"/>
        <g data-rig="face">
          <path d="M120 210 C128 222 140 230 156 234 M280 210 C272 222 260 230 244 234" fill="none" stroke="${C.crimsonShade}" stroke-width="4" stroke-linecap="round"/>
          <ellipse cx="158" cy="166" rx="30" ry="33" fill="${C.gold}"/>
          <ellipse cx="242" cy="166" rx="30" ry="33" fill="${C.gold}"/>
          <path d="M128 172 C130 192 142 200 158 200 C174 200 186 192 188 172 C186 196 174 206 158 206 C142 206 130 196 128 172 Z" fill="${C.goldShade}"/>
          <path d="M212 172 C214 192 226 200 242 200 C258 200 270 192 272 172 C270 196 258 206 242 206 C226 206 214 196 212 172 Z" fill="${C.goldShade}"/>
          ${eye(p, 'l', g.eyes.l, {iris:C.iris, irisDark:C.irisDark, lid:C.crimson, under:C.gold})}
          ${eye(p, 'r', g.eyes.r, {iris:C.iris, irisDark:C.irisDark, lid:C.crimson, under:C.gold})}
          ${brow('l', {...g.brows.l, length:40, thickness:10, arch:7}, C.goldLight)}
          ${brow('r', {...g.brows.r, length:40, thickness:10, arch:7}, C.goldLight)}
          <g data-rig="jaw"><path d="M178 230 C180 258 220 258 222 230 C224 244 214 262 200 264 C186 262 176 244 178 230 Z" fill="${C.beakShade}"/><path d="M186 250 C192 256 208 256 214 250" fill="none" stroke="${C.goldShade}" stroke-width="2" stroke-linecap="round"/></g>
          ${mouthInside(p, g.mouth, {inside:'#4a1414', tongue:'#e8818a'})}
          <path d="M166 212 C166 190 234 190 234 212 C234 226 224 234 212 236 C206 237 203 242 200 252 C197 242 194 237 188 236 C176 234 166 226 166 212 Z" fill="${C.beak}"/>
          <path d="M174 206 C180 194 220 194 226 206 C212 201 188 201 174 206 Z" fill="${C.beakLight}"/>
          <path d="M168 220 C174 230 182 234 190 235 C195 236 198 242 200 252 C202 242 205 236 210 235 C218 234 226 230 232 220 C226 230 214 233 200 233 C186 233 174 230 168 220 Z" fill="${C.beakShade}"/>
          <ellipse cx="189" cy="211" rx="3" ry="1.8" transform="rotate(-15 189 211)" fill="${C.beakShade}"/>
          <ellipse cx="211" cy="211" rx="3" ry="1.8" transform="rotate(15 211 211)" fill="${C.beakShade}"/>
          ${mouthLine(C.beakShade, 2.6)}
        </g>
      </g>
    </g>`;
  }
};
