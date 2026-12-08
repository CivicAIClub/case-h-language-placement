import test from 'node:test';
import assert from 'node:assert/strict';
import { WRITTEN_TASKS, getWrittenTask, createWrittenWork, validateWrittenSubmission } from '../src/written.js';

test('three original task sets expose passages and separate reading and writing prompts', () => {
  assert.deepEqual(WRITTEN_TASKS.map(task => task.id), ['beginner', 'intermediate', 'strong']);
  for (const task of WRITTEN_TASKS) {
    for (const field of ['title', 'level', 'passage', 'readingPrompt', 'writingPrompt', 'note']) {
      assert.equal(typeof task[field], 'string');
      assert.ok(task[field].length > 0);
    }
    assert.match(task.note, /original|invented/i);
    assert.match(task.note, /not.*validated|unvalidated/i);
    assert.equal(getWrittenTask(task.id).id, task.id);
  }
});

test('unknown or forged task IDs never silently select another exercise', () => {
  for (const id of ['missing', '__proto__', 'constructor', '', undefined, null, { id: 'beginner' }]) {
    assert.equal(getWrittenTask(id), null);
    assert.throws(() => createWrittenWork({ taskId: id }), /Choose a valid reading and writing task/);
    assert.ok(validateWrittenSubmission({ taskId: id, readingAnswer: 'Una respuesta.', writingAnswer: 'Otra respuesta.' })
      .some(error => /valid reading and writing task/.test(error)));
  }
});

test('blank work is a draft with a source, version and preserved task snapshot', () => {
  const work = createWrittenWork({ taskId: 'beginner' });
  assert.equal(work.version, 1);
  assert.equal(work.source, 'learner-authored');
  assert.equal(work.readingAnswer, '');
  assert.equal(work.writingAnswer, '');
  assert.equal(work.submittedAt, null);
  assert.deepEqual(work.taskSnapshot, getWrittenTask('beginner'));
  assert.notEqual(work.taskSnapshot, getWrittenTask('beginner'));
  assert.deepEqual(validateWrittenSubmission(work), [
    'Add a response to the reading question before submitting.',
    'Add a writing response before submitting.'
  ]);
});

test('both responses are required for submission and whitespace does not count', () => {
  const work = createWrittenWork({ taskId: 'intermediate', readingAnswer: ' \n\t ', writingAnswer: 'Escribo aquí.' });
  assert.equal(validateWrittenSubmission(work).length, 1);
  assert.match(validateWrittenSubmission(work)[0], /reading question/);
  work.readingAnswer = 'Una respuesta al texto.';
  work.writingAnswer = '\u00a0\n';
  assert.equal(validateWrittenSubmission(work).length, 1);
  assert.match(validateWrittenSubmission(work)[0], /writing response/);
});

test('responses retain Unicode, line breaks, and original spacing without grading', () => {
  const input = {
    taskId: 'strong',
    readingAnswer: '  La reunión será el miércoles.\n¡Sí, me gustaría ir! 🪴  ',
    writingAnswer: 'Si tuviéramos más tiempo, hablaríamos allí.\nEspero que todos participen.'
  };
  const before = structuredClone(input);
  const work = createWrittenWork(input);
  assert.deepEqual(input, before);
  assert.equal(work.readingAnswer, input.readingAnswer);
  assert.equal(work.writingAnswer, input.writingAnswer);
  assert.deepEqual(validateWrittenSubmission(work), []);
  assert.equal(work.submittedAt, null, 'Answering alone must not claim the learner submitted the draft.');
  for (const field of ['score', 'scores', 'grade', 'suggestedCourse', 'proficiency', 'assessment']) {
    assert.equal(Object.hasOwn(work, field), false);
  }
});

test('exactly 4,000 Unicode code points are accepted independently for each answer', () => {
  const readingAnswer = 'ñ'.repeat(4000);
  const writingAnswer = '🪴'.repeat(4000);
  const work = createWrittenWork({ taskId: 'beginner', readingAnswer, writingAnswer });
  assert.equal(work.readingAnswer, readingAnswer);
  assert.equal(work.writingAnswer, writingAnswer);
  assert.deepEqual(validateWrittenSubmission(work), []);
});

test('oversized answers are rejected without truncating the learner evidence', () => {
  const oversized = 'á'.repeat(4001);
  for (const field of ['readingAnswer', 'writingAnswer']) {
    const input = { taskId: 'beginner', readingAnswer: 'Lectura.', writingAnswer: 'Escritura.', [field]: oversized };
    assert.throws(() => createWrittenWork(input), /4,000 characters/);
    const before = structuredClone(input);
    const errors = validateWrittenSubmission(input);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /4,000 characters/);
    assert.deepEqual(input, before);
  }
});

test('malformed answers cannot masquerade as learner text', () => {
  for (const answer of [null, 42, ['respuesta'], { text: 'respuesta' }]) {
    const input = { taskId: 'beginner', readingAnswer: answer, writingAnswer: 'Texto.' };
    assert.throws(() => createWrittenWork(input), /must be text/);
    assert.ok(validateWrittenSubmission(input).some(error => /must be text/.test(error)));
  }
  for (const input of [null, undefined, false, [], 'respuesta']) {
    assert.ok(validateWrittenSubmission(input).length > 0);
  }
});

test('task content and each historical snapshot are independent and immutable', () => {
  const first = createWrittenWork({ taskId: 'intermediate' });
  const second = createWrittenWork({ taskId: 'intermediate' });
  const expected = first.taskSnapshot.passage;
  assert.notEqual(first.taskSnapshot, second.taskSnapshot);
  assert.throws(() => { getWrittenTask('intermediate').passage = 'Changed'; }, TypeError);
  assert.throws(() => { WRITTEN_TASKS.push({ id: 'new' }); }, TypeError);
  assert.throws(() => { first.taskSnapshot.passage = 'Changed'; }, TypeError);
  assert.equal(second.taskSnapshot.passage, expected);
  assert.equal(getWrittenTask('intermediate').passage, expected);
  assert.equal(JSON.parse(JSON.stringify(first)).taskSnapshot.passage, expected);
});

test('validation neither submits nor rewrites existing historical prompt text', () => {
  const work = JSON.parse(JSON.stringify(createWrittenWork({ taskId: 'strong', readingAnswer: 'Respuesta.', writingAnswer: 'Texto.' })));
  work.taskSnapshot.passage = 'A saved historical passage from an earlier task revision.';
  const before = structuredClone(work);
  assert.deepEqual(validateWrittenSubmission(work), []);
  assert.deepEqual(work, before);
});
