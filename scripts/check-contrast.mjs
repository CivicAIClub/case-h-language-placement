// Checks that every text color in pomfret.css is readable on the backgrounds it is used on.
//
// pomfret.css lists its pairs in a comment, one group at a time:
//   contrast: text --pf-ink --pf-muted
//   contrast: on   --pf-white --pf-paper
// Every "text" color in a group must reach 4.5:1 (WCAG AA for normal text) on every
// "on" color in the same group. Run it with: node scripts/check-contrast.mjs
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

export const MIN_RATIO = 4.5;

// Reads "--pf-name: value;" declarations and follows var(--pf-other) references.
export function readTokens(css) {
  const raw = new Map();
  for (const match of css.matchAll(/(--pf-[\w-]+)\s*:\s*([^;]+);/g)) {
    if (!raw.has(match[1])) raw.set(match[1], match[2].trim());
  }
  const resolve = (name, seen = new Set()) => {
    const value = raw.get(name);
    if (value === undefined) throw new Error(`pomfret.css has no ${name}`);
    const reference = /^var\((--pf-[\w-]+)\)$/.exec(value);
    if (!reference) return value;
    if (seen.has(name)) throw new Error(`${name} refers to itself`);
    seen.add(name);
    return resolve(reference[1], seen);
  };
  return {names: [...raw.keys()], resolve};
}

// Reads the "contrast: text ..." / "contrast: on ..." lines into groups.
export function readPairGroups(css) {
  const groups = [];
  for (const match of css.matchAll(/contrast:\s*(text|on)\s+([^\n*]+)/g)) {
    const names = match[2].trim().split(/\s+/);
    if (match[1] === 'text') groups.push({text: names, on: []});
    else if (groups.length && !groups.at(-1).on.length) groups.at(-1).on = names;
    else throw new Error('Each "contrast: on" line must follow a "contrast: text" line.');
  }
  if (!groups.length || groups.some(group => !group.on.length)) throw new Error('pomfret.css lists no complete contrast groups.');
  return groups;
}

export function parseHex(value) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (!hex) throw new Error(`Contrast colors must be #rgb or #rrggbb, not "${value}"`);
  const digits = hex[1].length === 3 ? [...hex[1]].map(d => d + d).join('') : hex[1];
  return [0, 2, 4].map(i => parseInt(digits.slice(i, i + 2), 16));
}

// Relative luminance and contrast ratio, as defined in WCAG 2.
export function luminance([r, g, b]) {
  const channel = v => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a, b) {
  const [light, dark] = [luminance(parseHex(a)), luminance(parseHex(b))].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

export function checkContrast(css) {
  const tokens = readTokens(css);
  const results = [];
  for (const group of readPairGroups(css)) {
    for (const text of group.text) {
      for (const background of group.on) {
        const ratio = contrastRatio(tokens.resolve(text), tokens.resolve(background));
        results.push({text, background, ratio, pass: ratio >= MIN_RATIO});
      }
    }
  }
  return results;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const css = await readFile(new URL('../pomfret.css', import.meta.url), 'utf8');
  const results = checkContrast(css);
  for (const r of results) {
    console.log(`${r.pass ? 'pass' : 'FAIL'}  ${r.ratio.toFixed(2).padStart(5)}:1  ${r.text} on ${r.background}`);
  }
  const failures = results.filter(r => !r.pass);
  console.log(failures.length
    ? `${failures.length} of ${results.length} pairs are below ${MIN_RATIO}:1.`
    : `All ${results.length} text and background pairs are at least ${MIN_RATIO}:1.`);
  if (failures.length) process.exitCode = 1;
}
