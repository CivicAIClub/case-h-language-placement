// Checks the Pomfret look on the faculty pages: colors only in pomfret.css, square corners,
// no shadows or gradients, readable contrast, and fonts served from this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {checkContrast} from '../scripts/check-contrast.mjs';
import {createAppServer} from '../server.mjs';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const FACULTY_CSS = ['styles.css', 'faculty-review.css'];
const FACULTY_CODE = ['faculty-review.html', 'src/app.js', 'src/faculty-review.js', 'scripts/build-faculty-packet.mjs'];
const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|\b(?:white|black|red|green|blue|gray|grey|silver|maroon|crimson|navy|purple|orange|yellow)\b/i;

// Turns a stylesheet into a flat list of {selector, declarations}, looking inside @media blocks.
function rules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const found = [];
  const walk = text => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open === -1) break;
      const selector = text.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const body = text.slice(open + 1, j - 1);
      if (selector.startsWith('@media') || selector.startsWith('@supports')) walk(body);
      else if (!selector.startsWith('@font-face') && !selector.startsWith('@import')) found.push({selector, body});
      i = j;
    }
  };
  walk(clean.replace(/@import[^;]+;/g, ''));
  return found;
}

const declarations = (body, property) =>
  [...body.matchAll(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, 'g'))].map(m => m[1].trim());

test('faculty stylesheets write no colors of their own; every color comes from pomfret.css', async () => {
  for (const file of FACULTY_CSS) {
    for (const {selector, body} of rules(await read(file))) {
      for (const declaration of body.split(';')) {
        const [property, ...rest] = declaration.split(':');
        const value = rest.join(':');
        if (!value || /^\s*--pf-/.test(property) || /^\s*content\s*$/.test(property)) continue;
        assert.doesNotMatch(value.replace(/var\(--pf-[\w-]+\)/g, ''), COLOR, `${file}: ${selector} { ${declaration.trim()} }`);
      }
    }
  }
});

test('faculty markup and scripts carry no inline styles or color values', async () => {
  for (const file of FACULTY_CODE) {
    const source = await read(file);
    assert.doesNotMatch(source, /\sstyle=["'`]/, `${file} has an inline style`);
    assert.doesNotMatch(source, /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?![\w-])/i, `${file} writes a hex color`);
  }
});

test('corners stay square (2 px at most); only the record dot is round', async () => {
  for (const file of ['pomfret.css', ...FACULTY_CSS]) {
    for (const {selector, body} of rules(await read(file))) {
      for (const value of declarations(body, 'border-radius')) {
        const ok = value.split(/\s+/).every(part => part === '0' || part === 'var(--pf-radius)' || part === 'var(--pf-radius-max)' || (/^[\d.]+px$/.test(part) && parseFloat(part) <= 2));
        assert.ok(ok || (selector === '.record-dot' && value === '50%'), `${file}: ${selector} has border-radius ${value}`);
      }
    }
  }
  const tokens = await read('pomfret.css');
  for (const name of ['--pf-radius', '--pf-radius-max']) {
    const value = new RegExp(`${name}:([^;]+);`).exec(tokens)[1].trim();
    assert.ok(value === '0' || parseFloat(value) <= 2, `${name} is ${value}`);
  }
});

test('no drop shadows or gradients; a box-shadow may only draw the focus ring', async () => {
  for (const file of ['pomfret.css', ...FACULTY_CSS]) {
    for (const {selector, body} of rules(await read(file))) {
      for (const value of declarations(body, 'box-shadow')) {
        assert.ok(value === 'none' || /:focus/.test(selector), `${file}: ${selector} has box-shadow ${value}`);
      }
      assert.doesNotMatch(body, /gradient\(/, `${file}: ${selector} uses a gradient`);
      assert.doesNotMatch(body, /text-shadow\s*:\s*(?!none)/, `${file}: ${selector} uses a text shadow`);
    }
  }
});

test('every text and background pair in the tokens reaches 4.5:1', async () => {
  const results = checkContrast(await read('pomfret.css'));
  assert.ok(results.length >= 20);
  for (const r of results) assert.ok(r.pass, `${r.text} on ${r.background} is ${r.ratio.toFixed(2)}:1`);
});

test('the serif is used only at 20 px or larger', async () => {
  for (const file of ['pomfret.css', ...FACULTY_CSS]) {
    for (const {selector, body} of rules(await read(file))) {
      if (!/font-family\s*:\s*var\(--pf-serif\)/.test(body)) continue;
      for (const size of declarations(body, 'font-size')) {
        const px = /^([\d.]+)px$/.exec(size);
        assert.ok(px && Number(px[1]) >= 20, `${file}: ${selector} sets the serif at ${size}`);
      }
    }
  }
});

test('faculty pages load the shared look, the fonts and the favicon from this computer', async () => {
  assert.match(await read('styles.css'), /^[\s\S]*?@import url\('pomfret\.css'\);/);
  const review = await read('faculty-review.html');
  assert.match(review, /href="\/pomfret\.css"/);
  assert.match(review, /rel="icon" href="\/assets\/favicon\.svg"/);
  assert.match(review, /class="pf-band"/);
  assert.match(review, /Built by the Civic AI Club/);
  assert.doesNotMatch(review, /habla/i);
  assert.doesNotMatch(await read('src/app.js'), />habla</i);
  const css = await read('pomfret.css');
  assert.doesNotMatch(css, /url\(['"]?(https?:)?\/\//, 'pomfret.css loads something from outside');
  for (const match of css.matchAll(/url\('(assets\/fonts\/[\w-]+\.woff2)'\)/g)) assert.ok((await stat(new URL('../' + match[1], import.meta.url))).size > 4000, match[1]);
  for (const license of ['assets/fonts/Poppins-OFL.txt', 'assets/fonts/PlayfairDisplay-OFL.txt']) assert.match(await read(license), /SIL Open Font License/);
  const packet = await read('exports/pablo-placement-review.html');
  assert.match(packet, /font-src data:/);
  assert.match(packet, /url\('data:font\/woff2;base64,/);
  assert.doesNotMatch(packet, /url\('assets\//, 'the offline packet must not point at font files beside it');
});

test('the local server serves pomfret.css, the bundled fonts and the favicon', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'case-h-look-'));
  const server = createAppServer({dataDir});
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  t.after(async () => { await new Promise(ok => server.close(ok)); await rm(dataDir, {recursive: true, force: true}); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const css = await fetch(base + '/pomfret.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  const font = await fetch(base + '/assets/fonts/poppins-latin-400-normal.woff2');
  assert.equal(font.status, 200);
  assert.equal(font.headers.get('content-type'), 'font/woff2');
  assert.equal((await fetch(base + '/assets/favicon.svg')).status, 200);
  assert.equal((await fetch(base + '/assets/fonts/Poppins-OFL.txt')).status, 404);
  assert.equal((await fetch(base + '/assets/fonts/../../server.mjs')).status, 404);
});
