// Break-pass tests from the fresh-eyes review of the Pomfret upgrade. Each one failed
// before its fix. Fake data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession, respond, earlyFinishNote, exportReport} from '../src/domain.js';
import {STUDENT_ENTRY} from '../src/student-attempt.js';

const attempt = () => newSession({mode:'practice', conditions:{entry:STUDENT_ENTRY, responseMode:'recording'}});

test('two unfamiliar answers on the last two questions are a normal finish, not an early one', () => {
  let s = attempt();
  // Answer until only two questions are left, then say both are unfamiliar.
  while (!s.complete && s.turns.length < 5) s = respond(s, {kind:'recorded'});
  assert.equal(s.complete, false);
  s = respond(s, {kind:'unknown'});
  assert.equal(s.complete, false, 'one unfamiliar answer keeps going');
  s = respond(s, {kind:'not-learned'});
  assert.equal(s.complete, true, 'the conversation was at its last question anyway');
  assert.equal(s.turns.length, 7);
  assert.equal(s.earlyFinish, undefined, 'no question was skipped, so the record must not say it ended early');
  assert.equal(earlyFinishNote(s), '');
  assert.doesNotMatch(exportReport(s), /ended early/);
});

test('a saved attempt names one of the three guides, or none', async () => {
  const {validateSession} = await import('../src/storage.js');
  const s = attempt();
  assert.ok(validateSession(s), 'no guide yet is fine');
  for (const guide of ['sol', 'luna', 'rio']) assert.ok(validateSession({...s, conditions:{...s.conditions, guide}}), guide);
  for (const guide of ['', 'Sol', 'bob', '<img src=x onerror=alert(1)>', 'x'.repeat(5000), 7, null, {id:'sol'}]) {
    assert.equal(validateSession({...s, conditions:{...s.conditions, guide}}), false, `rejects ${JSON.stringify(guide).slice(0, 40)}`);
  }
});

test('a clip that reports a huge length does not freeze the guide', async () => {
  const {estimatedLoudness, buildTimeline, sampleTimeline} = await import('../src/guides/timing.js');
  // A damaged or streaming file can report a length of hours. The estimate before the real
  // loudness is ready must stay small instead of allocating gigabytes.
  for (const ms of [3.6e6 * 5, 1e10, Number.MAX_VALUE]) {
    const started = Date.now();
    const loudness = estimatedLoudness('¿Qué te gusta hacer?', ms);
    assert.ok(loudness.levels.length <= 60000, `${ms} ms gave ${loudness.levels.length} frames`);
    const timeline = buildTimeline('¿Qué te gusta hacer?', loudness);
    assert.equal(typeof sampleTimeline(timeline, 1000).voiced, 'boolean');
    assert.ok(Date.now() - started < 1000, 'quick');
  }
});
