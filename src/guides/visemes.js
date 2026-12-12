// Spanish text to mouth shapes.
//
// Spanish spelling follows its sounds closely, so we can read the order of mouth shapes
// straight from the question's text. Each letter (or letter pair, like "ch" or "qu")
// becomes one of the shapes below, with a rough length. Punctuation becomes a pause.
// timing.js then stretches this list over the loudness of the real recording.

export const MOUTH_SHAPES = Object.freeze(['closed','a','e','i','o','u','consonant','f']);

// Rough relative lengths. A stressed vowel (with an accent mark) is a little longer.
const VOWEL = 1, STRESSED = 1.3, CONSONANT = .55, LIPS = .6, TRILL = .8;
const SHORT_PAUSE = 1.5, LONG_PAUSE = 2.5;

const VOWELS = {a:'a',e:'e',i:'i',o:'o',u:'u','á':'a','é':'e','í':'i','ó':'o','ú':'u','ü':'u'};
const STRESS = new Set(['á','é','í','ó','ú']);
const LIP_LETTERS = new Set(['m','b','p','v']);          // in Spanish, b and v both close the lips
const SENTENCE_END = new Set(['.','?','!','¿','¡','…']);
const PHRASE_BREAK = new Set([',',';',':','«','»','"','“','”','(',')','—','–']);
const isLetter = ch => ch !== undefined && /\p{L}/u.test(ch);
// The next letter, looking past spaces (words run together when spoken) but not punctuation.
function nextLetter(chars, index) {
  let next = index + 1;
  while (chars[next] === ' ') next++;
  return chars[next];
}

// Returns [{shape, weight, kind}] where kind is 'vowel', 'consonant' or 'pause'.
export function spanishToShapes(text) {
  const chars = [...String(text ?? '').toLocaleLowerCase('es')];
  const out = [];
  const push = (shape, weight, kind) => out.push({shape, weight, kind});
  for (let index = 0; index < chars.length; index++) {
    const ch = chars[index], next = chars[index + 1], after = chars[index + 2];
    if (VOWELS[ch]) { push(VOWELS[ch], STRESS.has(ch) ? STRESSED : VOWEL, 'vowel'); continue; }
    if (SENTENCE_END.has(ch)) { push('closed', LONG_PAUSE, 'pause'); continue; }
    if (PHRASE_BREAK.has(ch)) { push('closed', SHORT_PAUSE, 'pause'); continue; }
    if (!isLetter(ch)) continue;                          // spaces, digits and symbols
    if (ch === 'h') continue;                             // silent on its own; "ch" is read at the c
    if (ch === 'c' && next === 'h') { push('consonant', CONSONANT, 'consonant'); index++; continue; }
    if ((ch === 'q' || ch === 'g') && next === 'u' && (after === 'e' || after === 'i' || after === 'é' || after === 'í')) {
      push('consonant', CONSONANT, 'consonant'); index++; continue;     // que, qui, gue, gui: the u is silent
    }
    if (ch === 'l' && next === 'l') { push('consonant', CONSONANT, 'consonant'); index++; continue; }
    if (ch === 'r' && next === 'r') { push('consonant', TRILL, 'consonant'); index++; continue; }
    if (ch === 'y' && !isLetter(next)) { push('i', VOWEL, 'vowel'); continue; }     // "y", "hoy", "muy"
    if (ch === 'n' && LIP_LETTERS.has(nextLetter(chars, index))) { push('closed', LIPS, 'consonant'); continue; } // "un beso" sounds like "um beso"
    if (LIP_LETTERS.has(ch)) { push('closed', LIPS, 'consonant'); continue; }
    if (ch === 'f') { push('f', LIPS, 'consonant'); continue; }
    push('consonant', ch === 'r' && !isLetter(chars[index - 1]) ? TRILL : CONSONANT, 'consonant');
  }
  return tidy(out);
}

// Join repeated shapes and pauses, and drop pauses at the very start and end.
function tidy(tokens) {
  const out = [];
  for (const token of tokens) {
    const last = out.at(-1);
    if (last && last.kind === 'pause' && token.kind === 'pause') { last.weight = Math.max(last.weight, token.weight); continue; }
    if (last && last.kind === 'consonant' && token.kind === 'consonant' && last.shape === token.shape) { last.weight += token.weight; continue; }
    out.push({...token});
  }
  while (out[0]?.kind === 'pause') out.shift();
  while (out.at(-1)?.kind === 'pause') out.pop();
  return out;
}

// Split the token list into phrases at each pause. Used to line pauses up with silences.
export function phrases(tokens) {
  const groups = [[]];
  for (const token of tokens) {
    if (token.kind === 'pause') { if (groups.at(-1).length) groups.push([]); }
    else groups.at(-1).push(token);
  }
  return groups.filter(group => group.length);
}
