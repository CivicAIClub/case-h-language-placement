import test from 'node:test';
import assert from 'node:assert/strict';
import { createServerRepository } from '../src/server-repository.js';

const session = (extra = {}) => ({
  id: 'h-test', createdAt: '2026-10-30T15:00:00.000Z', mode: 'practice',
  learner: { name: 'Invented learner', background: 'Invented example' },
  complete: false, turns: [], currentPrompt: { id: 'opening', es: '¿Cómo estás?' },
  review: { marks: {}, scores: {}, placement: '', notes: '' }, ...extra,
});
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

test('saves return the canonical revision and reads use the shared service', async () => {
  let saved;
  const repo = createServerRepository({ baseUrl: 'http://127.0.0.1:4371', fetch: async (url, options) => {
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.redirect, 'error');
    if (options.method === 'PUT') {
      assert.equal(url, 'http://127.0.0.1:4371/api/sessions/h-test');
      saved = { ...JSON.parse(options.body), revision: 1 };
      return json({ session: saved });
    }
    assert.equal(url, 'http://127.0.0.1:4371/api/sessions');
    return json({ sessions: [saved] });
  } });
  const input = session();
  assert.deepEqual(await repo.save(input), { persistent: true, session: { ...input, revision: 1 } });
  assert.equal(input.revision, undefined);
  assert.deepEqual(await repo.list(), [saved]);
  assert.equal(repo.persistent, true);
  assert.equal(repo.lastError, '');
});

test('conflicting metadata edits fail clearly and never claim persistence', async () => {
  const repo = createServerRepository({ fetch: async () => json({ error: 'Revision conflict.' }, 409) });
  await assert.rejects(repo.save(session({ revision: 1 })), error => error.status === 409 && /refresh/i.test(error.message));
  assert.equal(repo.persistent, false);
  assert.match(repo.lastError, /another|changed/i);
});

test('metadata service failure throws without retaining a misleading local copy', async () => {
  let online = false;
  const repo = createServerRepository({ fetch: async () => { if (!online) throw new TypeError('Failed to fetch'); return json({ sessions: [] }); } });
  await assert.rejects(repo.save(session()), /local service|local server/i);
  assert.equal(repo.persistent, false);
  online = true;
  assert.deepEqual(await repo.list(), []);
  assert.equal(repo.persistent, true);
  assert.equal(repo.lastError, '');
});

test('malformed and invalid session replies fail instead of entering the queue', async () => {
  for (const response of [new Response('<html>wrong service</html>'), json({ sessions: [{}] }), json({ sessions: [session({ revision: -1 })] })]) {
    const repo = createServerRepository({ fetch: async () => response });
    await assert.rejects(repo.list(), /invalid|unexpected/i);
    assert.equal(repo.persistent, false);
  }
  const repo = createServerRepository({ fetch: async () => json({ session: session({ id: 'other', revision: 1 }) }) });
  await assert.rejects(repo.save(session()), /invalid|unexpected/i);
});

test('a save cannot claim persistence from a stale canonical revision', async () => {
  const repo = createServerRepository({ fetch: async () => json({ session: session({ revision: 3 }) }) });
  await assert.rejects(repo.save(session({ revision: 3 })), /revision|invalid/i);
  assert.equal(repo.persistent, false);
});

test('an explicit service address is restricted to this computer', () => {
  for (const baseUrl of ['https://example.com', 'http://127.0.0.1.example.com', 'http://localhost/private', 'http://name:secret@localhost']) {
    assert.throws(() => createServerRepository({ baseUrl }), /local|loopback/i);
  }
});

test('invalid outgoing sessions and identifiers fail before the service is called', async () => {
  const repo = createServerRepository({ fetch: async () => { assert.fail('Invalid data must not be sent'); } });
  await assert.rejects(repo.save(session({ id: '../private' })), /invalid/i);
  await assert.rejects(repo.save(session({ learner: { name: 3 } })), /invalid/i);
  await assert.rejects(repo.remove('h-test', -1), /revision/i);
  await assert.rejects(repo.getRecording('../private'), /identifier/i);
});

test('deletion sends the observed revision and only clears temporary recording on success', async () => {
  let deleted = false;
  const blob = new Blob(['recording'], { type: 'video/webm' });
  const repo = createServerRepository({ fetch: async (url, options) => {
    if (options.method === 'PUT') return json({ error: 'Disk full.' }, 503);
    if (options.method === 'DELETE') {
      assert.equal(url, '/api/sessions/h-test?revision=3');
      if (!deleted) return json({ error: 'Revision conflict.' }, 409);
      return json({ deleted: true });
    }
    return json({ error: 'Recording not found.' }, 404);
  } });
  await repo.saveRecording('h-test', blob);
  await assert.rejects(repo.remove('h-test', 3), /refresh/i);
  assert.equal(await repo.getRecording('h-test'), blob);
  deleted = true;
  assert.deepEqual(await repo.remove('h-test', 3), { persistent: true });
  assert.equal(await repo.getRecording('h-test'), null);
});

test('recording saves and retrieval preserve the media bytes and MIME type', async () => {
  const original = new Blob(['recording'], { type: 'video/webm;codecs=vp8,opus' });
  let stored;
  const repo = createServerRepository({ fetch: async (url, options) => {
    assert.equal(url, '/api/recordings/h-test');
    if (options.method === 'PUT') {
      assert.equal(options.headers['Content-Type'], original.type);
      stored = options.body;
      return json({ saved: true });
    }
    return new Response(stored, { headers: { 'Content-Type': stored.type } });
  } });
  assert.deepEqual(await repo.saveRecording('h-test', original), { persistent: true });
  assert.equal(repo.recordingPersistent, true);
  const retrieved = await repo.getRecording('h-test');
  assert.equal(retrieved.type, original.type);
  assert.equal(await retrieved.text(), 'recording');
});

test('failed recording saves remain downloadable and metadata success preserves their warning', async () => {
  const blob = new Blob(['recording'], { type: 'audio/webm' });
  const repo = createServerRepository({ fetch: async (url) => url.includes('/recordings/')
    ? json({ error: 'Not enough disk space.' }, 503) : json({ session: session({ revision: 1 }) }) });
  assert.deepEqual(await repo.saveRecording('h-test', blob), { persistent: false });
  assert.equal(await repo.getRecording('h-test'), blob);
  assert.equal(repo.recordingPersistent, false);
  await repo.save(session());
  assert.match(repo.lastError, /download/i);
  assert.match(repo.lastError, /disk space/i);
});

test('oversized valid recordings remain downloadable without an upload attempt', async () => {
  class OversizedBlob extends Blob { get size() { return 100 * 1024 * 1024 + 1; } }
  const blob = new OversizedBlob(['recording'], { type: 'video/webm' });
  const repo = createServerRepository({ fetch: async () => assert.fail('Oversized recording must stay local') });
  assert.deepEqual(await repo.saveRecording('h-test', blob), { persistent: false });
  assert.equal(await repo.getRecording('h-test'), blob);
  assert.match(repo.lastError, /100 MB/);
  assert.match(repo.lastError, /download/i);
});

test('empty and non-media blobs cannot become a recording or download fallback', async () => {
  const repo = createServerRepository({ fetch: async () => json({ error: 'Not found.' }, 404) });
  for (const blob of [new Blob([], { type: 'video/webm' }), new Blob(['wrong'], { type: 'text/html' })]) {
    await assert.rejects(repo.saveRecording('h-test', blob), /invalid|empty/i);
  }
  assert.equal(await repo.getRecording('h-test'), null);
});

test('recording reads distinguish a missing recording from storage or content errors', async () => {
  let response = json({ error: 'Not found.' }, 404);
  const repo = createServerRepository({ fetch: async () => response });
  assert.equal(await repo.getRecording('h-test'), null);
  response = json({ error: 'Recording could not be read.' }, 503);
  await assert.rejects(repo.getRecording('h-test'), /could not be read/i);
  response = new Response('not media', { headers: { 'Content-Type': 'text/html' } });
  await assert.rejects(repo.getRecording('h-test'), /invalid|unexpected/i);
});

test('requests have bounded waits and report a usable local service error', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const repo = createServerRepository({ fetch: async (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  }) });
  const pending = repo.list();
  const check = assert.rejects(pending, /too long|timed out/i);
  t.mock.timers.tick(15001);
  await check;
  assert.equal(repo.persistent, false);
});
