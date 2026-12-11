// Río, a capybara: a tall, calm brown face with a big square snout and a wide dark nose,
// eyes set high, small round ears, front teeth that show when Río talks, and a teal
// knitted sweater.
import {brow, eye, mouthInside, mouthLine, wall} from './art-parts.js';

const C = {
  fur:'#a46e48', furShade:'#83573a', furLight:'#bd8a60', furDeep:'#6a442e',
  snout:'#8b5d3e', snoutLight:'#a2704c', lip:'#9a6a48', chin:'#b88a62',
  nose:'#3a271d', nostril:'#170f0a', earInner:'#5a3828', cheek:'#c27f62',
  teeth:'#fff4dc', iris:'#5a3420', irisDark:'#341c10', dark:'#2a1a12',
  sweater:'#4f7d71', sweaterShade:'#3d655b', sweaterRib:'#62928a',
  wall:'#e3e6da', floor:'#d3d8c8'
};

export const rio = {
  id:'rio',
  geometry:{
    head:{x:200, y:296},
    eyes:{l:{x:152, y:142, rx:21, ry:24}, r:{x:248, y:142, rx:21, ry:24}, look:{x:6, y:6}},
    brows:{l:{x:150, y:106}, r:{x:250, y:106}},
    ears:{l:{x:140, y:84}, r:{x:260, y:84}},
    mouth:{x:200, y:252, width:42, depth:38, smileLift:5, notch:true}
  },
  svg(p) {
    const g = rio.geometry;
    const ear = `
      <ellipse cx="132" cy="76" rx="18" ry="15" transform="rotate(-20 132 76)" fill="${C.furShade}"/>
      <ellipse cx="134" cy="78" rx="10" ry="8" transform="rotate(-20 134 78)" fill="${C.earInner}"/>`;
    return `
    ${wall(C.wall, C.floor)}
    <g data-rig="body">
      <path d="M36 410 C40 352 88 316 150 304 L250 304 C312 316 360 352 364 410 Z" fill="${C.sweater}"/>
      <path d="M36 410 C40 352 88 316 150 304 L156 328 C112 344 88 374 84 410 Z" fill="${C.sweaterShade}"/>
      <path d="M118 302 C160 324 240 324 282 302 L292 326 C240 352 160 352 108 326 Z" fill="${C.sweaterRib}"/>
      <path d="M134 311 L129 334 M152 317 L149 340 M170 320 L168 344 M188 322 L188 346 M206 322 L206 346 M224 321 L226 345 M242 318 L245 341 M260 313 L265 336" stroke="${C.sweaterShade}" stroke-width="3" stroke-linecap="round"/>
      <path d="M96 374 q10 8 20 0 q10 8 20 0 M264 374 q10 8 20 0 q10 8 20 0" fill="none" stroke="${C.sweaterShade}" stroke-width="3" stroke-linecap="round"/>
      <g data-rig="head">
        <g data-rig="ear-l">${ear}</g>
        <g data-rig="ear-r"><g transform="translate(400 0) scale(-1 1)">${ear}</g></g>
        <path d="M200 62 C254 62 286 74 290 116 C294 156 292 196 290 228 C286 266 254 304 200 306 C146 304 114 266 110 228 C108 196 106 156 110 116 C114 74 146 62 200 62 Z" fill="${C.fur}"/>
        <path d="M110 116 C106 156 108 196 110 228 C114 266 146 304 200 306 C160 296 134 270 126 236 C118 200 118 150 128 96 C118 100 112 106 110 116 Z" fill="${C.furShade}"/>
        <path d="M156 70 C176 64 224 64 244 70 C222 76 178 76 156 70 Z" fill="${C.furLight}"/>
        <path d="M290 150 C292 190 290 228 284 252 C278 272 268 286 254 296 C272 270 282 236 284 196 Z" fill="${C.furDeep}" opacity=".35"/>
        <g data-rig="face">
          <path d="M120 176 C130 200 136 232 150 262 C130 252 118 226 116 196 Z M280 176 C270 200 264 232 250 262 C270 252 282 226 284 196 Z" fill="${C.furLight}" opacity=".6"/>
          <g data-rig="cheeks">
            <ellipse cx="130" cy="200" rx="15" ry="9" fill="${C.cheek}" opacity=".55"/>
            <ellipse cx="270" cy="200" rx="15" ry="9" fill="${C.cheek}" opacity=".55"/>
          </g>
          ${eye(p, 'l', g.eyes.l, {iris:C.iris, irisDark:C.irisDark, lid:C.furShade, under:C.fur})}
          ${eye(p, 'r', g.eyes.r, {iris:C.iris, irisDark:C.irisDark, lid:C.furShade, under:C.fur})}
          ${brow('l', {...g.brows.l, length:32, thickness:8, arch:4}, C.furDeep)}
          ${brow('r', {...g.brows.r, length:32, thickness:8, arch:4}, C.furDeep)}
          <path d="M200 172 C246 172 272 182 274 214 C276 240 264 260 240 264 L160 264 C136 260 124 240 126 214 C128 182 154 172 200 172 Z" fill="${C.snout}"/>
          <g data-rig="jaw"><path d="M170 254 C172 284 228 284 230 254 C232 274 218 292 200 292 C182 292 168 274 170 254 Z" fill="${C.chin}"/></g>
          ${mouthInside(p, g.mouth, {inside:'#3e1c16', tongue:'#d9847c', teeth:C.teeth, incisors:true})}
          <path d="M200 236 C192 232 168 232 165 244 C163 256 178 261 191 258 C196 257 200 254 200 251 C200 254 204 257 209 258 C222 261 237 256 235 244 C232 232 208 232 200 236 Z" fill="${C.lip}"/>
          <path d="M150 184 C168 176 232 176 250 184 C230 182 170 182 150 184 Z" fill="${C.snoutLight}"/>
          <path d="M160 202 C160 188 240 188 240 202 C240 216 222 222 200 222 C178 222 160 216 160 202 Z" fill="${C.nose}"/>
          <ellipse cx="181" cy="202" rx="7" ry="3.2" transform="rotate(-22 181 202)" fill="${C.nostril}"/>
          <ellipse cx="219" cy="202" rx="7" ry="3.2" transform="rotate(22 219 202)" fill="${C.nostril}"/>
          <path d="M200 222 L200 250" stroke="${C.dark}" stroke-width="2.6" stroke-linecap="round"/>
          ${mouthLine(C.dark, 2.6)}
        </g>
      </g>
    </g>`;
  }
};
