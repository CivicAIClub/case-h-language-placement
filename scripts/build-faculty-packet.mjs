import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeFacultyPacket} from '../src/faculty-packet.js';
const root=fileURLToPath(new URL('../',import.meta.url)), packet=makeFacultyPacket();
for(const c of packet.cases)c.audio='data:audio/mpeg;base64,'+(await readFile(path.join(root,c.audio))).toString('base64');
// The packet is one file that works offline, so the bundled fonts and the favicon travel inside it.
const inline=async(file,type)=>`data:${type};base64,`+(await readFile(path.join(root,file))).toString('base64');
let pomfret=await readFile(path.join(root,'pomfret.css'),'utf8');
for(const match of pomfret.matchAll(/url\('(assets\/fonts\/[a-z0-9-]+\.woff2)'\)/g))pomfret=pomfret.replace(match[0],`url('${await inline(match[1],'font/woff2')}')`);
const css=pomfret+'\n'+await readFile(path.join(root,'faculty-review.css'),'utf8');
const favicon=await inline('assets/favicon.svg','image/svg+xml');
const app=(await readFile(path.join(root,'src/faculty-review.js'),'utf8')).replace(/^export /gm,'');
const data=JSON.stringify(packet).replace(/</g,'\\u003c');
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; media-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>Spanish placement review · Offline packet</title><link rel="icon" href="${favicon}" type="image/svg+xml"><style>${css}</style></head><body>
<a class="skip-link" href="#packet">Skip to the review</a><div class="pf-band" aria-hidden="true"></div>
<header class="pf-header"><span class="pf-wordmark"><span class="pf-wordmark-name">Pomfret</span><span class="pf-wordmark-unit">World Languages · Spanish Placement</span></span><span class="pf-header-aside">Offline packet · fictional learners</span></header>
<main id="packet" tabindex="-1"></main><footer class="pf-footer">Built by the Civic AI Club</footer>
<script type="application/json" id="examples">${data}</script><script>${app}
mountFacultyReview(document.querySelector('#packet'),JSON.parse(document.querySelector('#examples').textContent),{offline:true});</script></body></html>`;
const folder=path.join(root,'exports'),dest=path.join(folder,'pablo-placement-review.html');
await mkdir(folder,{recursive:true});await writeFile(dest+'.tmp',html);await rename(dest+'.tmp',dest);
console.log('Built the self-contained faculty packet with '+packet.cases.length+' interviews.');
