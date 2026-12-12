// Luna, an Iberian lynx: tawny coat with dark spots, tufted ears, a cream ruff with
// black-tipped points, tilted olive-gold cat eyes with dark lynx liner, and a navy scarf.
import {brow, eye, mouthInside, mouthLine, wall} from './art-parts.js';

const C = {
  fur:'#d6a05c', furShade:'#b47c42', furLight:'#e9bf84',
  cream:'#fff5e6', creamShade:'#ead8bd', spot:'#5a3624', dark:'#2b1b12',
  earInner:'#efc0ab', nose:'#c4705f', noseLight:'#e4a091',
  iris:'#a7b23f', irisDark:'#6d7524',
  scarf:'#2e3d5c', scarfShade:'#222e47', scarfStripe:'#e9e3d6',
  wall:'#dde3e4', floor:'#cdd5d7'
};

export const luna = {
  id:'luna',
  geometry:{
    head:{x:200, y:290},
    // The head's edges at rest (ears left out), for the mouth-size check.
    face:{top:76, bottom:292, left:92, right:308},
    eyes:{l:{x:160, y:170, rx:23, ry:16, shape:'cat', tilt:8, rest:.2, irisR:13.5}, r:{x:240, y:170, rx:23, ry:16, shape:'cat', tilt:8, rest:.2, irisR:13.5}, look:{x:5, y:2.5}},
    brows:{l:{x:158, y:143}, r:{x:242, y:143}},
    ears:{l:{x:142, y:112}, r:{x:258, y:112}},
    mouth:{x:200, y:246, width:50, depth:42, smileLift:6, notch:true, lip:2.8, lipRound:4}
  },
  svg(p) {
    const g = luna.geometry;
    const eyeStyle = {iris:C.iris, irisShade:C.irisDark, pupilShape:'tall', lid:C.fur, under:C.fur, liner:C.dark, linerWidth:3.4};
    const ear = `
      <path d="M114 134 Q98 82 110 38 Q150 60 174 98 Z" fill="${C.fur}"/>
      <path d="M114 134 Q98 82 110 38" fill="none" stroke="${C.dark}" stroke-width="6" stroke-linecap="round"/>
      <path d="M123 122 Q114 86 118 58 Q144 76 160 100 Z" fill="${C.earInner}"/>
      <path d="M128 116 Q122 90 124 70 Q140 84 150 102 Z" fill="${C.cream}" opacity=".7"/>
      <path d="M106 48 Q101 30 95 16 Q112 30 118 44 Z" fill="${C.dark}"/>`;
    return `
    ${wall(C.wall, C.floor)}
    <g data-rig="body">
      <path d="M40 410 C46 352 92 318 150 306 L250 306 C308 318 354 352 360 410 Z" fill="${C.fur}"/>
      <path d="M40 410 C46 352 92 318 150 306 L160 330 C118 346 92 372 86 410 Z" fill="${C.furShade}"/>
      <path d="M150 306 L250 306 C246 350 226 392 200 410 C174 392 154 350 150 306 Z" fill="${C.cream}"/>
      <ellipse cx="96" cy="360" rx="7" ry="5" fill="${C.spot}"/><ellipse cx="118" cy="384" rx="5" ry="4" fill="${C.spot}"/>
      <ellipse cx="306" cy="362" rx="7" ry="5" fill="${C.spot}"/><ellipse cx="284" cy="388" rx="5" ry="4" fill="${C.spot}"/>
      <ellipse cx="326" cy="392" rx="4" ry="3" fill="${C.spot}"/>
      <path d="M124 296 C170 316 230 316 276 296 L282 322 C228 344 172 344 118 322 Z" fill="${C.scarf}"/>
      <path d="M128 312 C172 328 228 328 272 312" fill="none" stroke="${C.scarfStripe}" stroke-width="4"/>
      <path d="M236 326 L264 324 L276 398 L244 402 Z" fill="${C.scarfShade}"/>
      <path d="M246 360 L272 358 M249 380 L274 378" stroke="${C.scarfStripe}" stroke-width="4"/>
      <path d="M228 316 C242 312 258 314 268 322 C262 336 244 340 230 334 Z" fill="${C.scarf}"/>
      <g data-rig="head">
        <g data-rig="ear-l">${ear}</g>
        <g data-rig="ear-r"><g transform="translate(400 0) scale(-1 1)">${ear}</g></g>
        <path d="M200 76 C256 76 300 104 308 158 C312 184 318 204 332 228 L308 228 L326 254 L294 248 L302 272 C272 284 240 292 200 292 C160 292 128 284 98 272 L106 248 L74 254 L92 228 L68 228 C82 204 88 184 92 158 C100 104 144 76 200 76 Z" fill="${C.fur}"/>
        <path d="M92 158 C88 184 82 204 68 228 L92 228 L74 254 L106 248 L98 272 C120 282 140 288 160 290 C128 262 112 214 116 160 Z" fill="${C.furShade}" opacity=".55"/>
        <path d="M150 92 C168 82 196 78 214 80 C196 88 172 96 150 92 Z" fill="${C.furLight}"/>
        <path d="M112 214 C118 246 140 270 170 284 L136 276 L146 262 L118 258 L128 244 L98 240 Z" fill="${C.cream}"/>
        <path d="M288 214 C282 246 260 270 230 284 L264 276 L254 262 L282 258 L272 244 L302 240 Z" fill="${C.cream}"/>
        <path d="M68 228 L92 228 L84 240 Z M332 228 L308 228 L316 240 Z M74 254 L94 250 L88 262 Z M326 254 L306 250 L312 262 Z" fill="${C.dark}"/>
        <path d="M120 236 C130 252 142 262 156 270 M280 236 C270 252 258 262 244 270" fill="none" stroke="${C.spot}" stroke-width="3" stroke-linecap="round" opacity=".75"/>
        <path d="M188 92 L186 116 M200 88 L200 114 M212 92 L214 116" stroke="${C.spot}" stroke-width="4" stroke-linecap="round"/>
        <ellipse cx="130" cy="124" rx="5" ry="4" fill="${C.spot}"/><ellipse cx="270" cy="124" rx="5" ry="4" fill="${C.spot}"/>
        <ellipse cx="120" cy="196" rx="4.5" ry="3.5" fill="${C.spot}"/><ellipse cx="280" cy="196" rx="4.5" ry="3.5" fill="${C.spot}"/>
        <ellipse cx="108" cy="176" rx="3.5" ry="3" fill="${C.spot}"/><ellipse cx="292" cy="176" rx="3.5" ry="3" fill="${C.spot}"/>
        <g data-rig="face">
          <path d="M136 186 C128 198 118 206 106 210 M264 186 C272 198 282 206 294 210" fill="none" stroke="${C.dark}" stroke-width="4" stroke-linecap="round"/>
          ${eye(p, 'l', g.eyes.l, eyeStyle)}
          ${eye(p, 'r', g.eyes.r, eyeStyle)}
          <path d="M136 172 L128 168 M264 172 L272 168" stroke="${C.dark}" stroke-width="3.2" stroke-linecap="round"/>
          <path d="M182 178 C184 186 186 196 188 204 M218 178 C216 186 214 196 212 204" fill="none" stroke="${C.dark}" stroke-width="2.6" stroke-linecap="round" opacity=".8"/>
          ${brow('l', {...g.brows.l, length:30, thickness:6.5}, C.spot)}
          ${brow('r', {...g.brows.r, length:30, thickness:6.5}, C.spot)}
          <g data-rig="jaw"><path d="M174 240 C176 264 224 264 226 240 C226 258 216 278 200 280 C184 278 174 258 174 240 Z" fill="${C.cream}"/></g>
          <path d="M200 224 C192 220 166 220 162 233 C160 245 174 251 188 248 C194 247 198 245 200 242 C202 245 206 247 212 248 C226 251 240 245 238 233 C234 220 208 220 200 224 Z" fill="${C.cream}"/>
          <path d="M168 244 C176 250 188 250 196 246 M232 244 C224 250 212 250 204 246" fill="none" stroke="${C.creamShade}" stroke-width="3" stroke-linecap="round"/>
          <circle cx="176" cy="233" r="2" fill="${C.spot}"/><circle cx="184" cy="239" r="2" fill="${C.spot}"/><circle cx="172" cy="241" r="2" fill="${C.spot}"/>
          <circle cx="224" cy="233" r="2" fill="${C.spot}"/><circle cx="216" cy="239" r="2" fill="${C.spot}"/><circle cx="228" cy="241" r="2" fill="${C.spot}"/>
          <path d="M166 234 L104 222 M166 240 L100 242 M234 234 L296 222 M234 240 L300 242" stroke="#fffaf0" stroke-width="1.6" stroke-linecap="round" opacity=".9"/>
          <path d="M200 230 L200 242" stroke="${C.dark}" stroke-width="2.6" stroke-linecap="round"/>
          ${mouthInside(p, {inside:'#4b1c1e', tongue:'#e2848a', teeth:'#fffaf0', lip:C.dark, tuck:C.nose})}
          <path d="M186 210 Q200 202 214 210 Q213 222 200 230 Q187 222 186 210 Z" fill="${C.nose}"/>
          <ellipse cx="195" cy="210" rx="5" ry="2.4" fill="${C.noseLight}"/>
          ${mouthLine(C.dark, 2.8)}
        </g>
      </g>
    </g>`;
  }
};
