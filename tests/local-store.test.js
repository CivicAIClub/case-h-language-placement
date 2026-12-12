import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, rm, mkdir, chmod, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { createLocalStore, MAX_RECORDING_BYTES, validSessionId, validRecordingMime } from '../local-store.mjs';
import { reviewSessionWrite } from '../src/session-write.js';
import { newSession, respond } from '../src/domain.js';

const fixture = (id = 'practice-one') => ({
  id, createdAt: '2026-10-30T17:00:00.000Z', mode: 'practice',
  learner: { name: 'Invented learner', background: 'Practice' }, turns: [],
  currentPrompt: { id: 'intro', es: '¿Qué haces?' }, complete: false,
  review: { marks: {}, scores: {}, placement: '', notes: '' },
});
async function setup(t) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'case-h-store-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  return { dataDir, store: createLocalStore({ dataDir }) };
}
const recordingPath = (dataDir, id) => path.join(dataDir, 'recordings', `${createHash('sha256').update(id).digest('hex')}.recording`);

test('student writes cannot create or replace faculty transcripts, including recovered and newly submitted turns', async () => {
  const start = newSession({mode:'practice', conditions:{entry:'student-placement', responseMode:'recording'}});
  const first = respond(start, {kind:'recorded', atMs:1000});
  first.turns[0].transcript = 'Student-supplied text';
  first.recordingRecovery = {unmergedTurns:[structuredClone(first.turns[0])]};
  const saved = await reviewSessionWrite(first, null, {student:true});
  assert.equal(Object.hasOwn(saved.turns[0], 'transcript'), false);
  assert.equal(Object.hasOwn(saved.recordingRecovery.unmergedTurns[0], 'transcript'), false);
  saved.turns[0].transcript = 'Faculty-only edit';
  const next = respond(saved, {kind:'recorded', atMs:2000});
  for (const turn of next.turns) turn.transcript = 'Student-supplied text';
  const updated = await reviewSessionWrite(next, saved, {student:true});
  assert.equal(updated.turns[0].transcript, 'Faculty-only edit');
  assert.equal(Object.hasOwn(updated.turns[1], 'transcript'), false);
});

test('a faculty reset cannot reopen an invitation after recording starts, even before the first reply', async t => {
  const {store} = await setup(t);
  const input = fixture();
  input.conditions = {entry:'student-placement', responseMode:'recording', invited:true, studentStarted:true};
  const saved = await store.save(input);
  const reset = structuredClone(saved);
  reset.conditions.studentStarted = false;
  await store.beginRecovery(saved.id, {attemptId:'first', sessionCreatedAt:saved.createdAt});
  await assert.rejects(store.save(reset), error => error.status === 409 && error.code === 'INVITATION_IN_USE');
  assert.equal((await store.list())[0].conditions.studentStarted, true);
  assert.equal((await store.getRecovery(saved.id)).attemptId, 'first');
  await store.discardRecovery(saved.id, 'first');
  assert.equal((await store.save(reset)).conditions.studentStarted, false);
});

test('sessions survive a new store and returned objects cannot mutate persisted data', async t => {
  const { dataDir, store } = await setup(t);
  const input = fixture();
  const saved = await store.save(input);
  assert.equal(saved.revision, 1);
  assert.equal(input.revision, undefined);
  saved.learner.name = 'Changed return value';
  const after = createLocalStore({ dataDir });
  assert.equal((await after.list())[0].learner.name, 'Invented learner');
  assert.equal((await after.list())[0].revision, 1);
  assert.equal((await readdir(dataDir)).some(name => name.endsWith('.tmp')), false);
});

test('optimistic revisions reject stale updates without losing the accepted review', async t => {
  const { dataDir, store } = await setup(t);
  const initial = await store.save(fixture());
  const other = createLocalStore({ dataDir });
  const updated = await store.save({ ...initial, review: { ...initial.review, notes: 'First teacher edit' } });
  assert.equal(updated.revision, 2);
  await assert.rejects(other.save({ ...initial, review: { ...initial.review, notes: 'Stale edit' } }), error =>
    error.status === 409 && /refresh/i.test(error.message));
  await assert.rejects(store.save(fixture()), error => error.status === 409);
  assert.equal((await other.list())[0].review.notes, 'First teacher edit');
});

test('legacy course decisions gain canonical defaults without losing teacher notes', async t => {
  const { dataDir, store } = await setup(t);
  const legacy = fixture();
  legacy.review.placement = 'Spanish 5 Honors';
  legacy.review.notes = 'An invented historical review note.';
  const saved = await store.save(legacy);
  assert.equal(saved.review.placement, 'Advanced Spanish Language and Culture');
  assert.equal(saved.review.notes, legacy.review.notes);
  assert.equal(saved.learner.coursework.years, null);
  assert.equal(saved.review.context.status, 'pending');
  assert.equal((await createLocalStore({ dataDir }).list())[0].review.notes, legacy.review.notes);
});

test('concurrent stores serialize writes and only one edit of a revision wins', async t => {
  const { dataDir, store } = await setup(t);
  const other = createLocalStore({ dataDir });
  await Promise.all([store.save(fixture('one')), other.save(fixture('two'))]);
  assert.equal((await store.list()).length, 2);
  const initial = (await store.list()).find(item => item.id === 'one');
  const result = await Promise.allSettled([store.save(initial), other.save(initial)]);
  assert.equal(result.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(result.find(item => item.status === 'rejected').reason.status, 409);
});

test('malformed disk data is backed up and preserved without accepting new writes', async t => {
  const { dataDir, store } = await setup(t);
  await writeFile(path.join(dataDir, 'sessions.json'), '{damaged');
  await assert.rejects(store.list(), error => error.status === 503 && /preserved|backup/i.test(error.message));
  await assert.rejects(store.save(fixture()), error => error.status === 503);
  assert.equal(await readFile(path.join(dataDir, 'sessions.json'), 'utf8'), '{damaged');
  const backups = (await readdir(dataDir)).filter(name => name.startsWith('sessions.corrupt-'));
  assert.equal(backups.length, 1);
  assert.equal(await readFile(path.join(dataDir, backups[0]), 'utf8'), '{damaged');
});

test('unsafe IDs, poison keys, malformed fields and invalid revisions cannot reach disk', async t => {
  const { store } = await setup(t);
  for (const id of ['../outside', '/absolute', 'a.b', '', 'a'.repeat(201)]) {
    assert.equal(validSessionId(id), false);
    await assert.rejects(store.save(fixture(id)), error => error.status === 400);
  }
  const unsafe = JSON.parse(JSON.stringify(fixture()).replace('"marks":{}', '"marks":{"__proto__":"bad"}'));
  for (const value of [unsafe, { ...fixture(), turns: 'wrong' }, { ...fixture(), revision: -1 }, { ...fixture(), revision: 1.2 }]) {
    await assert.rejects(store.save(value), error => error.status === 400);
  }
  await assert.rejects(store.save({ ...fixture(), revision: 9 }), error => error.status === 409);
  assert.deepEqual(await store.list(), []);
});

test('invalid stored sessions and duplicate IDs preserve the file as corrupt', async t => {
  const { dataDir, store } = await setup(t);
  const saved = await store.save(fixture());
  const raw = JSON.stringify({ version: 1, sessions: [saved, saved] });
  await writeFile(path.join(dataDir, 'sessions.json'), raw);
  await assert.rejects(store.list(), error => error.status === 503);
  assert.equal(await readFile(path.join(dataDir, 'sessions.json'), 'utf8'), raw);
});

test('persisted sessions must have positive revisions', async t => {
  const { dataDir, store } = await setup(t);
  for (const revision of [undefined, 0]) {
    const session = fixture();
    if (revision !== undefined) session.revision = revision;
    const raw = JSON.stringify({ version: 1, sessions: [session] });
    await writeFile(path.join(dataDir, 'sessions.json'), raw);
    await assert.rejects(store.list(), error => error.status === 503);
    assert.equal(await readFile(path.join(dataDir, 'sessions.json'), 'utf8'), raw);
  }
});

test('a bounded but oversized session cannot replace a saved session', async t => {
  const { store } = await setup(t);
  const saved = await store.save({ ...fixture(), revision: 0 });
  await assert.rejects(store.save({ ...saved, extraEvidence: Array.from({ length: 24 }, () => 'x'.repeat(50000)) }), error => error.status === 413);
  assert.equal((await store.list())[0].revision, 1);
  assert.equal((await store.list())[0].extraEvidence, undefined);
});

test('recordings persist as one file with correct MIME, require a session and delete with it', async t => {
  const { dataDir, store } = await setup(t);
  const buffer = Buffer.from('synthetic recording');
  await assert.rejects(store.saveRecording('missing', buffer, 'video/webm'), error => error.status === 404);
  const saved = await store.save(fixture());
  assert.deepEqual(await store.saveRecording(saved.id, buffer, 'video/webm;codecs=vp8,opus'), { persistent: true });
  assert.equal((await store.list())[0].revision, saved.revision);
  const reopened = createLocalStore({ dataDir });
  const recording = await reopened.getRecording(saved.id);
  assert.deepEqual(recording.buffer, buffer);
  assert.equal(recording.mimeType, 'video/webm;codecs=vp8,opus');
  assert.equal((await readdir(path.join(dataDir, 'recordings'))).length, 1);
  await assert.rejects(store.remove(saved.id, 99), error => error.status === 409);
  assert.deepEqual((await store.getRecording(saved.id)).buffer, buffer);
  assert.deepEqual(await store.remove(saved.id, saved.revision), { persistent: true });
  assert.deepEqual(await reopened.list(), []);
  assert.equal(await reopened.getRecording(saved.id), null);
  assert.deepEqual(await readdir(path.join(dataDir, 'recordings')), []);
});

test('case-distinct session IDs keep separate recordings on case-insensitive filesystems', async t => {
  const { dataDir, store } = await setup(t);
  const upper = await store.save(fixture('Case'));
  const lower = await store.save(fixture('case'));
  await store.saveRecording(upper.id, Buffer.from('UPPER recording'), 'audio/webm');
  await store.saveRecording(lower.id, Buffer.from('lower recording'), 'audio/webm');
  assert.equal((await store.getRecording(upper.id)).buffer.toString(), 'UPPER recording');
  assert.equal((await store.getRecording(lower.id)).buffer.toString(), 'lower recording');
  const names = await readdir(path.join(dataDir, 'recordings'));
  assert.equal(new Set(names.map(name => name.toLowerCase())).size, 2);
  await store.remove(upper.id, upper.revision);
  assert.equal((await store.getRecording(lower.id)).buffer.toString(), 'lower recording');
});

test('failed metadata commit restores the recording bytes and allows a successful retry', async t => {
  if (process.getuid?.() === 0) { t.skip('Filesystem permission failures cannot be reproduced as root.'); return; }
  const { dataDir, store } = await setup(t);
  const saved = await store.save(fixture());
  const original = Buffer.from('synthetic recording that must survive');
  await store.saveRecording(saved.id, original, 'video/webm');
  // The recording directory stays writable; only atomic metadata writes fail.
  await chmod(dataDir, 0o500);
  try {
    await assert.rejects(store.remove(saved.id, saved.revision), error => error.status === 503);
    assert.equal((await store.list())[0].id, saved.id);
    assert.deepEqual((await createLocalStore({ dataDir }).getRecording(saved.id))?.buffer, original);
  } finally { await chmod(dataDir, 0o700); }
  await store.remove(saved.id, saved.revision);
  assert.deepEqual(await store.list(), []);
  assert.deepEqual(await readdir(path.join(dataDir, 'recordings')), []);
});

test('restart restores a staged recording when its session deletion did not commit', async t => {
  const { dataDir, store } = await setup(t);
  const saved = await store.save(fixture());
  const bytes = Buffer.from('recoverable pre-commit recording');
  await store.saveRecording(saved.id, bytes, 'audio/webm');
  const filename = recordingPath(dataDir, saved.id);
  await rename(filename, filename + '.deleting');
  const reopened = createLocalStore({ dataDir });
  assert.equal((await reopened.list())[0].id, saved.id);
  assert.deepEqual((await reopened.getRecording(saved.id)).buffer, bytes);
  assert.deepEqual(await readdir(path.join(dataDir, 'recordings')), [path.basename(filename)]);
});

test('restart finishes a committed recording deletion and deletion retry is idempotent', async t => {
  const { dataDir, store } = await setup(t);
  const saved = await store.save(fixture());
  await store.saveRecording(saved.id, Buffer.from('completed deletion'), 'audio/webm');
  const filename = recordingPath(dataDir, saved.id);
  await rename(filename, filename + '.deleting');
  await writeFile(path.join(dataDir, 'sessions.json'), JSON.stringify({ version: 1, sessions: [] }));
  const reopened = createLocalStore({ dataDir });
  assert.deepEqual(await reopened.list(), []);
  assert.deepEqual(await readdir(path.join(dataDir, 'recordings')), []);
  assert.deepEqual(await reopened.remove(saved.id, saved.revision), { persistent: true });
});

test('invalid, empty and oversized media cannot replace an existing recording', async t => {
  const { store } = await setup(t);
  const saved = await store.save(fixture());
  const original = Buffer.from('synthetic bytes');
  await store.saveRecording(saved.id, original, 'audio/webm');
  for (const [buffer, type] of [[Buffer.alloc(0), 'audio/webm'], [original, 'text/html'], ['string', 'video/webm']]) {
    await assert.rejects(store.saveRecording(saved.id, buffer, type), error => error.status === 400);
  }
  const oversize = Buffer.alloc(MAX_RECORDING_BYTES + 1);
  await assert.rejects(store.saveRecording(saved.id, oversize, 'video/webm'), error => error.status === 413);
  assert.deepEqual((await store.getRecording(saved.id)).buffer, original);
  assert.equal(validRecordingMime('video/webm\r\nEvil: yes'), false);
});

test('a recording deletion error leaves session metadata available for retry', async t => {
  const { dataDir, store } = await setup(t);
  const saved = await store.save(fixture());
  await mkdir(recordingPath(dataDir, saved.id), { recursive: true });
  await assert.rejects(store.remove(saved.id, saved.revision), error => error.status === 503);
  assert.equal((await store.list())[0].id, saved.id);
  await rm(recordingPath(dataDir, saved.id), { recursive: true });
  await store.remove(saved.id, saved.revision);
  assert.deepEqual(await store.list(), []);
});

test('damaged recording containers do not get served as valid media', async t => {
  const { dataDir, store } = await setup(t);
  const saved = await store.save(fixture());
  await store.saveRecording(saved.id, Buffer.from('synthetic'), 'audio/webm');
  await writeFile(recordingPath(dataDir, saved.id), 'not a valid recording');
  await assert.rejects(store.getRecording(saved.id), error => error.status === 503);
});
