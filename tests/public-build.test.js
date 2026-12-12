import test from 'node:test';
import assert from 'node:assert/strict';
import {access, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

const run = promisify(execFile);
const build = fileURLToPath(new URL('../scripts/build-public.mjs', import.meta.url));

test('the public site contains authored demo files and uses browser-only storage', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'case-h-public-build-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  await run(process.execPath, [build, dir]);
  const html = await readFile(path.join(dir, 'index.html'), 'utf8');
  assert.match(html, /name="placement-storage" content="browser"/);
  assert.doesNotMatch(await readFile(new URL('../index.html', import.meta.url), 'utf8'), /placement-storage/);
  assert.deepEqual((await readdir(dir)).sort(), ['assets','exports','faculty-review.css','faculty-review.html','guides.css','index.html','pomfret.css','src','student.css','styles.css','vercel.json']);
  assert.deepEqual(await readdir(path.join(dir, 'exports')), ['pablo-placement-review.html']);
  // Authored audio, the favicon, self-hosted fonts and (once recorded) each guide's own voice.
  assert.ok((await readdir(path.join(dir, 'assets'))).every(name => /^(faculty-case-|sol-|listening-)[a-z0-9-]+\.mp3$/.test(name) || ['favicon.svg','fonts','voices'].includes(name)));
  assert.ok((await readdir(path.join(dir, 'assets/fonts'))).every(name => /^[a-z-]+-latin-\d00-normal\.woff2$|^[A-Za-z]+-OFL\.txt$/.test(name)));
  const voices = await readdir(path.join(dir, 'assets/voices')).catch(() => []);
  for (const guide of voices) {
    assert.ok(['sol','luna','rio'].includes(guide), guide);
    assert.ok((await readdir(path.join(dir, 'assets/voices', guide))).every(name => /^[a-z0-9-]+-v1\.mp3$/.test(name)));
  }
  const site = JSON.parse(await readFile(path.join(dir, 'vercel.json'), 'utf8'));
  assert.ok(site.headers[0].headers.some(h => h.key === 'Content-Security-Policy' && h.value.includes("connect-src 'none'")));
  assert.ok(site.rewrites.some(r => r.source === '/studio' && r.destination === '/index.html'));
  await writeFile(path.join(dir, 'keep.txt'), 'Existing original');
  await assert.rejects(run(process.execPath, [build, dir]), /empty deployment directory/);
  assert.equal(await readFile(path.join(dir, 'keep.txt'), 'utf8'), 'Existing original');
});

// Every file the public pages ask for is in the build, and none of it comes from another site.
test('the public site has every file its pages, styles and modules ask for', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'case-h-public-links-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  await run(process.execPath, [build, dir]);
  const rewrites = new Map(JSON.parse(await readFile(path.join(dir, 'vercel.json'), 'utf8')).rewrites.map(r => [r.source.slice(1), r.destination.slice(1)]));
  const exists = file => access(path.join(dir, rewrites.get(file) ?? file)).then(() => true, () => false);
  const wanted = new Map();
  const want = (from, ref) => {
    assert.doesNotMatch(ref, /^(https?:)?\/\//, from + ' asks another site for ' + ref);
    if (/^(data|blob):|^#/.test(ref)) return;
    wanted.set(ref.startsWith('/') ? ref.slice(1) : path.posix.join(path.posix.dirname(from), ref), from);
  };
  for (const page of ['index.html', 'faculty-review.html']) {
    const html = await readFile(path.join(dir, page), 'utf8');
    for (const [, ref] of html.matchAll(/(?:href|src)="([^"]+)"/g)) want(page, ref);
  }
  for (const sheet of ['pomfret.css','guides.css','student.css','styles.css','faculty-review.css']) {
    const css = await readFile(path.join(dir, sheet), 'utf8');
    for (const [, ref] of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) want(sheet, ref);
  }
  const queue = ['src/app.js', 'src/faculty-review-entry.js'];
  for (const file of queue) {
    const source = await readFile(path.join(dir, file), 'utf8');
    for (const [, ref] of source.matchAll(/^(?:import|export)\s+[^;]*?\s+from\s+['"]([^'"]+)['"]/gm)) {
      want(file, ref);
      const target = path.posix.join(path.posix.dirname(file), ref);
      if (!queue.includes(target)) queue.push(target);
    }
  }
  assert.ok(wanted.has('src/guides/guide.js') && wanted.has('assets/fonts/poppins-latin-400-normal.woff2') && wanted.has('assets/favicon.svg'));
  for (const [file, from] of wanted) assert.ok(await exists(file), from + ' asks for ' + file + ', which the public build is missing');
});
