// A durable, browser-local write-ahead journal. No network or media-device access.
import {validRecordingMime as validMedia, storedMediaBlob} from './recording-format.js';
import {recordingLimitMs, validCheckpointTime} from './recording-time.js';
const VERSION = 1;
const DRAFTS = 'drafts';
const CHUNKS = 'chunks';
const MAX_CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_ATTEMPT_BYTES = 100 * 1024 * 1024;
const MAX_METADATA_BYTES = 2 * 1024 * 1024;
const MAX_SEGMENTS = 12;
const MAX_CHUNKS = 500;
const clone = value => structuredClone(value);
const plain = value => value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const validTime = value => Number.isSafeInteger(value) && value >= 0;

function error(code, message, cause) {
  return Object.assign(new Error(message, cause ? { cause } : undefined), { code });
}
function storageError(cause) {
  if (cause?.code?.startsWith?.('RECOVERY_')) return cause;
  return error('RECOVERY_STORAGE_FAILED', 'Browser recovery storage could not commit this save. Previously saved work has been kept; recording cannot safely continue.', cause);
}
function assertId(id) {
  if (!validId(id)) throw error('RECOVERY_INVALID', 'Invalid recovery identifier.');
}
function globalValue(key) { try { return globalThis[key]; } catch { return null; } }

function validJSON(value, seen = new Set(), depth = 0) {
  if (depth > 30) return false;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (!Array.isArray(value) && !plain(value)) return false;
  if (seen.has(value)) return false;
  seen.add(value);
  const valid = Object.entries(value).every(([key, item]) => !['__proto__', 'constructor', 'prototype'].includes(key)
    && validJSON(item, seen, depth + 1));
  seen.delete(value);
  return valid;
}

function validateDraft(draft, maxBytes) {
  if (!plain(draft) || !validId(draft.id) || !validId(draft.attemptId)
    || draft.version !== VERSION || !plain(draft.checkpoint)
    || typeof draft.sessionCreatedAt !== 'string' || !Number.isFinite(Date.parse(draft.sessionCreatedAt))
    || typeof draft.createdAt !== 'string' || !Number.isFinite(Date.parse(draft.createdAt))
    || !validTime(draft.totalBytes) || draft.totalBytes > maxBytes || !validTime(draft.lastDurableMs)
    || !Array.isArray(draft.segments) || draft.segments.length > MAX_SEGMENTS
    || !plain(draft.lease) || !(draft.lease.ownerId === null || validId(draft.lease.ownerId)) || !validTime(draft.lease.expiresAt)) {
    throw error('RECOVERY_INVALID', 'Invalid recovery journal metadata or identifier; existing data was not changed.');
  }
  const ids = new Set();
  for (const segment of draft.segments) {
    if (!plain(segment) || !validId(segment.id) || ids.has(segment.id)
      || !(segment.mimeType === '' || validMedia(segment.mimeType))
      || !validTime(segment.startOffsetMs) || !validTime(segment.endOffsetMs) || segment.endOffsetMs < segment.startOffsetMs
      || !validTime(segment.chunkCount) || segment.chunkCount > MAX_CHUNKS
      || typeof segment.partial !== 'boolean' || typeof segment.state !== 'string') {
      throw error('RECOVERY_INVALID', 'Invalid recovery segment metadata; existing data was not changed.');
    }
    ids.add(segment.id);
  }
  if (!validJSON(draft) || new TextEncoder().encode(JSON.stringify(draft)).byteLength > MAX_METADATA_BYTES) {
    throw error('RECOVERY_INVALID', 'Recovery checkpoint must contain bounded JSON data; existing work was not changed.');
  }
  return draft;
}

/**
 * All successes resolve after transaction completion, never request success.
 * The lease is checked and changed in the same transaction as each mutation.
 * No in-memory fallback is advertised as durable capture.
 */
export function createRecoveryJournal(options = {}) {
  const indexedDB = Object.hasOwn(options, 'indexedDB') ? options.indexedDB : globalValue('indexedDB');
  const scope = encodeURIComponent(String(options.scope ?? globalValue('location')?.pathname ?? '/').replace(/\/index\.html$/, '/'));
  const databaseName = `case-h-studio-recovery:v${VERSION}:${scope}`;
  const now = options.now || Date.now;
  const ownerId = options.ownerId || `owner-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
  const leaseMs = options.leaseMs ?? 15000;
  const maxBytes = options.maxBytes ?? MAX_ATTEMPT_BYTES;
  if (!validId(ownerId) || typeof now !== 'function' || !Number.isSafeInteger(leaseMs) || leaseMs < 1
    || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_ATTEMPT_BYTES) {
    throw error('RECOVERY_INVALID', 'Invalid recovery journal configuration.');
  }
  let dbPromise;
  const time = () => {
    const value = now();
    if (!validTime(value)) throw error('RECOVERY_INVALID', 'The recovery lease clock is invalid.');
    return value;
  };
  const lease = () => ({ ownerId, expiresAt: time() + leaseMs });

  function database() {
    if (!indexedDB?.open) return Promise.reject(error('RECOVERY_UNAVAILABLE', 'IndexedDB recovery storage is unavailable. Recording cannot start safely; text practice is still available.'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      let request, settled = false;
      const fail = cause => {
        if (settled) return;
        settled = true; clearTimeout(timer); reject(storageError(cause));
      };
      const timer = setTimeout(() => fail(error('RECOVERY_UNAVAILABLE', 'Browser recovery storage did not open. Close other copies and try again.')), 2500);
      try { request = indexedDB.open(databaseName, VERSION); }
      catch (cause) { fail(cause); return; }
      request.onupgradeneeded = () => {
        try {
          const db = request.result;
          if (!db.objectStoreNames.contains(DRAFTS)) db.createObjectStore(DRAFTS, { keyPath: 'id' });
          if (!db.objectStoreNames.contains(CHUNKS)) {
            const chunks = db.createObjectStore(CHUNKS, { keyPath: 'key' });
            chunks.createIndex('draftId', 'draftId', { unique: false });
          }
        } catch (cause) { try { request.transaction?.abort(); } catch {} fail(cause); }
      };
      request.onerror = () => fail(request.error);
      request.onblocked = () => fail(error('RECOVERY_UNAVAILABLE', 'Browser recovery storage is blocked by another open version.'));
      request.onsuccess = () => {
        if (settled) { request.result.close(); return; }
        settled = true; clearTimeout(timer);
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = undefined; };
        resolve(db);
      };
    }).catch(cause => { dbPromise = undefined; throw cause; });
    return dbPromise;
  }

  async function transaction(mode, action) {
    const db = await database();
    return new Promise((resolve, reject) => {
      let tx, settled = false, value, failure;
      const finish = cause => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (cause) reject(storageError(cause)); else resolve(value);
      };
      const timer = setTimeout(() => {
        failure = error('RECOVERY_STORAGE_FAILED', 'Browser recovery storage stopped responding. Previously committed chunks have been kept.');
        try { tx?.abort(); } catch {}
        finish(failure);
      }, 10000);
      try {
        tx = db.transaction([DRAFTS, CHUNKS], mode, { durability: 'strict' });
        tx.oncomplete = () => finish(failure);
        tx.onabort = () => finish(failure || tx.error || error('RECOVERY_STORAGE_FAILED', 'The recovery save was aborted; no durable save was acknowledged.'));
        tx.onerror = () => { failure ||= tx.error; };
        const request = req => new Promise((done, fail) => {
          req.onsuccess = () => done(req.result);
          req.onerror = () => fail(req.error || error('RECOVERY_STORAGE_FAILED', 'The recovery storage request failed.'));
        });
        Promise.resolve(action({ drafts: tx.objectStore(DRAFTS), chunks: tx.objectStore(CHUNKS), request }))
          .then(result => { value = result; })
          .catch(cause => { failure = cause; try { tx.abort(); } catch { finish(cause); } });
      } catch (cause) { failure = cause; try { tx?.abort(); } catch {} finish(cause); }
    });
  }

  function owned(draft) {
    if (!draft) throw error('RECOVERY_NOT_FOUND', 'This recovery journal is no longer available.');
    validateDraft(draft, maxBytes);
    if (draft.lease.ownerId !== ownerId || draft.lease.expiresAt <= time()) {
      throw error('RECOVERY_LEASE_LOST', 'Another tab owns this recovery journal or its capture lease expired. Stop capture before trying to resume.');
    }
    return draft;
  }
  function checkedRead(draft) { return draft ? clone(validateDraft(draft, maxBytes)) : null; }
  async function mutate(id, action) {
    assertId(id);
    return transaction('readwrite', async context => {
      const draft = owned(await context.request(context.drafts.get(id)));
      const result = await action(draft, context);
      return result;
    });
  }
  async function write(draft, { drafts, request }) {
    draft.lease = lease();
    validateDraft(draft, maxBytes);
    // Reject invalid updates without making an older interrupted recording unreadable.
    const limit = recordingLimitMs(draft.checkpoint.session);
    if (!validCheckpointTime(draft.checkpoint) || draft.lastDurableMs > limit ||
        draft.segments.some(segment => segment.endOffsetMs > limit)) {
      throw error('RECOVERY_INVALID', 'Invalid recovery time. Previously saved clips have been kept.');
    }
    await request(drafts.put(draft));
    return clone(draft);
  }

  return {
    ownerId,
    databaseName,
    async create(input) {
      if (!plain(input)) throw error('RECOVERY_INVALID', 'Invalid recovery journal metadata.');
      const draft = clone(input);
      draft.version = VERSION;
      draft.createdAt ??= new Date(time()).toISOString();
      draft.totalBytes ??= 0;
      draft.lastDurableMs ??= 0;
      draft.lease = lease();
      validateDraft(draft, maxBytes);
      if (draft.totalBytes !== 0 || draft.lastDurableMs !== 0 || draft.segments.some(segment => segment.chunkCount !== 0)) {
        throw error('RECOVERY_INVALID', 'A new recovery journal cannot claim previously durable chunks or bytes.');
      }
      return transaction('readwrite', async context => {
        if (await context.request(context.drafts.get(draft.id))) throw error('RECOVERY_EXISTS', 'A recovery journal already exists for this session. Resume or explicitly discard it first.');
        return write(draft, context);
      });
    },
    async get(id) {
      assertId(id);
      return transaction('readonly', async ({ drafts, request }) => checkedRead(await request(drafts.get(id))));
    },
    async list() {
      return transaction('readonly', async ({ drafts, request }) => (await request(drafts.getAll()))
        .map(checkedRead).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    },
    async update(id, mutator) {
      if (typeof mutator !== 'function') throw error('RECOVERY_INVALID', 'A synchronous recovery update function is required.');
      return mutate(id, async (original, context) => {
        const working = clone(original);
        const returned = mutator(working);
        if (returned && typeof returned.then === 'function') {
          // A rejected async function must not also become an unhandled rejection.
          Promise.resolve(returned).catch(() => {});
          throw error('RECOVERY_INVALID', 'Recovery updates must be synchronous.');
        }
        const next = returned === undefined ? working : returned;
        if (!plain(next) || ['id', 'attemptId', 'sessionCreatedAt', 'createdAt', 'version'].some(key => next[key] !== original[key])) {
          throw error('RECOVERY_INVALID', 'A recovery update cannot change journal identity.');
        }
        if (next.totalBytes !== original.totalBytes || next.lastDurableMs !== original.lastDurableMs) {
          throw error('RECOVERY_INVALID', 'Only committed chunks may change durable byte and time accounting.');
        }
        if (recordingLimitMs(next.checkpoint?.session) !== recordingLimitMs(original.checkpoint.session)) {
          throw error('RECOVERY_INVALID', 'A saved interview cannot change timing rules during recovery.');
        }
        for (const previous of original.segments) {
          const segment = next.segments?.find(item => item.id === previous.id);
          if (!segment || segment.chunkCount !== previous.chunkCount || segment.startOffsetMs !== previous.startOffsetMs
            || segment.endOffsetMs < previous.endOffsetMs || (previous.chunkCount && segment.mimeType !== previous.mimeType)) {
            throw error('RECOVERY_INVALID', 'A recovery update cannot erase or rewrite committed segment accounting.');
          }
        }
        for (const segment of next.segments || []) {
          if (!original.segments.some(previous => previous.id === segment.id) && segment.chunkCount !== 0) {
            throw error('RECOVERY_INVALID', 'A new segment cannot claim durable chunks.');
          }
        }
        return write(next, context);
      });
    },
    async appendChunk(id, segmentId, input) {
      assertId(id); assertId(segmentId);
      const { blob, index, mimeType, endOffsetMs, sha256 } = input || {};
      if (!(blob instanceof Blob) || blob.size < 1 || blob.size > MAX_CHUNK_BYTES) throw error('RECOVERY_INVALID', 'A recovery chunk must be nonempty and no larger than 8 MB.');
      if (!validMedia(mimeType)) throw error('RECOVERY_INVALID', 'Invalid recovery media type.');
      if (!validTime(index) || index >= MAX_CHUNKS || !validTime(endOffsetMs)) throw error('RECOVERY_INVALID', 'Invalid recovery chunk sequence or time offset.');
      if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(sha256)) throw error('RECOVERY_INVALID', 'A valid SHA-256 chunk hash is required.');
      if (!globalThis.crypto?.subtle) throw error('RECOVERY_UNAVAILABLE', 'Chunk digest verification is unavailable; recording cannot safely continue.');
      const bytes = await blob.arrayBuffer();
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      const actualHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
      if (actualHash !== sha256.toLowerCase()) throw error('RECOVERY_HASH_MISMATCH', 'The chunk bytes do not match their SHA-256 hash. Previously saved chunks have been kept.');
      return mutate(id, async (draft, context) => {
        const segment = draft.segments.find(item => item.id === segmentId);
        if (!segment) throw error('RECOVERY_NOT_FOUND', 'The recovery segment is unavailable.');
        const key = `${id}:${segmentId}:${index}`;
        const existing = await context.request(context.chunks.get(key));
        if (existing) {
          if (existing.sha256 !== actualHash || existing.size !== blob.size || existing.mimeType !== mimeType || existing.endOffsetMs !== endOffsetMs) {
            throw error('RECOVERY_CHUNK_CONFLICT', 'Different bytes or metadata already exist at this chunk sequence.');
          }
          return write(draft, context);
        }
        if (segment.state === 'sealed' || segment.sealed === true) throw error('RECOVERY_INVALID', 'A sealed recovery segment cannot accept new chunks.');
        if (index !== segment.chunkCount) throw error('RECOVERY_CHUNK_GAP', 'Recovery chunks must use the next contiguous sequence index.');
        if (endOffsetMs > recordingLimitMs(draft.checkpoint.session)) throw error('RECOVERY_INVALID', 'Recovery chunk time exceeds the recording limit.');
        if (endOffsetMs < segment.endOffsetMs || endOffsetMs < segment.startOffsetMs) throw error('RECOVERY_INVALID', 'Recovery chunk time offsets must be monotonic.');
        if (segment.mimeType && segment.mimeType !== mimeType) throw error('RECOVERY_INVALID', 'A recorder segment cannot change its media type.');
        if (draft.totalBytes + blob.size > maxBytes) throw error('RECOVERY_CAPACITY', 'This recovery attempt reached its local size limit. Previously saved chunks have been kept.');
        await context.request(context.chunks.add({ key, draftId: id, segmentId, index, bytes, mimeType, endOffsetMs, sha256: actualHash, size: blob.size }));
        segment.mimeType = mimeType;
        segment.chunkCount++;
        segment.endOffsetMs = endOffsetMs;
        draft.totalBytes += blob.size;
        draft.lastDurableMs = Math.max(draft.lastDurableMs, endOffsetMs);
        // The checkpoint and chunk commit together: a crash before the next UI
        // checkpoint must not restart active time before already durable media.
        draft.checkpoint.elapsedMs = Math.max(validTime(draft.checkpoint.elapsedMs) ? draft.checkpoint.elapsedMs : 0, endOffsetMs);
        return write(draft, context);
      });
    },
    async getChunks(id, segmentId) {
      assertId(id); assertId(segmentId);
      return transaction('readonly', async ({ chunks, request }) => (await request(chunks.index('draftId').getAll(id)))
        .filter(chunk => chunk.segmentId === segmentId).sort((a, b) => a.index - b.index)
        .map(row => {
          const blob = storedMediaBlob(row);
          if (blob.size !== row.size) throw error('RECOVERY_INVALID', 'The stored clip size has changed.');
          const {bytes, ...metadata} = row;
          return {...metadata, blob};
        }));
    },
    async claim(id) {
      assertId(id);
      return transaction('readwrite', async context => {
        const draft = await context.request(context.drafts.get(id));
        if (!draft) throw error('RECOVERY_NOT_FOUND', 'This recovery journal is no longer available.');
        validateDraft(draft, maxBytes);
        if (draft.lease.ownerId && draft.lease.ownerId !== ownerId && draft.lease.expiresAt > time()) {
          throw error('RECOVERY_LEASE_BUSY', 'Another tab still owns this recording recovery lease.');
        }
        return write(draft, context);
      });
    },
    async heartbeat(id) { return mutate(id, write); },
    async release(id) {
      assertId(id);
      return transaction('readwrite', async context => {
        const draft = await context.request(context.drafts.get(id));
        if (!draft) return null;
        validateDraft(draft, maxBytes);
        if (draft.lease.ownerId !== ownerId) throw error('RECOVERY_LEASE_LOST', 'Another tab owns this recovery lease; it was not released.');
        draft.lease = { ownerId: null, expiresAt: 0 };
        await context.request(context.drafts.put(draft));
        return clone(draft);
      });
    },
    async remove(id) {
      return mutate(id, async (draft, context) => {
        const keys = await context.request(context.chunks.index('draftId').getAllKeys(id));
        for (const key of keys) await context.request(context.chunks.delete(key));
        await context.request(context.drafts.delete(id));
        return { removed: true, id: draft.id };
      });
    }
  };
}
