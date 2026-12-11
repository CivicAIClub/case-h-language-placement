// Checks the Pomfret look on the student pages: colors only from pomfret.css, square corners
// (the record dot is the one round thing in student.css; the guide art draws its own), no
// shadows or gradients, the serif only at 20 px or more, and labels at 11 px or more.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|\b(?:white|black|red|green|blue|gray|grey|silver|maroon|crimson|navy|purple|orange|yellow)\b/i;

// A flat list of {selector, body}, looking inside @media and @supports blocks.
function rules(css) {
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
      if (/^@(media|supports)/.test(selector)) walk(body);
      else if (!selector.startsWith('@')) found.push({selector, body});
      i = j;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  return found;
}
const values = (body, property) =>
  [...body.matchAll(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, 'g'))].map(m => m[1].trim());

test('student.css writes no colors of its own; every color comes from pomfret.css', async () => {
  for (const {selector, body} of rules(await read('student.css'))) {
    for (const declaration of body.split(';')) {
      const [property, ...rest] = declaration.split(':');
      const value = rest.join(':');
      if (!value || /^\s*--/.test(property)) continue;
      assert.doesNotMatch(value.replace(/var\(--pf-[\w-]+\)/g, ''), COLOR, `${selector} { ${declaration.trim()} }`);
    }
  }
});

test('student corners stay square, with no shadows or gradients', async () => {
  for (const {selector, body} of rules(await read('student.css'))) {
    for (const value of values(body, 'border-radius'))
      assert.ok(value === '0' || (selector === '.record-dot' && value === '50%'), `${selector} has border-radius ${value}`);
    for (const value of values(body, 'box-shadow')) assert.ok(value === 'none' || /:focus/.test(selector), `${selector} has box-shadow ${value}`);
    assert.doesNotMatch(body, /gradient\(|text-shadow\s*:\s*(?!none)/, `${selector} uses a gradient or text shadow`);
  }
});

test('the serif is only used at 20 px or more, and no student text is under 11 px', async () => {
  const css = await read('student.css');
  for (const {selector, body} of rules(css)) {
    const sizes = values(body, 'font-size');
    if (/font-family\s*:\s*var\(--pf-serif\)/.test(body)) {
      for (const size of sizes) {
        const px = /^([\d.]+)px$/.exec(size);
        assert.ok(px && Number(px[1]) >= 20, `${selector} sets the serif at ${size}`);
      }
    }
    for (const size of sizes) {
      const px = /^([\d.]+)px$/.exec(size);
      if (px) assert.ok(Number(px[1]) >= 11, `${selector} sets text at ${size}`);
    }
  }
  assert.match(css, /--student-label:\s*1[12]px/);
});

test('the student page uses the shared look, the guides and no outside files', async () => {
  const html = await read('index.html');
  for (const href of ['/styles.css', '/guides.css', '/student.css', '/assets/favicon.svg']) assert.ok(html.includes(`href="${href}"`), href);
  assert.ok(html.indexOf('/guides.css') < html.indexOf('/student.css'), 'student.css comes after guides.css so it can size the guides');
  assert.doesNotMatch(html, /(?:href|src)="(?:https?:)?\/\//);
  for (const file of ['src/student-view.js', 'src/student-call.js']) {
    const source = await read(file);
    assert.doesNotMatch(source, /\sstyle=["'`]/, `${file} has an inline style`);
    assert.doesNotMatch(source, /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?![\w-])/i, `${file} writes a hex color`);
    assert.doesNotMatch(source, /habla/i, `${file} still says habla`);
  }
  const view = await read('src/student-view.js');
  assert.match(view, /class="pf-band"/);
  assert.match(view, /Built by the Civic AI Club/);
  assert.match(view, /World Languages · Spanish Placement/);
});
