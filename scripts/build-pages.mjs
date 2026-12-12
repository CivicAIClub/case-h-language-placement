// Prepares the public demo for GitHub Pages.
//
//   node scripts/build-pages.mjs <empty folder> [base path]
//
// GitHub Pages serves this repo under /case-h-language-placement/, cannot rewrite
// /studio to index.html, and cannot send response headers. So this script runs the
// normal public build, then:
//   1. puts the base path in front of every root-relative address,
//   2. copies index.html to studio.html so /studio opens the studio,
//   3. moves the "do not index" and content security rules into each page's <head>.
import {spawnSync} from 'node:child_process';
import {copyFile, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
if (!process.argv[2]) throw new Error('Pass an empty directory for the GitHub Pages site.');
const output = path.resolve(process.argv[2]);
const base = (process.argv[3] || '/case-h-language-placement').replace(/\/+$/, '');
if (!/^\/[\w.-]+(\/[\w.-]+)*$/.test(base)) throw new Error('The base path must look like /repo-name.');

const build = spawnSync(process.execPath, [path.join(root, 'scripts/build-public.mjs'), output], {stdio: 'inherit'});
if (build.status !== 0) throw new Error('The public build failed.');

// The security rules the Vercel build sends as headers. frame-ancestors only works as
// a header, so it is left out here.
const vercel = JSON.parse(await readFile(path.join(output, 'vercel.json'), 'utf8'));
const headers = vercel.headers.find(entry => entry.source === '/(.*)').headers;
const csp = headers.find(header => header.key === 'Content-Security-Policy').value
  .split(';').map(part => part.trim()).filter(part => part && !part.startsWith('frame-ancestors')).join('; ');
await rm(path.join(output, 'vercel.json'));

// Every top-level folder and file the pages link to with a leading slash.
const entries = (await readdir(output)).map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const rooted = new RegExp('(["\'`(=])/(' + [...entries, 'studio', 'faculty-review'].join('|') + ')(?=[/"\'`?#)\\s]|$)', 'gm');

async function* textFiles(folder) {
  for (const entry of await readdir(folder, {withFileTypes: true})) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) yield* textFiles(full);
    else if (/\.(html|js|css)$/.test(entry.name)) yield full;
  }
}

let rewritten = 0;
for await (const file of textFiles(output)) {
  // The offline packet is one self-contained file that teachers download. Leave it alone.
  if (file.includes(path.join(output, 'exports') + path.sep)) continue;
  let text = await readFile(file, 'utf8');
  const before = text;
  text = text.replace(rooted, (match, lead, name) => lead + base + '/' + name);
  if (file.endsWith('.html')) {
    const meta = '<meta name="robots" content="noindex, nofollow">\n<meta http-equiv="Content-Security-Policy" content="' + csp + '">\n<meta name="referrer" content="no-referrer">';
    if (!text.includes('<head>')) throw new Error('No <head> in ' + file);
    text = text.replace('<head>', '<head>\n' + meta);
  }
  if (text !== before) { await writeFile(file, text); rewritten += 1; }
}

await copyFile(path.join(output, 'index.html'), path.join(output, 'studio.html'));
await writeFile(path.join(output, '.nojekyll'), '');
console.log('GitHub Pages site prepared under ' + base + '/ (' + rewritten + ' files adjusted).');
