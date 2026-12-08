import test from 'node:test';
import assert from 'node:assert/strict';
import { PROMPTS, PRACTICE_SEQUENCE, preferredResponse } from '../src/examples.js';
import { makeDemoSession, newSession, normalizeSession, respond } from '../src/domain.js';

const futurePrompt = () => PROMPTS.find(prompt => prompt.id === 'future');
const futureForms = text => (text.match(/(?<!\p{L})(?:aprenderé|practicaré|tocaré|pediré|estudiaré|haré)(?!\p{L})/giu) || []).map(form => form.toLowerCase());

test('the final future question elicits simple-future forms rather than only wishes', () => {
  const prompt = futurePrompt();
  assert.match(prompt.es, /qué harás/i);
  assert.match(prompt.es, /cómo practicarás/i);
  assert.match(prompt.focus, /simple future tense/i);
  assert.equal(prompt.level, 2);
});

test('the demonstrated future example actually contains multiple simple-future verbs', () => {
  const response = futurePrompt().responses.find(response => response.id === 'future-connected');
  assert.equal(response.status, 'demonstrated');
  assert.ok(new Set(futureForms(response.text)).size >= 3,
    'A wish such as “Me gustaría aprender” is not evidence of producing simple-future forms.');
  assert.match(response.note, /^Authored example:/);
  assert.match(response.note, /simple.future/i);
  assert.match(response.note, /teacher|reviewer/i);
});

test('the limited future example distinguishes basic evidence from general control', () => {
  const response = futurePrompt().responses.find(response => response.id === 'future-short');
  assert.equal(response.status, 'developing');
  assert.equal(new Set(futureForms(response.text)).size, 1);
  assert.match(response.note, /^Authored example:/);
  assert.match(response.note, /limited|inconsistent/i);
  assert.match(response.note, /not.*control/i);
});

test('future prompt and response identifiers stay compatible and end both paths', () => {
  const prompt = futurePrompt();
  assert.deepEqual(prompt.responses.map(response => response.id), ['future-connected', 'future-short']);
  assert.ok(prompt.responses.every(response => response.next === null));
  assert.equal(PRACTICE_SEQUENCE.at(-1), 'future');
  assert.equal(PRACTICE_SEQUENCE.filter(id => id === 'future').length, 1);
  assert.equal(preferredResponse('future', 'ines'), 'future-connected');
});

test('new authored and practice sessions collect the revised future target', () => {
  const demonstration = makeDemoSession('ines');
  const example = demonstration.turns.find(turn => turn.promptId === 'future');
  assert.ok(example);
  assert.match(example.focus, /simple future tense/i);
  assert.ok(new Set(futureForms(example.answer)).size >= 3);
  assert.equal(example.observation.source, 'authored-example');
  let practice = newSession({ mode: 'practice' });
  while (!practice.complete) practice = respond(practice, { kind: 'typed', text: 'Respuesta inventada.' });
  const practiceTurn = practice.turns.find(turn => turn.promptId === 'future');
  assert.match(practiceTurn.question, /qué harás/i);
  assert.equal(practiceTurn.observation.source, 'unassessed');
});

test('normalizing a legacy session preserves its earlier future question and answer', () => {
  const oldPrompt = {
    id: 'future', es: '¿Qué te gustaría aprender o hacer el próximo año? ¿Por qué?',
    en: 'What would you like to learn or do next year? Why?',
    focus: 'Expressing a future intention', level: 1, reason: 'Saved original question.'
  };
  const oldTurn = {
    id: 'legacy-future-turn', promptId: 'future', question: oldPrompt.es,
    translation: oldPrompt.en, focus: oldPrompt.focus, level: 1,
    answer: 'Me gustaría aprender a tocar la guitarra porque me encanta la música y quiero tocar con mis amigos.',
    kind: 'sample', observation: {
      source: 'authored-example', status: 'demonstrated',
      note: 'Authored example: a future-oriented personal goal is explained. This question does not establish control of the simple future tense.'
    }, startedAtMs: 1000, endedAtMs: 2000
  };
  const saved = { ...newSession(), currentPrompt: oldPrompt, turns: [oldTurn] };
  const normalized = normalizeSession(saved);
  assert.deepEqual(normalized.currentPrompt, oldPrompt);
  assert.deepEqual(normalized.turns, [oldTurn]);
  assert.deepEqual(saved.turns, [oldTurn]);
});
