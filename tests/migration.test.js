import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateBrowserSessions } from '../src/migration.js';
import { normalizeSession } from '../src/domain.js';

const copy = value => structuredClone(value);
const fixture = (id = 'old-one', hasRecording = true) => ({
  id, createdAt: '2026-10-26T17:00:00.000Z', mode: 'practice', scenarioId: null,
  learner: { name: 'Invented learner', background: 'Local demonstration' },
  turns: [{ id: `${id}-turn`, question: '¿Qué haces?', answer: 'Estudio español.', transcript: 'Manual note' }],
  currentPrompt: null, complete: true, reason: 'finished', hasRecording,
  review: { marks: { [`${id}-turn`]: 'developing' }, scores: {}, placement: 'Spanish 5 Honors', notes: 'Keep the teacher note.' },
});

function browser(sessions = [fixture()], blob = new Blob(['invented video'], { type: 'video/webm' })) {
  return {
    sessions, readCount: 0, failRead: false,
    async list() { return copy(sessions); },
    async getRecording() { this.readCount++; if (this.failRead) throw new Error('Browser recording read failed'); return blob; },
  };
}
function server() {
  return {
    sessions: new Map(), recordings: new Map(), saveCalls: [], recordingWrites: 0,
    failUpload: false, conflictMediaSave: false, failMetadata: false,
    async list() { return [...this.sessions.values()].map(copy); },
    async save(session) {
      this.saveCalls.push(copy(session));
      if (this.failMetadata) throw new Error('Metadata could not save');
      const current = this.sessions.get(session.id);
      if (this.conflictMediaSave && session.hasRecording) {
        this.conflictMediaSave = false;
        current.review.notes = 'A newer teacher note from another window.';
        current.revision++;
        const error = new Error('Conflict'); error.status = 409; throw error;
      }
      if ((current?.revision ?? 0) !== (session.revision ?? 0)) { const error = new Error('Conflict'); error.status = 409; throw error; }
      const saved = { ...copy(session), revision: (current?.revision ?? 0) + 1 };
      this.sessions.set(saved.id, saved);
      return { persistent: true, session: copy(saved) };
    },
    async getRecording(id) { return this.recordings.get(id) ?? null; },
    async saveRecording(id, blob) {
      this.recordingWrites++;
      if (this.failUpload) return { persistent: false };
      this.recordings.set(id, blob);
      return { persistent: true };
    },
  };
}
const migrate = (old, shared, scope = '/') => migrateBrowserSessions({ browserRepository: old, serverRepository: shared, normalizeSession, scope });

test('copies metadata and recording with canonical course and remapped marks without changing browser originals', async () => {
  const old = browser(), shared = server(), before = copy(old.sessions);
  assert.deepEqual(await migrate(old, shared), { copied: 1, skipped: 0, mediaCopied: 1, mediaPending: 0 });
  const saved = [...shared.sessions.values()][0];
  assert.match(saved.id, /^browser-[a-f0-9]{32}$/);
  assert.equal(saved.review.placement, 'Advanced Spanish Language and Culture');
  assert.equal(saved.review.notes, before[0].review.notes);
  assert.equal(saved.turns[0].answer, before[0].turns[0].answer);
  assert.equal(saved.turns[0].transcript, 'Manual note');
  assert.equal(Object.keys(saved.review.marks).length, 1);
  assert.equal(saved.review.marks[saved.turns[0].id], 'developing');
  assert.equal(saved.hasRecording, true);
  assert.equal(saved.recordingPersistent, true);
  assert.equal(saved.migration.sourceId, 'old-one');
  assert.equal(saved.migration.recordingExpected, true);
  assert.equal(saved.migration.recordingCopied, true);
  assert.deepEqual(old.sessions, before);
});

test('upload failure is retryable without duplicate metadata or overwriting later teacher edits', async () => {
  const old = browser(), shared = server(); shared.failUpload = true;
  assert.deepEqual(await migrate(old, shared), { copied: 1, skipped: 0, mediaCopied: 0, mediaPending: 1 });
  const saved = [...shared.sessions.values()][0];
  assert.equal(saved.hasRecording, false);
  saved.review.notes = 'A later teacher edit that must survive retry.';
  saved.revision++;
  shared.failUpload = false;
  assert.deepEqual(await migrate(old, shared), { copied: 0, skipped: 1, mediaCopied: 1, mediaPending: 0 });
  assert.equal(shared.sessions.size, 1);
  assert.equal(shared.sessions.get(saved.id).review.notes, 'A later teacher edit that must survive retry.');
  assert.equal(shared.sessions.get(saved.id).hasRecording, true);
});

test('a browser read failure can retry the already created session', async () => {
  const old = browser(), shared = server(); old.failRead = true;
  assert.equal((await migrate(old, shared)).mediaPending, 1);
  old.failRead = false;
  assert.deepEqual(await migrate(old, shared), { copied: 0, skipped: 1, mediaCopied: 1, mediaPending: 0 });
  assert.equal(shared.sessions.size, 1);
});

test('an actually missing original recording remains pending without claiming durable media', async () => {
  const old = browser([fixture()], null), shared = server();
  assert.equal((await migrate(old, shared)).mediaPending, 1);
  assert.equal((await migrate(old, shared)).mediaPending, 1);
  assert.equal(shared.sessions.size, 1);
  const saved = [...shared.sessions.values()][0];
  assert.equal(saved.hasRecording, false);
  assert.equal(saved.migration.recordingCopied, false);
  assert.equal(shared.recordings.size, 0);
});

test('a conflict after media upload retries using the stored video and preserves the newer teacher note', async () => {
  const old = browser(), shared = server(); shared.conflictMediaSave = true;
  assert.equal((await migrate(old, shared)).mediaPending, 1);
  assert.equal(shared.recordings.size, 1);
  old.failRead = true;
  assert.deepEqual(await migrate(old, shared), { copied: 0, skipped: 1, mediaCopied: 1, mediaPending: 0 });
  assert.equal([...shared.sessions.values()][0].review.notes, 'A newer teacher note from another window.');
  assert.equal(old.readCount, 1);
});

test('repeat migration skips complete copies and does not rewrite teacher edits or media', async () => {
  const old = browser(), shared = server(); await migrate(old, shared);
  const saved = [...shared.sessions.values()][0]; saved.review.notes = 'Changed after copying'; saved.revision++;
  const saves = shared.saveCalls.length, writes = shared.recordingWrites;
  assert.deepEqual(await migrate(old, shared), { copied: 0, skipped: 1, mediaCopied: 0, mediaPending: 0 });
  assert.equal(shared.saveCalls.length, saves);
  assert.equal(shared.recordingWrites, writes);
  assert.equal(shared.sessions.get(saved.id).review.notes, 'Changed after copying');
});

test('copies sessions without recordings once and keeps distinct path scopes independent', async () => {
  const old = browser([fixture('same-id', false)]), shared = server();
  assert.deepEqual(await migrate(old, shared, '/one/'), { copied: 1, skipped: 0, mediaCopied: 0, mediaPending: 0 });
  assert.deepEqual(await migrate(old, shared, '/two/'), { copied: 1, skipped: 0, mediaCopied: 0, mediaPending: 0 });
  assert.equal(shared.sessions.size, 2);
  assert.equal(old.readCount, 0);
});

test('metadata creation failure rejects before reading or uploading video', async () => {
  const old = browser(), shared = server(); shared.failMetadata = true;
  await assert.rejects(migrate(old, shared), /Metadata/);
  assert.equal(old.readCount, 0);
  assert.equal(shared.recordingWrites, 0);
  assert.equal(shared.sessions.size, 0);
});

test('index.html and its directory share one migration target just like browser storage', async () => {
  for (const [indexScope, directoryScope] of [['/index.html', '/'], ['/case-h/index.html', '/case-h/']]) {
    const old = browser([fixture('index-path', false)]), shared = server();
    assert.deepEqual(await migrate(old, shared, indexScope), { copied: 1, skipped: 0, mediaCopied: 0, mediaPending: 0 });
    assert.deepEqual(await migrate(old, shared, directoryScope), { copied: 0, skipped: 1, mediaCopied: 0, mediaPending: 0 });
    assert.equal(shared.sessions.size, 1);
    assert.equal([...shared.sessions.values()][0].migration.sourceScope, directoryScope);
  }
});
