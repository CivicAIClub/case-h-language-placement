import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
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
  assert.deepEqual((await readdir(dir)).sort(), ['assets','exports','faculty-review.css','faculty-review.html','index.html','practice.css','practice.html','src','student.css','styles.css','vercel.json']);
  assert.deepEqual(await readdir(path.join(dir, 'exports')), ['pablo-placement-review.html']);
  assert.ok((await readdir(path.join(dir, 'assets'))).every(name => /^(faculty-case-|sol-|listening-)[a-z0-9-]+\.mp3$/.test(name)));
  const site = JSON.parse(await readFile(path.join(dir, 'vercel.json'), 'utf8'));
  assert.ok(site.headers[0].headers.some(h => h.key === 'Content-Security-Policy' && h.value.includes("connect-src 'none'")));
  assert.ok(site.rewrites.some(r => r.source === '/studio' && r.destination === '/index.html'));
  await writeFile(path.join(dir, 'keep.txt'), 'Existing original');
  await assert.rejects(run(process.execPath, [build, dir]), /empty deployment directory/);
  assert.equal(await readFile(path.join(dir, 'keep.txt'), 'utf8'), 'Existing original');
});
