import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { MAX_RECORDING_MS, recordingLimitMs } from './src/recording-time.js';

export const MAX_CHUNK_BYTES = 8 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
export const MAX_SEGMENTS = 12;
export const MAX_CHUNKS = 500;
const MAX_RETIRED_ATTEMPTS = 100;
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const exact = (value, keys) => plain(value) && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const offset = value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_RECORDING_MS;
const date = value => typeof value === 'string' && value.length <= 50 && Number.isFinite(Date.parse(value));
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function failure(status, code, message) { return Object.assign(new Error(message), { status, code }); }

/** Call every method inside the parent's per-data-directory serialization lock. */
export function createRecordingStore({ directory, readSessions, atomicWrite, readBounded, validSessionId, validRecordingMime }) {
  if (typeof directory !== 'string' || !directory || ![readSessions, atomicWrite, readBounded, validSessionId, validRecordingMime].every(value => typeof value === 'function')) {
    throw new TypeError('Recording storage requires a directory and its storage/validation dependencies.');
  }
  const root = path.resolve(directory);
  function checkId(id) { if (!validSessionId(id)) throw failure(400, 'INVALID_ID', 'The recording identifier is invalid.'); }
  function directoryForSession(id) { checkId(id); return path.join(root, digest(id)); }
  const manifestPath = id => path.join(directoryForSession(id), 'manifest.json');
  const attemptDirectory = (sid, aid) => path.join(directoryForSession(sid), 'attempt-' + digest(aid));
  const segmentDirectory = (sid, aid, segid) => path.join(attemptDirectory(sid, aid), 'segment-' + digest(segid));
  const chunkPath = (sid, aid, segid, index) => path.join(segmentDirectory(sid, aid, segid), String(index).padStart(3, '0') + '.chunk');
  const safe = action => async (...args) => {
    try { return await action(...args); }
    catch (error) {
      if (error.status) throw error;
      throw failure(503, 'RECOVERY_STORAGE_UNAVAILABLE', 'The local service could not save or read the recording recovery data. Keep this browser open and retry; no durable save is being claimed.');
    }
  };

  function validManifest(value, sid) {
    if (!exact(value, ['version', 'sessionId', 'sessionCreatedAt', 'retiredAttemptIds', 'attempt']) || value.version !== 1 || value.sessionId !== sid || !date(value.sessionCreatedAt)) return false;
    const retired = value.retiredAttemptIds;
    if (!Array.isArray(retired) || retired.length > MAX_RETIRED_ATTEMPTS || !retired.every(validSessionId) || new Set(retired).size !== retired.length) return false;
    if (value.attempt === null) return true;
    const attempt = value.attempt;
    if (!exact(attempt, ['attemptId', 'sessionId', 'sessionCreatedAt', 'createdAt', 'segments']) || !validSessionId(attempt.attemptId) ||
        retired.includes(attempt.attemptId) || attempt.sessionId !== sid || attempt.sessionCreatedAt !== value.sessionCreatedAt || !date(attempt.createdAt) ||
        !Array.isArray(attempt.segments) || attempt.segments.length > MAX_SEGMENTS || new Set(attempt.segments.map(segment => segment?.id)).size !== attempt.segments.length) return false;
    let previousEnd = 0;
    let total = 0;
    for (const [position, segment] of attempt.segments.entries()) {
      if (!exact(segment, ['id', 'mimeType', 'startOffsetMs', 'endOffsetMs', 'state', 'partial', 'chunkCount', 'chunks']) || !validSessionId(segment.id) || !validRecordingMime(segment.mimeType) ||
          !offset(segment.startOffsetMs) || !offset(segment.endOffsetMs) || segment.startOffsetMs < previousEnd || segment.endOffsetMs < segment.startOffsetMs ||
          !['open', 'sealed'].includes(segment.state) || typeof segment.partial !== 'boolean' ||
          (segment.state === 'open' && (!segment.partial || position !== attempt.segments.length - 1)) ||
          !Array.isArray(segment.chunks) || segment.chunks.length > MAX_CHUNKS || segment.chunkCount !== segment.chunks.length ||
          (!segment.chunks.length && !segment.partial)) return false;
      let end = segment.startOffsetMs;
      for (const [index, chunk] of segment.chunks.entries()) {
        if (!exact(chunk, ['index', 'size', 'sha256', 'endOffsetMs']) || chunk.index !== index || !Number.isSafeInteger(chunk.size) || chunk.size < 1 || chunk.size > MAX_CHUNK_BYTES ||
            !sha(chunk.sha256) || !offset(chunk.endOffsetMs) || chunk.endOffsetMs < end || chunk.endOffsetMs > segment.endOffsetMs) return false;
        total += chunk.size;
        if (total > MAX_TOTAL_BYTES) return false;
        end = chunk.endOffsetMs;
      }
      if (segment.state === 'open' && segment.endOffsetMs !== end) return false;
      previousEnd = segment.endOffsetMs;
    }
    return true;
  }

  async function load(sid, writing = false) {
    checkId(sid);
    const session = (await readSessions()).find(item => item.id === sid);
    if (!session) throw failure(404, 'SESSION_NOT_FOUND', 'This session is no longer available. A recording upload cannot recreate it.');
    let bytes;
    try { ({ bytes } = await readBounded(manifestPath(sid), MAX_MANIFEST_BYTES)); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { session, state: { version: 1, sessionId: sid, sessionCreatedAt: session.createdAt, retiredAttemptIds: [], attempt: null } };
    }
    let state;
    try { state = JSON.parse(bytes.toString('utf8')); }
    catch { throw failure(503, 'INVALID_RECOVERY_MANIFEST', 'Recording recovery metadata is damaged. Its file has been preserved; it will not be overwritten.'); }
    if (!validManifest(state, sid) || (state.sessionCreatedAt === session.createdAt &&
        state.attempt?.segments.at(-1)?.endOffsetMs > recordingLimitMs(session))) {
      throw failure(503, 'INVALID_RECOVERY_MANIFEST', 'Recording recovery metadata is invalid. Its file has been preserved; it will not be overwritten.');
    }
    if (writing && state.sessionCreatedAt !== session.createdAt) throw failure(409, 'SESSION_IDENTITY_CHANGED', 'This session was replaced. Its older recording cannot be attached to the new session.');
    return { session, state };
  }
  async function persist(state) {
    if (!validManifest(state, state.sessionId)) throw failure(503, 'INVALID_RECOVERY_STATE', 'The recording update was invalid and was not saved.');
    const json = JSON.stringify(state);
    if (Buffer.byteLength(json) > MAX_MANIFEST_BYTES) throw failure(413, 'RECOVERY_CAPACITY', 'Recording recovery metadata has reached its local capacity.');
    await mkdir(directoryForSession(state.sessionId), { recursive: true, mode: 0o700 });
    await atomicWrite(manifestPath(state.sessionId), json);
  }
  function active(state, attemptId) {
    checkId(attemptId);
    if (state.retiredAttemptIds.includes(attemptId)) throw failure(410, 'ATTEMPT_DISCARDED', 'This recording attempt was explicitly discarded. Delayed uploads cannot recreate it.');
    if (!state.attempt) throw failure(404, 'ATTEMPT_NOT_FOUND', 'This recording attempt is unavailable.');
    if (state.attempt.attemptId !== attemptId) throw failure(409, 'ATTEMPT_CONFLICT', 'Another recording attempt is active for this session.');
    return state.attempt;
  }
  function segmentOf(state, attemptId, segId) {
    checkId(segId);
    const attempt = active(state, attemptId);
    const segment = attempt.segments.find(item => item.id === segId);
    if (!segment) throw failure(404, 'SEGMENT_NOT_FOUND', 'This recording clip is unavailable.');
    return segment;
  }
  async function readVerifiedChunk(sid, aid, segid, chunk) {
    let bytes;
    try { ({ bytes } = await readBounded(chunkPath(sid, aid, segid, chunk.index), MAX_CHUNK_BYTES)); }
    catch { throw failure(503, 'SAVED_CHUNK_UNAVAILABLE', 'A saved recording chunk is missing or unreadable. The available files have been preserved.'); }
    if (bytes.length !== chunk.size || digest(bytes) !== chunk.sha256) throw failure(503, 'SAVED_CHUNK_DAMAGED', 'A saved recording chunk failed its integrity check. The original files have been preserved.');
    return bytes;
  }
  async function verifySegment(sid, aid, segment, collect = false) {
    const buffers = [];
    for (const chunk of segment.chunks) {
      const bytes = await readVerifiedChunk(sid, aid, segment.id, chunk);
      if (collect) buffers.push(bytes);
    }
    return buffers;
  }

  return {
    directoryForSession,
    beginRecovery: safe(async (sid, options) => {
      if (!exact(options, ['attemptId', 'sessionCreatedAt']) || !date(options.sessionCreatedAt)) throw failure(400, 'INVALID_ATTEMPT', 'A recording attempt needs its original session identity.');
      checkId(options.attemptId);
      const { session, state } = await load(sid, true);
      if (options.sessionCreatedAt !== session.createdAt) throw failure(409, 'SESSION_IDENTITY_CHANGED', 'This recording belongs to an older session. Refresh before starting a new recording.');
      if (state.retiredAttemptIds.includes(options.attemptId)) throw failure(410, 'ATTEMPT_DISCARDED', 'This recording attempt was discarded and cannot be recreated.');
      if (state.attempt) {
        if (state.attempt.attemptId !== options.attemptId) throw failure(409, 'ATTEMPT_CONFLICT', 'Another recording attempt exists. Explicitly discard it before starting a different one.');
        return clone(state.attempt);
      }
      if (state.retiredAttemptIds.length >= MAX_RETIRED_ATTEMPTS) throw failure(413, 'ATTEMPT_CAPACITY', 'This session has reached its recording-attempt limit. Create a new practice session.');
      // A prior discard may have committed its tombstone before cleanup failed.
      for (const retired of state.retiredAttemptIds) await rm(attemptDirectory(sid, retired), { recursive: true, force: true });
      state.attempt = { attemptId: options.attemptId, sessionId: sid, sessionCreatedAt: session.createdAt, createdAt: new Date().toISOString(), segments: [] };
      await persist(state);
      return clone(state.attempt);
    }),
    getRecovery: safe(async (sid, {verifySealed = false} = {}) => {
      const {attempt} = (await load(sid)).state;
      if (verifySealed && attempt) {
        for (const segment of attempt.segments) {
          if (segment.state === 'sealed') await verifySegment(sid, attempt.attemptId, segment);
        }
      }
      return clone(attempt);
    }),
    createSegment: safe(async (sid, aid, segId, options) => {
      checkId(segId);
      if (!exact(options, ['mimeType', 'startOffsetMs']) || !validRecordingMime(options.mimeType) || !offset(options.startOffsetMs)) throw failure(400, 'INVALID_SEGMENT', 'The recording clip format or start time is invalid.');
      const { session, state } = await load(sid, true);
      if (options.startOffsetMs > recordingLimitMs(session)) throw failure(400, 'INVALID_SEGMENT', 'The clip starts after the recording limit.');
      const attempt = active(state, aid);
      const existing = attempt.segments.find(item => item.id === segId);
      if (existing) {
        if (existing.mimeType !== options.mimeType || existing.startOffsetMs !== options.startOffsetMs) throw failure(409, 'SEGMENT_CONFLICT', 'This clip identifier already belongs to a different recording.');
        return clone(existing);
      }
      if (attempt.segments.length >= MAX_SEGMENTS) throw failure(413, 'SEGMENT_CAPACITY', 'This attempt has reached its 12-clip limit.');
      const previous = attempt.segments.at(-1);
      if (previous && (previous.state !== 'sealed' || options.startOffsetMs < previous.endOffsetMs)) throw failure(409, 'SEGMENT_TIMELINE_CONFLICT', 'Close the previous partial clip before starting a new clip at or after its end time.');
      const segment = { id: segId, mimeType: options.mimeType, startOffsetMs: options.startOffsetMs, endOffsetMs: options.startOffsetMs, state: 'open', partial: true, chunkCount: 0, chunks: [] };
      attempt.segments.push(segment);
      await persist(state);
      return clone(segment);
    }),
    appendChunk: safe(async (sid, aid, segId, index, options) => {
      if (!Number.isSafeInteger(index) || index < 0) throw failure(400, 'INVALID_CHUNK_INDEX', 'The recording chunk index is invalid.');
      if (index >= MAX_CHUNKS) throw failure(413, 'CHUNK_CAPACITY', 'This clip has reached its 500-chunk limit.');
      if (!exact(options, ['buffer', 'mimeType', 'sha256', 'endOffsetMs']) || !Buffer.isBuffer(options.buffer) || !options.buffer.length || !validRecordingMime(options.mimeType) || !sha(options.sha256) || !offset(options.endOffsetMs)) throw failure(400, 'INVALID_CHUNK', 'The recording chunk bytes, format, hash or end time are invalid.');
      if (options.buffer.length > MAX_CHUNK_BYTES) throw failure(413, 'CHUNK_TOO_LARGE', 'A recording chunk exceeds the 8 MB saving limit.');
      const buffer = Buffer.from(options.buffer);
      if (digest(buffer) !== options.sha256) throw failure(400, 'CHUNK_HASH_MISMATCH', 'The recording chunk did not match its SHA-256 hash. Retry the original bytes.');
      const { session, state } = await load(sid, true);
      if (options.endOffsetMs > recordingLimitMs(session)) throw failure(400, 'INVALID_CHUNK', 'The chunk ends after the recording limit.');
      const segment = segmentOf(state, aid, segId);
      if (options.mimeType !== segment.mimeType) throw failure(409, 'CHUNK_FORMAT_CONFLICT', 'A clip cannot contain chunks from different media formats.');
      const acknowledgement = { saved: true, index, size: buffer.length, sha256: options.sha256 };
      if (index < segment.chunkCount) {
        const existing = segment.chunks[index];
        if (existing.sha256 !== options.sha256 || existing.size !== buffer.length || existing.endOffsetMs !== options.endOffsetMs) throw failure(409, 'CHUNK_CONFLICT', 'Different data already exists at this chunk index. The saved bytes were not overwritten.');
        await readVerifiedChunk(sid, aid, segId, existing);
        return acknowledgement;
      }
      if (segment.state === 'sealed') throw failure(409, 'SEGMENT_SEALED', 'This recording clip is closed. New capture must use a new clip identifier.');
      if (index !== segment.chunkCount) throw failure(409, 'CHUNK_GAP', 'Recording chunks must arrive in contiguous order. Retry the missing earlier chunk first.');
      if (options.endOffsetMs < segment.endOffsetMs) throw failure(409, 'CHUNK_TIME_CONFLICT', 'A recording chunk cannot end before the previous durable save point.');
      const total = state.attempt.segments.flatMap(item => item.chunks).reduce((sum, chunk) => sum + chunk.size, 0);
      if (total + buffer.length > MAX_TOTAL_BYTES) throw failure(413, 'RECORDING_CAPACITY', 'This recording attempt exceeds the 100 MB saving limit. Keep the browser copy for download.');
      const filename = chunkPath(sid, aid, segId, index);
      let existingBytes;
      try { ({ bytes: existingBytes } = await readBounded(filename, MAX_CHUNK_BYTES)); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (existingBytes && !existingBytes.equals(buffer)) throw failure(409, 'CHUNK_CONFLICT', 'Different unacknowledged bytes already exist at this chunk index. No bytes were overwritten.');
      if (!existingBytes) {
        await mkdir(segmentDirectory(sid, aid, segId), { recursive: true, mode: 0o700 });
        await atomicWrite(filename, buffer);
      }
      segment.chunks.push({ index, size: buffer.length, sha256: options.sha256, endOffsetMs: options.endOffsetMs });
      segment.chunkCount++;
      segment.endOffsetMs = options.endOffsetMs;
      await persist(state);
      return acknowledgement;
    }),
    sealSegment: safe(async (sid, aid, segId, options) => {
      if (!exact(options, ['chunkCount', 'endOffsetMs', 'partial']) || !Number.isSafeInteger(options.chunkCount) || options.chunkCount < 0 || options.chunkCount > MAX_CHUNKS || !offset(options.endOffsetMs) || typeof options.partial !== 'boolean') throw failure(400, 'INVALID_SEAL', 'The clip completion details are invalid.');
      if (!options.chunkCount && !options.partial) throw failure(400, 'EMPTY_COMPLETE_RECORDING', 'An empty clip can only be kept as an interrupted partial clip.');
      const { session, state } = await load(sid, true);
      if (options.endOffsetMs > recordingLimitMs(session)) throw failure(400, 'INVALID_SEAL', 'The clip ends after the recording limit.');
      const segment = segmentOf(state, aid, segId);
      if (segment.chunkCount !== options.chunkCount || options.endOffsetMs < segment.endOffsetMs) throw failure(409, 'SEAL_CONFLICT', 'The clip does not match its submitted chunk count or end time. Retry all missing chunks first.');
      if (segment.state === 'sealed' && (segment.endOffsetMs !== options.endOffsetMs || segment.partial !== options.partial)) throw failure(409, 'SEAL_CONFLICT', 'This clip was already closed with different completion details.');
      await verifySegment(sid, aid, segment);
      if (segment.state !== 'sealed') {
        segment.state = 'sealed'; segment.partial = options.partial; segment.endOffsetMs = options.endOffsetMs;
        await persist(state);
      }
      return clone(segment);
    }),
    getSegmentMedia: safe(async (sid, aid, segId) => {
      const { state } = await load(sid);
      const segment = segmentOf(state, aid, segId);
      if (!segment.chunkCount) throw failure(404, 'NO_MEDIA', 'This interrupted clip has no saved media bytes.');
      const buffers = await verifySegment(sid, aid, segment, true);
      return { buffer: Buffer.concat(buffers), mimeType: segment.mimeType, partial: segment.state === 'open' || segment.partial };
    }),
    discardRecovery: safe(async (sid, aid) => {
      checkId(aid);
      const { state, session } = await load(sid, true);
      if (session.recordingAttemptId === aid && Array.isArray(session.recordingSegments) && session.recordingSegments.some(segment => segment?.chunkCount > 0)) {
        throw failure(409, 'PUBLISHED_RECORDING', 'This recording is part of the saved session. Delete the session to remove its published clips; clearing a recovery attempt cannot remove them.');
      }
      if (state.retiredAttemptIds.includes(aid)) {
        await rm(attemptDirectory(sid, aid), { recursive: true, force: true });
        return { discarded: true };
      }
      if (state.retiredAttemptIds.length >= MAX_RETIRED_ATTEMPTS) throw failure(413, 'ATTEMPT_CAPACITY', 'This session has reached its recording-attempt limit; no tombstone was dropped.');
      state.retiredAttemptIds.push(aid);
      if (state.attempt?.attemptId === aid) state.attempt = null;
      // Retire even an unseen attempt: its original begin request may still be
      // delayed in another tab. Never clear a different active attempt.
      // Commit refusal of stale uploads before deleting any captured bytes.
      await persist(state);
      await rm(attemptDirectory(sid, aid), { recursive: true, force: true });
      return { discarded: true };
    }),
  };
}
