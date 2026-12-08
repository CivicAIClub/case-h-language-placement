import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeFacultyPacket} from '../src/faculty-packet.js';
const root=fileURLToPath(new URL('../',import.meta.url)), packet=makeFacultyPacket();
for(const c of packet.cases)c.audio='data:audio/mpeg;base64,'+(await readFile(path.join(root,c.audio))).toString('base64');
const css=await readFile(path.join(root,'faculty-review.css'),'utf8');
const app=(await readFile(path.join(root,'src/faculty-review.js'),'utf8')).replace(/^export /gm,'');
const data=JSON.stringify(packet).replace(/</g,'\\u003c');
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>Spanish placement review · Offline packet</title><style>${css}</style></head><body><main id="packet"></main>
<script type="application/json" id="examples">${data}</script><script>${app}
mountFacultyReview(document.querySelector('#packet'),JSON.parse(document.querySelector('#examples').textContent),{offline:true});</script></body></html>`;
const folder=path.join(root,'exports'),dest=path.join(folder,'pablo-placement-review.html');
await mkdir(folder,{recursive:true});await writeFile(dest+'.tmp',html);await rename(dest+'.tmp',dest);
console.log('Built the self-contained faculty packet with '+packet.cases.length+' interviews.');
