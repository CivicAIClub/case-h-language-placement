import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createAppServer } from '../server.mjs';
import { newSession } from '../src/domain.js';
import { createRecoveryRepository } from '../src/recovery-repository.js';

test('client and real loopback service agree on chunks, manifests, media and discard', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'case-h-recovery-client-'));
  const server = createAppServer({ dataDir });
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dataDir, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const session = newSession({ mode: 'practice', name: 'Invented recovery test' });
  const saved = await (await fetch(`${baseUrl}/api/sessions/${session.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(session) })).json();
  assert.ok(saved.session?.revision);
  const repository = createRecoveryRepository({ baseUrl });
  const attempt = await repository.begin(session.id, { attemptId: 'attempt-one', sessionCreatedAt: session.createdAt });
  assert.equal(attempt.sessionId, session.id);
  await repository.openSegment(session.id, attempt.attemptId, { id: 'clip-one', mimeType: 'video/webm', startOffsetMs: 1000 });
  const blob = new Blob(['invented test bytes'], { type: 'video/webm' });
  const sha256 = createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex');
  const chunk = { blob, index: 0, mimeType: blob.type, sha256, endOffsetMs: 2000 };
  await repository.putChunk(session.id, attempt.attemptId, 'clip-one', chunk);
  await repository.putChunk(session.id, attempt.attemptId, 'clip-one', chunk);
  await repository.seal(session.id, attempt.attemptId, 'clip-one', { chunkCount: 1, endOffsetMs: 2000, partial: true });
  assert.equal((await repository.manifest(session.id)).segments[0].partial, true);
  assert.equal(await (await repository.getSegment(session.id, attempt.attemptId, 'clip-one')).text(), 'invented test bytes');
  // An interrupted camera recording can resume with only a microphone.
  let offset = 2000;
  for (const type of ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/ogg;codecs=opus']) {
    const clip = 'audio-' + offset;
    await repository.openSegment(session.id, attempt.attemptId, {id:clip, mimeType:type, startOffsetMs:offset});
    const audio = new Blob(['invented test bytes'], {type});
    offset += 1000;
    await repository.putChunk(session.id, attempt.attemptId, clip, {...chunk, blob:audio, mimeType:type, endOffsetMs:offset});
    const seal = {chunkCount:1, endOffsetMs:offset, partial:false};
    await repository.seal(session.id, attempt.attemptId, clip, seal);
    await repository.seal(session.id, attempt.attemptId, clip, seal);
    const archived = await repository.getSegment(session.id, attempt.attemptId, clip);
    assert.equal(archived.type,type);
    assert.equal(await archived.text(),'invented test bytes');
  }
  assert.equal((await repository.getSession(session.id)).revision, saved.session.revision);
  assert.deepEqual(await repository.discard(session.id, attempt.attemptId), { discarded: true });
  assert.equal(await repository.manifest(session.id), null);
  await assert.rejects(repository.begin(session.id, { attemptId: 'attempt-one', sessionCreatedAt: session.createdAt }), error => error.status === 410);
});

test('the client refuses remote service addresses and malformed identifiers', async () => {
  for (const baseUrl of ['https://remote.example/', 'http://example.com/', 'http://localhost:4371/path', 'http://user:secret@localhost:4371/']) {
    assert.throws(() => createRecoveryRepository({ baseUrl }), /loopback/);
  }
  const repository = createRecoveryRepository({ fetch: () => { throw new Error('Must not reach network'); } });
  await assert.rejects(repository.begin('../escape', { attemptId: 'attempt' }), /identifier/);
});
