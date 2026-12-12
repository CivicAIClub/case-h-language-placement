import {validateSession} from './storage.js';
import {normalizeSession} from './domain.js';
import {studentSnapshot} from './student-attempt.js';
import {reviewSessionWrite} from './session-write.js';
import {validRecordingMime, storedMediaBlob, storedMediaSize} from './recording-format.js';

const stores = ['sessions', 'attempts', 'clips'];
const maxBytes = 100 * 1024 * 1024;
const conflict = message => Object.assign(new Error(message), {status:409});

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// The public demo stores sessions and sealed clips in the visitor's origin-scoped IndexedDB.
export function createDeviceRepository({student = false} = {}) {
  let opening;
  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open('pomfret-placement-public-v1', 1);
      request.onupgradeneeded = () => {
        for (const name of stores) request.result.createObjectStore(name);
      };
      request.onerror = () => reject(request.error);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Close other tabs with this demo and try again.'));
      };
      request.onsuccess = () => {
        const database = request.result;
        if (blocked) { database.close(); return; }
        database.onversionchange = () => { database.close(); opening = null; };
        resolve(database);
      };
    }).catch(error => { opening = null; throw error; });
    return opening;
  }
  async function transaction(names, mode, work) {
    const db = await open();
    const tx = db.transaction(names, mode, {durability:'strict'});
    const commit = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('The browser could not save this change.'));
    });
    // An IDB request and its transaction can fail in the same event.
    commit.catch(() => {});
    try {
      const value = await work(name => tx.objectStore(name));
      await commit;
      return value;
    } catch (error) {
      try { tx.abort(); } catch { /* Already closed. */ }
      throw error;
    }
  }
  const get = (name, key) => transaction([name], 'readonly', store => result(store(name).get(key)));
  async function removeClips(store, id, manifest) {
    for (const segment of manifest?.segments || []) await result(store('clips').delete([id, segment.id]));
    await result(store('attempts').delete(id));
  }
  async function checkedManifest(store, id) {
    const manifest = await result(store('attempts').get(id));
    for (const segment of manifest?.segments || []) {
      if (!segment.chunkCount || segment.state !== 'sealed') continue;
      const saved = await result(store('clips').get([id, segment.id]));
      const expected = segment.chunks.reduce((size, part) => size + part.size, 0);
      if (saved?.attemptId !== manifest.attemptId || !expected || storedMediaSize(saved) !== expected || (saved.mimeType && saved.mimeType !== segment.mimeType)) {
        throw conflict('A saved recording clip is missing or incomplete. Keep the recovery copy and retry.');
      }
    }
    return manifest;
  }

  return {
    async ready() {
      await transaction(['sessions'], 'readwrite', store => result(store('sessions').count()));
      return true;
    },
    list: () => transaction(['sessions'], 'readonly', store => result(store('sessions').getAll())),
    getSession: id => get('sessions', id),
    async getStudentAttempt(id) { return studentSnapshot(await get('sessions', id)); },
    async save(input) {
      if (!validateSession(input)) throw new Error('This practice session could not be verified.');
      const session = student ? studentSnapshot(input) : normalizeSession(input);
      if (!session || !validateSession(session)) throw new Error('This placement attempt is invalid.');
      return transaction(stores, 'readwrite', async store => {
        const previous = await result(store('sessions').get(session.id));
        const saved = await reviewSessionWrite(session, previous, {student,
          getManifest: () => checkedManifest(store, session.id),
          getWholeHash: async () => (await result(store('clips').get([session.id, 'whole'])))?.hash
        });
        if (!previous && await result(store('sessions').count()) >= 500) throw new Error('This browser has reached 500 practice sessions.');
        await result(store('sessions').put(saved, saved.id));
        return {persistent:true, session:student ? studentSnapshot(saved) : saved};
      });
    },
    async remove(id, revision) {
      return transaction(stores, 'readwrite', async store => {
        const previous = await result(store('sessions').get(id));
        if (previous && revision !== undefined && previous.revision !== revision) throw conflict('This session changed in another tab. Refresh before deleting it.');
        await removeClips(store, id, await result(store('attempts').get(id)));
        await result(store('clips').delete([id, 'whole']));
        await result(store('sessions').delete(id));
        return {persistent:true};
      });
    },
    manifest: id => get('attempts', id),
    async archiveSegment(draft, segment, chunks) {
      const id = draft.id;
      if (!validRecordingMime(segment.mimeType)) throw new Error('This recording format cannot be archived.');
      const parts = chunks.map(({index, sha256, endOffsetMs, blob}) => ({index, sha256, endOffsetMs, size:blob.size}));
      const clip = {id:segment.id, mimeType:segment.mimeType, state:'sealed', startOffsetMs:segment.startOffsetMs,
        endOffsetMs:segment.endOffsetMs, partial:segment.partial, chunkCount:parts.length, chunks:parts};
      if (!parts.length || parts.length !== segment.chunkCount || parts.some((part, i) => part.index !== i)) throw new Error('The browser recording has missing pieces.');
      const blob = new Blob(chunks.map(chunk => chunk.blob), {type:clip.mimeType});
      if (!blob.size || blob.size > maxBytes) throw new Error('This clip exceeds browser storage limits.');
      const bytes = await blob.arrayBuffer();
      return transaction(stores, 'readwrite', async store => {
        const parent = await result(store('sessions').get(id));
        if (!parent || parent.createdAt !== draft.sessionCreatedAt) throw conflict('This recording belongs to a different practice session.');
        const manifest = await result(store('attempts').get(id)) || {sessionId:id, sessionCreatedAt:parent.createdAt, attemptId:draft.attemptId, segments:[]};
        if (manifest.attemptId !== draft.attemptId) throw conflict('Another recording attempt is already saved.');
        const existing = manifest.segments.find(item => item.id === clip.id);
        if (existing && JSON.stringify(existing) !== JSON.stringify(clip)) throw conflict('A different version of this clip is already saved.');
        if (!existing) manifest.segments.push(clip);
        await result(store('clips').put({attemptId:draft.attemptId, bytes, mimeType:clip.mimeType}, [id, clip.id]));
        await result(store('attempts').put(manifest, id));
      });
    },
    async getSegment(id, attemptId, segmentId) {
      const clip = await get('clips', [id, segmentId]);
      if (!clip || clip.attemptId !== attemptId) throw new Error('This clip is unavailable in this browser.');
      return storedMediaBlob(clip);
    },
    async discard(id, attemptId) {
      return transaction(stores, 'readwrite', async store => {
        const session = await result(store('sessions').get(id));
        if (session?.recordingAttemptId === attemptId && Array.isArray(session.recordingSegments) && session.recordingSegments.some(segment => segment?.chunkCount > 0)) {
          throw conflict('This recording is part of the saved session. Delete the session to remove its published clips.');
        }
        const manifest = await result(store('attempts').get(id));
        if (manifest && manifest.attemptId !== attemptId) throw conflict('A different recording is saved in this browser.');
        await removeClips(store, id, manifest);
        return {discarded:true};
      });
    },
    async saveRecording(id, blob) {
      if (!(blob instanceof Blob) || !validRecordingMime(blob.type) || !blob.size || blob.size > maxBytes) throw new Error('This recording could not be saved in the browser.');
      const bytes = await blob.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      await transaction(['clips'], 'readwrite', store => result(store('clips').put({bytes, mimeType:blob.type, hash}, [id, 'whole'])));
      return {persistent:true};
    },
    async getRecording(id) { return storedMediaBlob(await get('clips', [id, 'whole'])); }
  };
}
