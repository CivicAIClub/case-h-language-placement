import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecordingRecovery } from '../src/recording-recovery.js';
import { createRecoveryRepository } from '../src/recovery-repository.js';
import { recoveryResumeIssue } from '../src/recording-state.js';

const copy = value => structuredClone(value);
function fixture() {
  const session = { id: 'session-1', createdAt: '2026-10-30T12:00:00.000Z', revision: 2, complete: false, turns: [], currentPrompt: { id: 'opening', es: '¿Qué haces?' } };
  return { session, checkpoint: { session, draft: '  Mi respuesta sin enviar.\nSí. 🪴 ', sampleId: null, elapsedMs: 1500, questionStartedMs: 500, conditions: { questionTextVisible: false, localAudioPlayed: true } } };
}
function memoryJournal() {
  const records = new Map(), chunks = new Map();
  return {
    failAppend: false,
    async create(record) { if (records.has(record.id)) throw new Error('Existing journal'); records.set(record.id, copy(record)); return copy(record); },
    async get(id) { return records.has(id) ? copy(records.get(id)) : null; },
    async list() { return [...records.values()].map(copy); },
    async claim(id) { return this.get(id); }, async heartbeat(id) { return this.get(id); }, async release() {},
    async update(id, mutate) { const next = mutate(copy(records.get(id))); records.set(id, copy(next)); return copy(next); },
    async appendChunk(id, segmentId, chunk) {
      if (this.failAppend) throw new Error('Quota exceeded');
      const record = copy(records.get(id)), segment = record.segments.find(s => s.id === segmentId);
      assert.equal(chunk.index, segment.chunkCount);
      const key = `${id}:${segmentId}`; const list = chunks.get(key) || []; list.push(copy(chunk)); chunks.set(key, list);
      segment.chunkCount++; segment.mimeType = chunk.mimeType; segment.endOffsetMs = chunk.endOffsetMs;
      record.totalBytes += chunk.blob.size; record.lastDurableMs = Math.max(record.lastDurableMs, chunk.endOffsetMs);
      record.checkpoint.elapsedMs = Math.max(record.checkpoint.elapsedMs, chunk.endOffsetMs);
      records.set(id, record); return copy(record);
    },
    async getChunks(id, segmentId) { return copy(chunks.get(`${id}:${segmentId}`) || []); },
    async remove(id) { records.delete(id); for (const key of chunks.keys()) if (key.startsWith(`${id}:`)) chunks.delete(key); }
  };
}
function memoryService() {
  const attempts = new Map();
  const service = {
    offline: false, uploads: [], seals: [],
    check() { if (this.offline) throw new Error('Service unavailable'); },
    async begin(id, detail) { this.check(); const previous = attempts.get(id); if (previous && previous.attemptId !== detail.attemptId) throw new Error('Different attempt'); const attempt = previous || { ...detail, sessionId: id, segments: [] }; attempts.set(id, attempt); return copy(attempt); },
    async manifest(id) { this.check(); return copy(attempts.get(id) || null); },
    async openSegment(id, aid, segment) { this.check(); const a = attempts.get(id); let found = a.segments.find(s => s.id === segment.id); if (!found) { found = { ...segment, state: 'open', chunks: [] }; a.segments.push(found); } return copy(found); },
    async putChunk(id, aid, sid, chunk) { this.check(); this.uploads.push({ id, aid, sid, ...chunk }); const segment = attempts.get(id).segments.find(s => s.id === sid); segment.chunks[chunk.index] = { index: chunk.index, size: chunk.blob.size, sha256: chunk.sha256, endOffsetMs: chunk.endOffsetMs }; return { saved: true, index: chunk.index, size: chunk.blob.size, sha256: chunk.sha256 }; },
    async seal(id, aid, sid, details) { this.check(); this.seals.push({ sid, ...details }); const segment = attempts.get(id).segments.find(s => s.id === sid); Object.assign(segment, details, { state: 'sealed' }); return copy(segment); },
    async getSession() { this.check(); return copy(this.session || null); }
  };
  return service;
}
function harness() { const journal = memoryJournal(), service = memoryService(), errors = []; let counter = 0; const recovery = createRecordingRecovery({ journal, service, heartbeatMs: 0, idFactory: prefix => `${prefix}-${++counter}`, onError: error => errors.push(error) }); return { recovery, journal, service, errors }; }
const chunk = (text = 'chunk', elapsedMs = 1000, index = 0) => ({ blob: new Blob([text], { type: 'video/webm' }), mimeType: 'video/webm', elapsedMs, index });

test('a transcription wait survives recovery without shifting media offsets or extending active time twice', async () => {
  const { recovery } = harness(), { session, checkpoint } = fixture();
  session.conditions = {maxDurationMs:240000};
  await recovery.begin(session, {...checkpoint, elapsedMs:0, questionStartedMs:0});
  await recovery.checkpoint({...checkpoint, elapsedMs:241000, questionStartedMs:240500, speechWaitMs:10000});
  await recovery.onChunk(chunk('first', 245000));
  await recovery.finish({partial:true});
  await recovery.release();
  const draft = await recovery.get(session.id);
  assert.equal(recoveryResumeIssue(draft, session), '');
  const resumed = await recovery.resume(draft, session);
  assert.equal(resumed.checkpoint.speechWaitMs, 10000);
  assert.equal(resumed.checkpoint.questionStartedMs, 240500);
  assert.equal(resumed.segments.at(-1).startOffsetMs, 245000);
  await recovery.onChunk(chunk('last', 5000));
  const finished = await recovery.finish({partial:true});
  assert.equal(finished.segments.at(-1).endOffsetMs, 250000);
  await recovery.release();
  assert.match(recoveryResumeIssue(await recovery.get(session.id), session), /time limit/);
  await assert.rejects(recovery.resume(session.id, session), /time limit/);
});

test('recovery rejects negative, excessive, fractional and future transcription waits', async () => {
  const { recovery } = harness(), { session, checkpoint } = fixture();
  for (const speechWaitMs of [-1, 0.5, 1501, '1000', null, 60001]) {
    const invalid = {...checkpoint, elapsedMs:speechWaitMs === 60001 ? 120000 : checkpoint.elapsedMs, speechWaitMs};
    await assert.rejects(recovery.begin(session, invalid), error => error.code === 'RECOVERY_INVALID');
  }
  assert.equal(await recovery.get(session.id), null);
});

test('begin durably preserves an exact checkpoint separately from submitted turns', async () => {
  const { recovery } = harness(), { session, checkpoint } = fixture();
  const summary = await recovery.begin(session, checkpoint);
  const stored = await recovery.get(session.id);
  assert.equal(summary.id, session.id); assert.equal(stored.checkpoint.baseRevision, 2);
  assert.equal(stored.checkpoint.draft, checkpoint.draft);
  assert.deepEqual(stored.checkpoint.session.turns, []);
  checkpoint.draft = 'Changed outside';
  assert.notEqual((await recovery.get(session.id)).checkpoint.draft, checkpoint.draft);
  await recovery.release();
});

test('chunks receive active-time offsets and finish retains the journal until metadata confirmation', async () => {
  const { recovery, service, errors } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint);
  await recovery.onChunk(chunk('first', 1000));
  await recovery.onChunk(chunk('last', 1800, 1));
  const summary = await recovery.finish();
  assert.equal(summary.persistent, true, errors.map(error => error.message).join('; ')); assert.equal(summary.lastDurableMs, 3300); assert.equal(summary.pendingChunks, 0);
  assert.equal(summary.segments[0].startOffsetMs, 1500); assert.equal(summary.segments[0].endOffsetMs, 3300);
  assert.deepEqual(service.uploads.map(item => item.index), [0, 1]);
  assert.equal(await (await recovery.getLocalSegment(session.id, summary.segments[0].id)).text(), 'firstlast');
  assert.ok(await recovery.get(session.id));
  await recovery.release();
});

test('a browser-only archive keeps interrupted bytes until a sealed clip is committed and can be retried', async () => {
  const {recovery, service} = harness(), {session, checkpoint} = fixture();
  let fail = true, stored = null, attempts = 0, archivedBlob = null;
  service.manifest = async () => stored;
  service.getSegment = async () => archivedBlob;
  service.archiveSegment = async (draft, segment, chunks) => {
    attempts++;
    if (fail) throw Error('Browser storage temporarily full');
    archivedBlob = new Blob(chunks.map(part => part.blob));
    assert.equal(await archivedBlob.text(), 'firstsecond');
    stored = {attemptId:draft.attemptId, sessionCreatedAt:draft.sessionCreatedAt, segments:[{...segment,
      chunks:chunks.map(part => ({index:part.index, size:part.blob.size, sha256:part.sha256, endOffsetMs:part.endOffsetMs}))}]};
  };
  await recovery.begin(session, checkpoint);
  await recovery.onChunk(chunk('first', 1000));
  await recovery.onChunk(chunk('second', 1500));
  assert.equal(attempts, 0);
  const pending = await recovery.finish({partial:true});
  assert.equal(pending.persistent, false);
  assert.equal(await (await recovery.getLocalSegment(session.id, pending.segments[0].id)).text(), 'firstsecond');
  fail = false;
  const saved = await recovery.retry(session.id);
  assert.equal(saved.persistent, true);
  assert.equal(saved.pendingChunks, 0);
  assert.equal(service.uploads.length, 0);
  service.session = {...session, complete:true, recordingAttemptId:saved.attemptId, recordingSegments:saved.segments};
  archivedBlob = new Blob(['othersecond']);
  await assert.rejects(recovery.confirmCommitted(session.id, service.session), /verification/);
  assert.equal(await (await recovery.getLocalSegment(session.id, saved.segments[0].id)).text(), 'firstsecond');
  await recovery.retry(session.id);
  assert.equal(await archivedBlob.text(), 'firstsecond');
  await recovery.confirmCommitted(session.id, service.session);
  assert.equal(await recovery.get(session.id), null);
  await recovery.release();
});

test('offline uploads preserve committed chunks and retry the same identifiers', async () => {
  const { recovery, service, errors } = harness(), { session, checkpoint } = fixture(); service.offline = true;
  await recovery.begin(session, checkpoint); await recovery.onChunk(chunk());
  const pending = await recovery.finish({ partial: true });
  assert.equal(pending.persistent, false); assert.equal(pending.pendingChunks, 1);
  assert.ok(errors.some(error => error.fatal === false));
  service.offline = false;
  const retried = await recovery.retry(session.id);
  assert.equal(retried.attemptId, pending.attemptId); assert.equal(retried.segments[0].id, pending.segments[0].id);
  assert.equal(retried.persistent, true); assert.equal(retried.segments[0].partial, true);
  assert.ok(await recovery.get(session.id)); await recovery.release();
});

test('a failed durable append stops acknowledgement but buffers bytes for an explicit retry', async () => {
  const { recovery, journal, errors } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint); journal.failAppend = true;
  await assert.rejects(recovery.onChunk(chunk('retry me')), /Quota/);
  assert.equal((await recovery.get(session.id)).lastDurableMs, 0);
  assert.ok(errors.some(error => error.fatal === true));
  await recovery.finish({ partial: true }); journal.failAppend = false;
  const result = await recovery.retry(session.id);
  assert.equal(result.pendingChunks, 0); assert.equal(result.persistent, true);
  assert.equal(await (await recovery.getLocalSegment(session.id, result.segments[0].id)).text(), 'retry me');
  await recovery.release();
});

test('resume rejects changed, completed, deleted or recreated parents without replacing the checkpoint', async () => {
  const { recovery } = harness(), { session, checkpoint } = fixture(); await recovery.begin(session, checkpoint); await recovery.finish({ partial: true });
  const before = await recovery.get(session.id);
  for (const parent of [null, { ...session, revision: 3 }, { ...session, complete: true }, { ...session, createdAt: '2027-01-01T00:00:00Z' }, { ...session, id: 'other' }]) {
    await assert.rejects(recovery.resume(before, parent), /resume|changed|complete|deleted|match/i);
    assert.deepEqual((await recovery.get(session.id)).checkpoint, before.checkpoint);
  }
  await recovery.release();
});

test('resume creates a separate segment after the exact saved elapsed checkpoint', async () => {
  const { recovery } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint); await recovery.onChunk(chunk('first', 500));
  await recovery.checkpoint({ ...checkpoint, elapsedMs: 2400, draft: 'Todavía sin enviar.' });
  await recovery.finish({ partial: true }); const draft = await recovery.get(session.id);
  await recovery.resume(draft, session); await recovery.onChunk(chunk('second', 600));
  const summary = await recovery.finish();
  assert.equal(summary.segments.length, 2); assert.notEqual(summary.segments[0].id, summary.segments[1].id);
  assert.equal(summary.segments[0].partial, true); assert.equal(summary.segments[1].startOffsetMs, 2400); assert.equal(summary.segments[1].endOffsetMs, 3000);
  assert.equal((await recovery.get(session.id)).checkpoint.draft, 'Todavía sin enviar.');
  assert.equal(await (await recovery.getLocalSegment(session.id, summary.segments[0].id)).text(), 'first');
  assert.equal(await (await recovery.getLocalSegment(session.id, summary.segments[1].id)).text(), 'second');
  await recovery.release();
});

test('cleanup requires confirmed final metadata containing every durable clip', async () => {
  const { recovery, service } = harness(), { session, checkpoint } = fixture(); await recovery.begin(session, checkpoint); await recovery.onChunk(chunk()); const summary = await recovery.finish();
  await assert.rejects(recovery.confirmCommitted(session.id, session), /complete|final/i);
  service.session = { ...session, complete: true };
  await assert.rejects(recovery.confirmCommitted(session.id, { ...session, complete: true }), /attempt|segment/i);
  assert.ok(await recovery.get(session.id));
  const committed = { ...session, revision: 3, complete: true, recordingAttemptId: summary.attemptId, recordingSegments: summary.segments };
  service.session = null;
  await assert.rejects(recovery.confirmCommitted(session.id, committed), /complete|final/i);
  service.session = committed;
  await recovery.confirmCommitted(session.id, committed);
  assert.equal(await recovery.get(session.id), null);
});

test('empty capture is not reported as a persistent recording', async () => {
  const { recovery } = harness(), { session, checkpoint } = fixture(); await recovery.begin(session, checkpoint);
  const summary = await recovery.finish({ partial: true }); assert.equal(summary.persistent, false); assert.equal(summary.lastDurableMs, 0);
  await recovery.release();
});

test('oversized recorder chunks split into protocol-sized parts without changing bytes', async () => {
  const { recovery, service } = harness(), { session, checkpoint } = fixture(); await recovery.begin(session, checkpoint);
  const blob = new Blob([new Uint8Array(8 * 1024 * 1024 + 1)], { type: 'video/webm' });
  await recovery.onChunk({ blob, mimeType: blob.type, elapsedMs: 1000, index: 0 }); const summary = await recovery.finish();
  assert.deepEqual(service.uploads.map(item => item.blob.size), [8 * 1024 * 1024, 1]);
  assert.equal((await recovery.getLocalSegment(session.id, summary.segments[0].id)).size, blob.size); await recovery.release();
});

test('HTTP chunk acknowledgement must match the submitted bytes and hash', async () => {
  const body = new Blob(['data'], { type: 'video/webm' }); const hash = 'a'.repeat(64); let requested;
  const repository = createRecoveryRepository({ fetch: async (url, options) => { requested = { url, options }; return new Response(JSON.stringify({ saved: true, index: 0, size: 4, sha256: 'b'.repeat(64) }), { status: 200, headers: { 'Content-Type': 'application/json' } }); } });
  await assert.rejects(repository.putChunk('session-1', 'attempt-1', 'clip-1', { blob: body, index: 0, mimeType: body.type, endOffsetMs: 1000, sha256: hash }), /acknowledg|hash/i);
  assert.equal(requested.url, '/api/recovery/session-1/attempt-1/segments/clip-1/chunks/0');
  assert.equal(requested.options.headers['X-Chunk-SHA256'], hash);
});

test('a partially committed large event keeps a conservative durable time and offers its in-memory tail for download', async () => {
  const { recovery, journal } = harness(), { session, checkpoint } = fixture();
  checkpoint.elapsedMs = 0; checkpoint.questionStartedMs = 0;
  await recovery.begin(session, checkpoint);
  const append = journal.appendChunk.bind(journal); let calls = 0;
  journal.appendChunk = (...args) => ++calls === 2 ? Promise.reject(new Error('Quota on tail')) : append(...args);
  const blob = new Blob([new Uint8Array(8 * 1024 * 1024 + 1)], { type: 'video/webm' });
  await assert.rejects(recovery.onChunk({ blob, mimeType: blob.type, elapsedMs: 9000, index: 0 }), /Quota/);
  const draft = await recovery.get(session.id), clip = draft.segments[0];
  assert.equal(draft.lastDurableMs, 0); assert.equal(draft.checkpoint.elapsedMs, 0);
  assert.equal(clip.bufferedBytes, 1);
  assert.equal((await recovery.getLocalSegment(session.id, clip.id)).size, blob.size);
  assert.equal((await recovery.list())[0].segments[0].bufferedBytes, 1);
  await recovery.finish({ partial: true }); await recovery.release();
});

test('a sealed manifest cannot authorize cleanup after archived recording bytes are lost', async () => {
  const { recovery, service } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint); await recovery.onChunk(chunk()); const summary = await recovery.finish();
  service.session = { ...session, complete:true, revision:3, recordingAttemptId:summary.attemptId, recordingSegments:summary.segments };
  service.seal = async () => { throw new Error('Missing saved recording chunk'); };
  await assert.rejects(recovery.confirmCommitted(session.id, service.session), /Missing/);
  assert.ok(await recovery.get(session.id));
  await recovery.release();
});

test('a checkpoint changed by another tab during confirmation is kept', async () => {
  const { recovery, service, journal } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint); await recovery.onChunk(chunk()); const summary = await recovery.finish();
  service.session = { ...session, complete:true, revision:3, recordingAttemptId:summary.attemptId, recordingSegments:summary.segments };
  const claim = journal.claim.bind(journal);
  journal.claim = async id => {
    await journal.update(id, record => { record.checkpoint.draft = 'New answer'; return record; });
    return claim(id);
  };
  await assert.rejects(recovery.confirmCommitted(session.id, service.session), /changed/);
  assert.equal((await recovery.get(session.id)).checkpoint.draft, 'New answer');
  await recovery.release();
});

test('cleanup preserves the browser journal if the service manifest has disappeared', async () => {
  const { recovery, service } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint); await recovery.onChunk(chunk()); const summary = await recovery.finish();
  service.session = { ...session, complete: true, revision: 3, recordingAttemptId: summary.attemptId, recordingSegments: summary.segments };
  service.manifest = async () => null;
  await assert.rejects(recovery.confirmCommitted(session.id, service.session), /reconfirmed/);
  assert.ok(await recovery.get(session.id)); await recovery.release();
});

test('resume rereads the checkpoint after acquiring its lease instead of restoring a stale supplied draft', async () => {
  const { recovery, journal } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint); await recovery.finish({ partial: true }); const old = await recovery.get(session.id);
  const claim = journal.claim.bind(journal);
  journal.claim = async id => { await journal.update(id, record => { record.checkpoint.draft = 'The latest unsubmitted answer'; record.checkpoint.elapsedMs = 2700; return record; }); return claim(id); };
  await recovery.resume(old, session);
  const current = await recovery.get(session.id);
  assert.equal(current.checkpoint.draft, 'The latest unsubmitted answer');
  assert.equal(current.segments.at(-1).startOffsetMs, 2700);
  await recovery.finish({ partial: true });
  await assert.rejects(recovery.resume(old, session, old.checkpoint), /differs|changed/);
  assert.equal((await recovery.get(session.id)).checkpoint.draft, 'The latest unsubmitted answer'); await recovery.release();
});

test('discard preparation acquires the lease before any caller can delete service media', async () => {
  const { recovery, journal } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint);
  await assert.rejects(recovery.prepareDiscard(session.id), /Stop recording/);
  await recovery.onChunk(chunk()); await recovery.finish({ partial: true });
  journal.claim = async () => { throw Object.assign(new Error('Another tab owns this recording'), { code: 'RECOVERY_LEASE_BUSY' }); };
  await assert.rejects(recovery.prepareDiscard(session.id), /Another tab/);
  assert.ok(await recovery.get(session.id)); await recovery.release();
});

test('resume advances a pre-checkpoint interruption to the durable media time without changing the exact question or draft', async () => {
  const { recovery, journal } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint); await recovery.onChunk(chunk('durable before checkpoint', 1000));
  // Represents a saved checkpoint from before the last chunk was acknowledged.
  // The later media time must not make the whole exact question/draft unusable.
  await journal.update(session.id, record => { record.checkpoint.elapsedMs = checkpoint.elapsedMs; return record; });
  await recovery.finish({ partial: true });
  const interrupted = await recovery.get(session.id);
  assert.equal(interrupted.checkpoint.elapsedMs, 1500); assert.equal(interrupted.lastDurableMs, 2500);
  const resumed = await recovery.resume(interrupted, session);
  assert.equal(resumed.checkpoint.elapsedMs, 2500);
  assert.equal(resumed.segments.at(-1).startOffsetMs, 2500);
  assert.equal(resumed.checkpoint.draft, checkpoint.draft);
  assert.equal(resumed.checkpoint.questionStartedMs, checkpoint.questionStartedMs);
  assert.deepEqual(resumed.checkpoint.session.currentPrompt, checkpoint.session.currentPrompt);
  assert.deepEqual(resumed.checkpoint.session.turns, checkpoint.session.turns);
  assert.deepEqual(resumed.checkpoint.conditions, checkpoint.conditions);
  await recovery.finish({ partial: true }); await recovery.release();
});

test('advancing recovery time still respects the saved conversation cap', async () => {
  const { recovery, journal } = harness(), { session, checkpoint } = fixture();
  session.conditions = { maxDurationMs: 3000 };
  await recovery.begin(session, checkpoint); await recovery.onChunk(chunk('at the limit', 1500));
  await journal.update(session.id, record => { record.checkpoint.elapsedMs = 1500; return record; });
  await recovery.finish({ partial: true }); const interrupted = await recovery.get(session.id);
  await assert.rejects(recovery.resume(interrupted, session), /time limit/);
  assert.equal((await recovery.get(session.id)).segments.length, 1);
});

test('capture cannot begin from a completed checkpoint or one without a current question', async () => {
  for (const invalid of [{ complete: true, currentPrompt: null }, { currentPrompt: null }]) {
    const { recovery } = harness(), { session, checkpoint } = fixture();
    checkpoint.session = { ...session, ...invalid };
    await assert.rejects(recovery.begin(session, checkpoint), /complete|current question|unfinished question/i);
    assert.equal(await recovery.get(session.id), null);
  }
});

test('failed final metadata save permits clip retry but never resumes its completed checkpoint', async () => {
  const { recovery, journal } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint); await recovery.onChunk(chunk('kept recording'));
  await recovery.finish({ partial: true });
  await journal.update(session.id, record => {
    record.checkpoint.session.complete = true;
    record.checkpoint.session.currentPrompt = null;
    return record;
  });
  const completedCheckpoint = await recovery.get(session.id);
  await assert.rejects(recovery.resume(completedCheckpoint, session), /complete|unfinished question/i);
  assert.equal((await recovery.get(session.id)).segments.length, 1);
  const clips = await recovery.retry(session.id);
  assert.equal(clips.persistent, true);
  assert.equal(await (await recovery.getLocalSegment(session.id, clips.segments[0].id)).text(), 'kept recording');
  await recovery.release();
});

test('a checkpoint with no current question stays recoverable without starting a new segment', async () => {
  const { recovery, journal } = harness(), { session, checkpoint } = fixture();
  await recovery.begin(session, checkpoint); await recovery.finish({ partial: true });
  await journal.update(session.id, record => { record.checkpoint.session.currentPrompt = null; return record; });
  const interrupted = await recovery.get(session.id);
  await assert.rejects(recovery.resume(interrupted, session), /current question|unfinished question/i);
  assert.deepEqual((await recovery.get(session.id)).checkpoint, interrupted.checkpoint);
  assert.equal((await recovery.get(session.id)).segments.length, 1);
  await recovery.release();
});

test('resuming a guided recording restores both credits and starts the next clip at its durable offset', async () => {
  const {recovery} = harness(), {session,checkpoint} = fixture();
  session.conditions = {interviewFlow:'guided-v1',maxDurationMs:240000};
  await recovery.begin(session, {...checkpoint,elapsedMs:0,questionStartedMs:0});
  await recovery.checkpoint({...checkpoint, elapsedMs:411000, questionStartedMs:408000, speechWaitMs:50000, playbackMs:150000});
  await recovery.onChunk(chunk('before', 420000));
  await recovery.finish({partial:true});
  await recovery.release();
  const draft = await recovery.get(session.id);
  assert.equal(recoveryResumeIssue(draft,session),'');
  const legacy = {...session,conditions:{}};
  assert.match(recoveryResumeIssue(draft,legacy),/timing rules/);
  await assert.rejects(recovery.resume(session.id,legacy),/does not match/);
  const continued = await recovery.resume(session.id,session);
  assert.equal(continued.checkpoint.speechWaitMs,50000);
  assert.equal(continued.checkpoint.playbackMs,150000);
  assert.equal(continued.checkpoint.questionStartedMs,408000);
  assert.equal(continued.segments.at(-1).startOffsetMs,420000);
  await recovery.onChunk(chunk('after',20000));
  const final = await recovery.finish({partial:true});
  assert.equal(final.segments.at(-1).endOffsetMs,440000);
  await recovery.release();
  await assert.rejects(recovery.resume(session.id,session),/time limit/);
});

test('a delayed final recorder callback cannot exceed the hard limit for its interview version', async () => {
  for(const [conditions,limit] of [[{},300000],[{interviewFlow:'guided-v1'},450000]]) {
    const {recovery} = harness(), {session,checkpoint} = fixture();
    session.conditions = conditions;
    await recovery.begin(session, {...checkpoint,elapsedMs:0,questionStartedMs:0});
    await recovery.onChunk(chunk('late callback',limit+1500));
    const final = await recovery.finish();
    assert.equal(final.segments[0].endOffsetMs,limit);
    await recovery.release();
  }
});
