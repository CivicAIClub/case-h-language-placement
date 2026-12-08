import { validateSession } from './storage.js';

const MAX_RECORDING_BYTES = 100 * 1024 * 1024;
const validId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id);
const validRevision = revision => Number.isSafeInteger(revision) && revision >= 0;
const mediaType = type => typeof type === 'string' && type.length <= 200 && /^(audio|video)\/[a-z0-9.+_-]+(?:\s*;[^\r\n]*)?$/i.test(type);
const canonical = value => validateSession(value) && validId(value.id) && validRevision(value.revision) && value.revision > 0;

function serviceError(message, status = 0) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/** Same-computer persistence. Failed metadata writes always throw; only a failed
 * recording is retained temporarily so the learner can still download it. */
export function createServerRepository({ fetch: requestFetch = globalThis.fetch, baseUrl = '', student = false } = {}) {
  let base = baseUrl;
  if (base) {
    const url = new URL(base);
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
      throw new TypeError('The session service must use a local loopback address.');
    }
    base = url.origin;
  }
  const temporaryRecordings = new Map();
  let metadataPersistent = false;
  let recordingPersistent = false;
  let metadataError = '';
  let recordingError = '';

  async function request(route, { method = 'GET', body, headers = {}, recording = false, missingOkay = false } = {}) {
    const controller = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(serviceError('The local service took too long. Keep this page open and restart the local server before retrying.'));
      }, recording ? 60000 : 15000);
    });
    const perform = async () => {
      let response;
      try {
        response = await requestFetch(base + route, {
          method, body, headers, signal: controller.signal,
          credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        });
      } catch (error) {
        if (controller.signal.aborted) throw serviceError('The local service timed out. Keep this page open and restart the local server before retrying.');
        throw serviceError('The local service is unavailable. Keep this page open, start the local server, and retry.');
      }
      if (response.status === 404 && missingOkay) return null;
      if (!response.ok) {
        let message;
        try {
          const data = await response.json();
          message = typeof data.error === 'string' ? data.error : data.message;
        } catch { /* The status still supplies a safe error if no JSON is returned. */ }
        if (response.status === 409) {
          throw serviceError('This session changed in another window. Refresh the queue before saving again. Your unsaved edits are still on this page.', 409);
        }
        throw serviceError(typeof message === 'string' && message.trim()
          ? message.slice(0, 500) : `The local service could not complete this request (${response.status}). Retry after checking the local server.`, response.status);
      }
      if (recording && method === 'GET') {
        const type = response.headers.get('Content-Type');
        if (!mediaType(type)) throw serviceError('The local service returned an invalid recording.');
        const blob = await response.blob();
        if (!blob.size || blob.size > MAX_RECORDING_BYTES) throw serviceError('The local service returned an invalid recording.');
        // Response.blob() may normalize a MediaRecorder codec list. Retain the
        // validated MIME header so playback/download keep the original format.
        return new Blob([blob], { type });
      }
      try { return await response.json(); }
      catch { throw serviceError('The local service returned an unexpected reply. Changes have not been confirmed saved.'); }
    };
    try { return await Promise.race([perform(), timeout]); }
    finally { clearTimeout(timer); }
  }

  async function metadata(work) {
    try {
      const result = await work();
      metadataPersistent = true;
      metadataError = '';
      return result;
    } catch (error) {
      metadataPersistent = false;
      metadataError = error.message;
      throw error;
    }
  }

  function checkId(id) {
    if (!validId(id)) throw new TypeError('Invalid session identifier.');
  }

  return {
    get persistent() { return metadataPersistent; },
    get recordingPersistent() { return recordingPersistent; },
    get lastError() { return metadataError || recordingError; },
    async getStudentAttempt(id) {
      checkId(id);
      const data = await request('/api/student-attempts/' + id, {missingOkay:true});
      if (!data) return null;
      if (!canonical(data.session) || data.session.id !== id) throw serviceError('The saved placement conversation could not be verified.');
      return data.session;
    },
    list() {
      return metadata(async () => {
        const data = await request('/api/sessions');
        if (!Array.isArray(data?.sessions) || data.sessions.length > 500 || !data.sessions.every(canonical)
          || new Set(data.sessions.map(session => session.id)).size !== data.sessions.length) {
          throw serviceError('The local service returned invalid sessions. Refresh after checking the local server.');
        }
        return data.sessions;
      });
    },
    save(session) {
      return metadata(async () => {
        if (!validateSession(session) || !validId(session.id)
          || (session.revision !== undefined && !validRevision(session.revision))) {
          throw new TypeError('Invalid session: changes were not sent to the local service.');
        }
        const data = await request(`/api/${student?'student-attempts':'sessions'}/${session.id}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(session),
        });
        if (!canonical(data?.session) || data.session.id !== session.id
          || data.session.revision !== (session.revision ?? 0) + 1) {
          throw serviceError('The local service returned an invalid saved session. Refresh to check whether your changes were saved.');
        }
        return { persistent: true, session: data.session };
      });
    },
    remove(id, revision) {
      return metadata(async () => {
        checkId(id);
        if (revision !== undefined && !validRevision(revision)) throw new TypeError('Invalid session revision.');
        const suffix = revision === undefined ? '' : `?revision=${revision}`;
        const data = await request(`/api/sessions/${id}${suffix}`, { method: 'DELETE' });
        if (data?.deleted !== true) throw serviceError('The local service returned an unexpected deletion reply. Refresh to check whether this session was deleted.');
        temporaryRecordings.delete(id);
        return { persistent: true };
      });
    },
    async saveRecording(id, blob) {
      checkId(id);
      if (!(blob instanceof Blob) || !blob.size || !mediaType(blob.type)) throw new TypeError('Invalid or empty recording: nothing was uploaded.');
      temporaryRecordings.set(id, blob);
      try {
        if (blob.size > MAX_RECORDING_BYTES) throw new Error('This recording exceeds the 100 MB local-saving limit.');
        const data = await request(`/api/recordings/${id}`, {
          method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob, recording: true,
        });
        if (data?.saved !== true) throw serviceError('The local service returned an unexpected recording reply.');
        temporaryRecordings.delete(id);
        recordingPersistent = true;
        recordingError = '';
        return { persistent: true };
      } catch (error) {
        recordingPersistent = false;
        recordingError = `${error.message} The recording is available only while this page stays open. Download it now before closing.`;
        return { persistent: false };
      }
    },
    async getRecording(id) {
      checkId(id);
      if (temporaryRecordings.has(id)) return temporaryRecordings.get(id);
      try {
        const blob = await request(`/api/recordings/${id}`, { recording: true, missingOkay: true });
        recordingPersistent = true;
        return blob;
      } catch (error) {
        recordingPersistent = false;
        recordingError = error.message;
        throw error;
      }
    },
  };
}
