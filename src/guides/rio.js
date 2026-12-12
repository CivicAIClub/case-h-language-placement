// Río, a capybara: a tall, calm, reddish-brown head that is longer than it is wide, a
// long, blunt, squared-off snout with a broad flat nose and a split upper lip, small
// round ears set far back on the head, small sleepy eyes set high and wide apart, and a
// teal knitted sweater. A little mandarin sits on his head, the way capybaras like to
// wear one. No front teeth show at rest.
import {brow, eye, mouthInside, mouthLine, wall} from './art-parts.js';

const C = {
  fur:'#a8703f', furShade:'#8c5a31', furSide:'#7a4c29', furLight:'#be8752', furDeep:'#5e3a20',
  snout:'#b47b48', snoutShade:'#93603a', chin:'#b07746',
  nose:'#3b2a22', noseLight:'#5a443a', nostril:'#1a110c', earInner:'#5d3a24', cheek:'#c98a6a',
  iris:'#3a2214', irisShade:'#26160c', dark:'#3a2416',
  sweater:'#4f7d71', sweaterShade:'#3d655b', sweaterRib:'#62928a',
  orange:'#f2962a', orangeShade:'#d97a16', orangeLight:'#f9b85c', leaf:'#4f8a3c', leafShade:'#3b6e2c',
  wall:'#e3e6da', floor:'#d3d8c8'
};

export const rio = {
  id:'rio',
  geometry:{
    head:{x:200, y:300},
    // The head's edges at rest, for the mouth-size check.
    face:{top:60, bottom:309, left:110, right:290},
    eyes:{l:{x:140, y:130, rx:11, ry:10.5, shape:'round', rest:.3, irisR:10.6}, r:{x:260, y:130, rx:11, ry:10.5, shape:'round', rest:.3, irisR:10.6}, look:{x:2.6, y:2}},
    brows:{l:{x:138, y:110}, r:{x:262, y:110}},
    ears:{l:{x:122, y:98}, r:{x:278, y:98}},
    mouth:{x:200, y:252, width:50, depth:44, smileLift:5, notch:true, lip:2.6, lipRound:4.5, jawDrop:.6}
  },
  svg(p) {
    const g = rio.geometry;
    // Small round ears, set far back: only their tops show above the head.
    const ear = `
      <ellipse cx="117" cy="94" rx="10.5" ry="8.5" transform="rotate(-38 117 94)" fill="${C.furShade}"/>
      <ellipse cx="115.5" cy="94" rx="5.5" ry="4.2" transform="rotate(-38 115.5 94)" fill="${C.earInner}"/>`;
    const eyeStyle = {iris:C.iris, irisShade:C.irisShade, lid:C.fur, under:C.fur, liner:C.furDeep, linerWidth:2.4, highlight:.3};
    return `
    ${wall(C.wall, C.floor)}
    <g data-rig="body">
      <path d="M36 410 C40 352 88 318 150 306 L250 306 C312 318 360 352 364 410 Z" fill="${C.sweater}"/>
      <path d="M36 410 C40 352 88 318 150 306 L156 330 C112 346 88 374 84 410 Z" fill="${C.sweaterShade}"/>
      <path d="M116 300 C160 322 240 322 284 300 L294 326 C240 352 160 352 106 326 Z" fill="${C.sweaterRib}"/>
      <path d="M132 309 L127 333 M150 315 L147 339 M168 318 L166 343 M186 320 L186 345 M204 320 L204 345 M222 319 L224 344 M240 316 L243 340 M258 311 L263 335" stroke="${C.sweaterShade}" stroke-width="3" stroke-linecap="round"/>
      <path d="M96 374 q10 8 20 0 q10 8 20 0 M264 374 q10 8 20 0 q10 8 20 0" fill="none" stroke="${C.sweaterShade}" stroke-width="3" stroke-linecap="round"/>
      <g data-rig="head">
        <g data-rig="ear-l">${ear}</g>
        <g data-rig="ear-r"><g transform="translate(400 0) scale(-1 1)">${ear}</g></g>
        <path d="M200 60 C242 60 270 64 280 88 C290 112 291 150 289 186 C287 220 284 250 280 272 C276 292 268 302 252 306 C232 310 168 310 148 306 C132 302 124 292 120 272 C116 250 113 220 111 186 C109 150 110 112 120 88 C130 64 158 60 200 60 Z" fill="${C.fur}"/>
        <path d="M120 88 C110 112 109 150 111 186 C113 220 116 250 120 272 C124 292 132 302 148 306 C156 308 164 309 172 309 C150 294 142 270 138 240 C132 198 130 140 138 92 C130 90 124 89 120 88 Z" fill="${C.furShade}" opacity=".55"/>
        <path d="M280 88 C290 112 291 150 289 186 C287 220 284 250 280 272 C276 292 268 302 252 306 C244 308 236 309 228 309 C250 294 258 270 262 240 C268 198 270 140 262 92 C270 90 276 89 280 88 Z" fill="${C.furSide}" opacity=".4"/>
        <path d="M158 68 C176 63 224 63 242 68 C224 74 176 74 158 68 Z" fill="${C.furLight}"/>
        <g data-part="mandarin">
          <ellipse cx="200" cy="46" rx="22" ry="19" fill="${C.orange}"/>
          <path d="M178 48 C180 61 192 66 203 65 C216 64 222 55 222 46 C214 57 196 60 178 48 Z" fill="${C.orangeShade}"/>
          <ellipse cx="191" cy="38" rx="6.5" ry="3.8" transform="rotate(-20 191 38)" fill="${C.orangeLight}"/>
          <path d="M201 28 C206 17 219 14 227 18 C221 28 209 31 201 28 Z" fill="${C.leaf}"/>
          <path d="M203 27 C209 23 216 20 223 19" fill="none" stroke="${C.leafShade}" stroke-width="1.6" stroke-linecap="round"/>
          <path d="M200 29 L200 24" stroke="${C.leafShade}" stroke-width="3" stroke-linecap="round"/>
        </g>
        <g data-rig="face">
          <path d="M124 196 C128 236 134 270 150 292 M276 196 C272 236 266 270 250 292" fill="none" stroke="${C.furShade}" stroke-width="3" stroke-linecap="round" opacity=".6"/>
          <path d="M126 150 l6 7 M122 162 l7 6 M128 196 l6 6 M272 150 l-6 7 M278 162 l-7 6 M272 196 l-6 6 M188 76 l3 7 M200 74 l0 7 M212 76 l-3 7" fill="none" stroke="${C.furDeep}" stroke-width="2.2" stroke-linecap="round" opacity=".35"/>
          <g data-rig="cheeks">
            <ellipse cx="136" cy="172" rx="13" ry="8" fill="${C.cheek}" opacity=".5"/>
            <ellipse cx="264" cy="172" rx="13" ry="8" fill="${C.cheek}" opacity=".5"/>
          </g>
          <path d="M176 100 C184 130 186 160 182 188 L218 188 C214 160 216 130 224 100 C212 96 188 96 176 100 Z" fill="${C.furLight}" opacity=".4"/>
          ${eye(p, 'l', g.eyes.l, eyeStyle)}
          ${eye(p, 'r', g.eyes.r, eyeStyle)}
          ${brow('l', {...g.brows.l, length:22, thickness:5.5, arch:3}, C.furDeep)}
          ${brow('r', {...g.brows.r, length:22, thickness:5.5, arch:3}, C.furDeep)}
          <g data-rig="jaw"><path d="M166 244 C166 266 176 284 200 286 C224 284 234 266 234 244 Z" fill="${C.chin}"/></g>
          <path d="M200 222 C186 222 168 226 164 238 C162 248 172 254 186 253 C194 252 199 248 200 244 C201 248 206 252 214 253 C228 254 238 248 236 238 C232 226 214 222 200 222 Z" fill="${C.snoutShade}"/>
          <path d="M152 202 C152 192 172 188 200 188 C228 188 248 192 248 202 C248 216 238 226 222 228 C212 229 206 230 200 232 C194 230 188 229 178 228 C162 226 152 216 152 202 Z" fill="${C.nose}"/>
          <path d="M164 196 C176 192 224 192 236 196 C222 195 178 195 164 196 Z" fill="${C.noseLight}"/>
          <path d="M160 199 C166 196 178 200 184 210 C176 208 168 207 162 206 C158 204 158 201 160 199 Z" fill="${C.nostril}"/>
          <path d="M240 199 C234 196 222 200 216 210 C224 208 232 207 238 206 C242 204 242 201 240 199 Z" fill="${C.nostril}"/>
          <path d="M200 232 L200 250" stroke="${C.dark}" stroke-width="2.6" stroke-linecap="round"/>
          ${mouthInside(p, {inside:'#3e1c16', tongue:'#d9847c', teeth:'#f6ead2', lip:C.dark, tuck:C.snoutShade})}
          ${mouthLine(C.dark, 2.8)}
        </g>
      </g>
    </g>`;
  }
};
