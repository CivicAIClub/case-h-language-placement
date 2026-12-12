import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rename, rm, readdir, stat } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { createRecordingStore, MAX_CHUNK_BYTES, MAX_TOTAL_BYTES } from '../recording-store.mjs';

const createdAt = '2026-10-30T17:00:00.000Z';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const validMime = value => ['video/webm', 'audio/webm', 'video/mp4'].includes(value);
async function fixture(t) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'case-h-chunks-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const live = [{ id: 'session', createdAt, complete: false }];
  let failManifest = false;
  const dependencies = {
    directory: path.join(base, 'recovery'), readSessions: async () => structuredClone(live),
    validSessionId: validId, validRecordingMime: validMime,
    async atomicWrite(filename, contents) {
      if (failManifest && filename.endsWith('manifest.json')) { failManifest = false; throw new Error('Disk full during manifest commit'); }
      const temporary = filename + '.' + randomUUID() + '.tmp';
      await writeFile(temporary, contents); await rename(temporary, filename);
    },
    async readBounded(filename, max) {
      const info = await stat(filename);
      if (info.size > max || !info.isFile()) throw new Error('Invalid file bounds');
      return { bytes: await readFile(filename), stat: info };
    },
  };
  const store = createRecordingStore(dependencies);
  return { store, live, base, reopen: () => createRecordingStore(dependencies), failManifest: () => { failManifest = true; },
    manifest: () => path.join(store.directoryForSession('session'), 'manifest.json') };
}
async function begun(t) {
  const setup = await fixture(t);
  await setup.store.beginRecovery('session', { attemptId: 'attempt', sessionCreatedAt: createdAt });
  await setup.store.createSegment('session', 'attempt', 'segment', { mimeType: 'video/webm', startOffsetMs: 0 });
  return setup;
}
const append = (store, index, text, endOffsetMs = (index + 1) * 1000) => {
  const buffer = Buffer.from(text);
  return store.appendChunk('session', 'attempt', 'segment', index, { buffer, mimeType: 'video/webm', sha256: hash(buffer), endOffsetMs });
};

test('a restarted store preserves the acknowledged prefix as partial media', async t => {
  const { store, reopen } = await begun(t);
  const acknowledgement = await append(store, 0, 'first container bytes');
  assert.deepEqual(acknowledgement, { saved: true, index: 0, size: 21, sha256: hash(Buffer.from('first container bytes')) });
  await append(store, 1, 'second bytes', 1500);
  const after = reopen();
  const attempt = await after.getRecovery('session');
  assert.equal(attempt.attemptId, 'attempt');
  assert.equal(attempt.sessionCreatedAt, createdAt);
  assert.equal(attempt.segments[0].chunkCount, 2);
  const media = await after.getSegmentMedia('session', 'attempt', 'segment');
  assert.equal(media.buffer.toString(), 'first container bytessecond bytes');
  assert.equal(media.mimeType, 'video/webm');
  assert.equal(media.partial, true);
});

test('identical retries acknowledge stored bytes; conflicting hashes, gaps and MIME do not overwrite', async t => {
  const { store } = await begun(t);
  const acknowledgement = await append(store, 0, 'original');
  assert.deepEqual(await append(store, 0, 'original'), acknowledgement);
  await assert.rejects(append(store, 0, 'replacement'), error => error.status === 409);
  await assert.rejects(append(store, 0, 'original', 2000), error => error.status === 409);
  await assert.rejects(append(store, 2, 'gap'), error => error.status === 409);
  await assert.rejects(store.appendChunk('session', 'attempt', 'segment', 1, {
    buffer: Buffer.from('bad hash'), mimeType: 'video/webm', sha256: '0'.repeat(64), endOffsetMs: 2000,
  }), error => error.status === 400);
  await assert.rejects(store.appendChunk('session', 'attempt', 'segment', 1, {
    buffer: Buffer.from('audio'), mimeType: 'audio/webm', sha256: hash(Buffer.from('audio')), endOffsetMs: 2000,
  }), error => error.status === 409);
  assert.equal((await store.getSegmentMedia('session', 'attempt', 'segment')).buffer.toString(), 'original');
});

test('chunk bytes written before a failed manifest commit are safely retried after restart', async t => {
  const { store, reopen, failManifest } = await begun(t);
  failManifest();
  await assert.rejects(append(store, 0, 'recover me'), error => error.status === 503);
  assert.equal((await reopen().getRecovery('session')).segments[0].chunkCount, 0);
  await assert.rejects(append(reopen(), 0, 'different bytes'), error => error.status === 409);
  assert.equal((await append(reopen(), 0, 'recover me')).saved, true);
  assert.equal((await reopen().getSegmentMedia('session', 'attempt', 'segment')).buffer.toString(), 'recover me');
});

test('sealing verifies contiguous media and keeps independent resumed segments separate', async t => {
  const { store } = await begun(t);
  await append(store, 0, 'container one');
  await assert.rejects(store.createSegment('session', 'attempt', 'next', { mimeType: 'video/mp4', startOffsetMs: 1000 }), error => error.status === 409);
  await assert.rejects(store.sealSegment('session', 'attempt', 'segment', { chunkCount: 2, endOffsetMs: 1000, partial: false }), error => error.status === 409);
  const sealed = await store.sealSegment('session', 'attempt', 'segment', { chunkCount: 1, endOffsetMs: 1200, partial: true });
  assert.equal(sealed.state, 'sealed');
  assert.equal(sealed.partial, true);
  assert.deepEqual(await store.sealSegment('session', 'attempt', 'segment', { chunkCount: 1, endOffsetMs: 1200, partial: true }), sealed);
  await assert.rejects(append(store, 1, 'late'), error => error.status === 409);
  assert.equal((await append(store, 0, 'container one')).saved, true);
  await assert.rejects(store.createSegment('session', 'attempt', 'next', { mimeType: 'video/mp4', startOffsetMs: 1199 }), error => error.status === 409);
  await store.createSegment('session', 'attempt', 'next', { mimeType: 'video/mp4', startOffsetMs: 1200 });
  const bytes = Buffer.from('different container');
  await store.appendChunk('session', 'attempt', 'next', 0, { buffer: bytes, mimeType: 'video/mp4', sha256: hash(bytes), endOffsetMs: 1300 });
  await store.sealSegment('session', 'attempt', 'next', { chunkCount: 1, endOffsetMs: 1300, partial: false });
  assert.equal((await store.getSegmentMedia('session', 'attempt', 'segment')).buffer.toString(), 'container one');
  const next = await store.getSegmentMedia('session', 'attempt', 'next');
  assert.equal(next.buffer.toString(), 'different container');
  assert.equal(next.partial, false);
});

test('empty interrupted segments can close only as partial and never return empty media success', async t => {
  const { store } = await begun(t);
  await assert.rejects(store.sealSegment('session', 'attempt', 'segment', { chunkCount: 0, endOffsetMs: 0, partial: false }), error => error.status === 400);
  await store.sealSegment('session', 'attempt', 'segment', { chunkCount: 0, endOffsetMs: 0, partial: true });
  await assert.rejects(store.getSegmentMedia('session', 'attempt', 'segment'), error => error.status === 404);
  assert.equal((await store.createSegment('session', 'attempt', 'resumed', { mimeType: 'video/webm', startOffsetMs: 0 })).state, 'open');
});

test('discard records a durable tombstone so delayed requests cannot recreate an attempt', async t => {
  const { store, reopen } = await begun(t);
  await append(store, 0, 'discarded');
  assert.deepEqual(await store.discardRecovery('session', 'attempt'), { discarded: true });
  assert.equal(await reopen().getRecovery('session'), null);
  await assert.rejects(reopen().beginRecovery('session', { attemptId: 'attempt', sessionCreatedAt: createdAt }), error => error.status === 410);
  await assert.rejects(append(reopen(), 1, 'stale'), error => error.status === 410);
  assert.deepEqual(await reopen().discardRecovery('session', 'attempt'), { discarded: true });
  assert.equal((await reopen().beginRecovery('session', { attemptId: 'new-attempt', sessionCreatedAt: createdAt })).attemptId, 'new-attempt');
});

test('discard before the first begin commits a tombstone against a delayed begin request', async t => {
  const { store, reopen } = await fixture(t);
  assert.deepEqual(await store.discardRecovery('session', 'never-begun'), { discarded: true });
  assert.equal(await reopen().getRecovery('session'), null);
  await assert.rejects(reopen().beginRecovery('session', { attemptId: 'never-begun', sessionCreatedAt: createdAt }), error => error.status === 410);
  assert.equal((await reopen().beginRecovery('session', { attemptId: 'fresh', sessionCreatedAt: createdAt })).attemptId, 'fresh');
});

test('discard of an unseen attempt preserves a different active attempt and its bytes', async t => {
  const { store, reopen } = await begun(t);
  await append(store, 0, 'active recording');
  assert.deepEqual(await store.discardRecovery('session', 'unseen-browser-attempt'), { discarded: true });
  assert.equal((await reopen().getRecovery('session')).attemptId, 'attempt');
  assert.equal((await reopen().getSegmentMedia('session', 'attempt', 'segment')).buffer.toString(), 'active recording');
  await assert.rejects(reopen().beginRecovery('session', { attemptId: 'unseen-browser-attempt', sessionCreatedAt: createdAt }), error => error.status === 410);
  assert.equal((await append(reopen(), 1, ' continued')).saved, true);
});

test('failed discard commit preserves the active attempt and bytes for retry', async t => {
  const { store, reopen, failManifest } = await begun(t);
  await append(store, 0, 'keep until commit');
  failManifest();
  await assert.rejects(store.discardRecovery('session', 'attempt'), error => error.status === 503);
  assert.equal((await reopen().getRecovery('session')).attemptId, 'attempt');
  assert.equal((await reopen().getSegmentMedia('session', 'attempt', 'segment')).buffer.toString(), 'keep until commit');
});

test('published recording clips cannot be discarded independently of their session', async t => {
  const { store, live, reopen } = await begun(t);
  await append(store, 0, 'published clip');
  live[0].recordingAttemptId = 'attempt';
  live[0].recordingSegments = [{ id: 'segment', chunkCount: 1 }];
  await assert.rejects(store.discardRecovery('session', 'attempt'), error => error.status === 409 && /session|published/i.test(error.message));
  assert.equal((await reopen().getRecovery('session')).attemptId, 'attempt');
  assert.equal((await reopen().getSegmentMedia('session', 'attempt', 'segment')).buffer.toString(), 'published clip');
});

test('deleted or recreated sessions reject stale writes without recreating server sessions', async t => {
  const { store, live, reopen } = await begun(t);
  await append(store, 0, 'saved');
  live[0].createdAt = '2026-10-31T17:00:00.000Z';
  await assert.rejects(append(store, 1, 'stale'), error => error.status === 409);
  await assert.rejects(store.beginRecovery('session', { attemptId: 'new', sessionCreatedAt: live[0].createdAt }), error => error.status === 409);
  assert.equal((await store.getSegmentMedia('session', 'attempt', 'segment')).buffer.toString(), 'saved');
  live.length = 0;
  await assert.rejects(append(reopen(), 1, 'deleted'), error => error.status === 404);
  await assert.rejects(reopen().beginRecovery('session', { attemptId: 'new', sessionCreatedAt: createdAt }), error => error.status === 404);
  assert.equal(live.length, 0);
});

test('delayed chunks may finish an existing attempt after parent metadata is complete', async t => {
  const { store, live } = await begun(t);
  live[0].complete = true;
  await append(store, 0, 'already captured');
  const sealed = await store.sealSegment('session', 'attempt', 'segment', { chunkCount: 1, endOffsetMs: 1000, partial: false });
  assert.equal(sealed.state, 'sealed');
});

test('invalid IDs, offsets, empty bytes and oversized chunks are rejected before persistence', async t => {
  const { store } = await begun(t);
  assert.throws(() => store.directoryForSession('../escape'), error => error.status === 400);
  for (const startOffsetMs of [-1, NaN, 300001, 1.5]) await assert.rejects(store.createSegment('session', 'attempt', 'bad', { mimeType: 'video/webm', startOffsetMs }), error => error.status === 400);
  await assert.rejects(append(store, 0, '', 0), error => error.status === 400);
  await assert.rejects(append(store, -1, 'bad'), error => error.status === 400);
  const large = Buffer.alloc(MAX_CHUNK_BYTES + 1);
  await assert.rejects(store.appendChunk('session', 'attempt', 'segment', 0, { buffer: large, mimeType: 'video/webm', sha256: hash(large), endOffsetMs: 1000 }), error => error.status === 413);
  assert.equal((await store.getRecovery('session')).segments[0].chunkCount, 0);
});

test('stored clips preserve wall time through the full local transcription allowance', async t => {
  const { store, reopen } = await begun(t);
  await append(store, 0, 'before interruption', 245000);
  await store.sealSegment('session', 'attempt', 'segment', {chunkCount:1, endOffsetMs:245000, partial:true});
  await store.createSegment('session', 'attempt', 'resumed', {mimeType:'video/webm', startOffsetMs:245000});
  const buffer = Buffer.from('after interruption');
  const part = {buffer, mimeType:'video/webm', sha256:hash(buffer), endOffsetMs:300000};
  await assert.rejects(store.appendChunk('session', 'attempt', 'resumed', 0, {...part, endOffsetMs:300001}), error => error.status === 400);
  await store.appendChunk('session', 'attempt', 'resumed', 0, part);
  await store.sealSegment('session', 'attempt', 'resumed', {chunkCount:1, endOffsetMs:300000, partial:false});
  const archived = await reopen().getRecovery('session');
  assert.deepEqual(archived.segments.map(clip => [clip.startOffsetMs, clip.endOffsetMs]), [[0,245000],[245000,300000]]);
});

test('chunk offsets are monotonic but equal offsets permit split recorder blobs', async t => {
  const { store } = await begun(t);
  await append(store, 0, 'first', 1000);
  await append(store, 1, 'second', 1000);
  await assert.rejects(append(store, 2, 'backward', 999), error => error.status === 409);
  assert.equal((await store.getRecovery('session')).segments[0].chunkCount, 2);
});

test('attempt and segment creation retries are exact, with case-safe directory names', async t => {
  const { store, live } = await begun(t);
  assert.equal((await store.beginRecovery('session', { attemptId: 'attempt', sessionCreatedAt: createdAt })).segments.length, 1);
  await assert.rejects(store.beginRecovery('session', { attemptId: 'other', sessionCreatedAt: createdAt }), error => error.status === 409);
  assert.equal((await store.createSegment('session', 'attempt', 'segment', { mimeType: 'video/webm', startOffsetMs: 0 })).id, 'segment');
  await assert.rejects(store.createSegment('session', 'attempt', 'segment', { mimeType: 'audio/webm', startOffsetMs: 0 }), error => error.status === 409);
  live.push({ id: 'Session', createdAt });
  await store.beginRecovery('Session', { attemptId: 'attempt', sessionCreatedAt: createdAt });
  assert.notEqual(store.directoryForSession('session').toLowerCase(), store.directoryForSession('Session').toLowerCase());
});

test('manifest corruption and missing or altered acknowledged bytes fail without overwrite', async t => {
  const { store, manifest } = await begun(t);
  await append(store, 0, 'original');
  await store.sealSegment('session', 'attempt', 'segment', { chunkCount:1, endOffsetMs:1000, partial:false });
  const findChunk = async directory => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isFile() && filename.endsWith('.chunk')) return filename;
      if (entry.isDirectory()) { const nested = await findChunk(filename); if (nested) return nested; }
    }
  };
  const chunkFile = await findChunk(store.directoryForSession('session'));
  await writeFile(chunkFile, 'altered!');
  await assert.rejects(store.getRecovery('session', {verifySealed:true}), error => error.code === 'SAVED_CHUNK_DAMAGED');
  await assert.rejects(store.getSegmentMedia('session', 'attempt', 'segment'), error => error.status === 503);
  await assert.rejects(store.sealSegment('session', 'attempt', 'segment', { chunkCount: 1, endOffsetMs: 1000, partial: false }), error => error.status === 503);
  await assert.rejects(append(store, 0, 'original'), error => error.status === 503);
  await writeFile(manifest(), '{broken');
  await assert.rejects(store.getRecovery('session'), error => error.status === 503);
  await assert.rejects(store.beginRecovery('session', { attemptId: 'new', sessionCreatedAt: createdAt }), error => error.status === 503);
  assert.equal(await readFile(manifest(), 'utf8'), '{broken');
});

test('limits reject additional segments, total bytes and retired attempts without dropping state', async t => {
  const { store, manifest } = await begun(t);
  for (let index = 0; index < 12; index++) {
    const id = index ? `segment-${index}` : 'segment';
    if (index) await store.createSegment('session', 'attempt', id, { mimeType: 'video/webm', startOffsetMs: 0 });
    await store.sealSegment('session', 'attempt', id, { chunkCount: 0, endOffsetMs: 0, partial: true });
  }
  await assert.rejects(store.createSegment('session', 'attempt', 'thirteenth', { mimeType: 'video/webm', startOffsetMs: 0 }), error => error.status === 413);
  await store.discardRecovery('session', 'attempt');
  const saved = JSON.parse(await readFile(manifest(), 'utf8'));
  saved.retiredAttemptIds = Array.from({ length: 100 }, (_, i) => `retired-${i}`);
  await writeFile(manifest(), JSON.stringify(saved));
  await assert.rejects(store.beginRecovery('session', { attemptId: 'another', sessionCreatedAt: createdAt }), error => error.status === 413);
  assert.equal(JSON.parse(await readFile(manifest(), 'utf8')).retiredAttemptIds.length, 100);

  saved.retiredAttemptIds = [];
  await writeFile(manifest(), JSON.stringify(saved));
  await store.beginRecovery('session', { attemptId: 'attempt', sessionCreatedAt: createdAt });
  await store.createSegment('session', 'attempt', 'segment', { mimeType: 'video/webm', startOffsetMs: 0 });
  const full = JSON.parse(await readFile(manifest(), 'utf8'));
  const segment = full.attempt.segments[0];
  segment.chunks = Array.from({ length: 13 }, (_, index) => ({ index, size: index === 12 ? MAX_TOTAL_BYTES - 12 * MAX_CHUNK_BYTES : MAX_CHUNK_BYTES, sha256: 'a'.repeat(64), endOffsetMs: 1000 }));
  segment.chunkCount = 13; segment.endOffsetMs = 1000;
  await writeFile(manifest(), JSON.stringify(full));
  await assert.rejects(append(store, 13, 'over capacity', 1000), error => error.status === 413);
  segment.chunks = Array.from({ length: 500 }, (_, index) => ({ index, size: 1, sha256: 'a'.repeat(64), endOffsetMs: 1000 }));
  segment.chunkCount = 500;
  await writeFile(manifest(), JSON.stringify(full));
  await assert.rejects(append(store, 500, 'too many', 1000), error => error.status === 413);
});

test('the local recording service caps actual media offsets using the saved interview mode', async t => {
  for (const [conditions, limit] of [[{},300000],[{interviewFlow:'guided-v1'},450000]]) {
    const {store,live,reopen} = await fixture(t);
    live[0].conditions=conditions;
    await store.beginRecovery('session',{attemptId:'attempt',sessionCreatedAt:createdAt});
    const open = startOffsetMs => store.createSegment('session','attempt','segment',{mimeType:'video/webm',startOffsetMs});
    const seal = endOffsetMs => store.sealSegment('session','attempt','segment',{chunkCount:1,endOffsetMs,partial:false});
    await assert.rejects(open(limit+1), error=>error.status===400);
    await open(limit-1000);
    await assert.rejects(append(store,0,'late',limit+1),error=>error.status===400);
    await append(store,0,'kept',limit);
    await assert.rejects(seal(limit+1), error=>error.status===400);
    await seal(limit);
    const saved=await reopen().getRecovery('session',{verifySealed:true});
    assert.equal(saved.segments[0].endOffsetMs,limit);
  }
});
