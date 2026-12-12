const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const failure = (message, code = 'RECOVERY_SERVICE_FAILED', status = 0) => Object.assign(new Error(message), { code, status });

/** The recovery API is local-only. Acknowledgements are checked before use. */
export function createRecoveryRepository({ fetch: requestFetch = globalThis.fetch, baseUrl = '', timeoutMs = 10000 } = {}) {
  let base = '';
  if (baseUrl) {
    const url = new URL(baseUrl);
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new TypeError('Recovery service must use a local loopback address.');
    base = url.origin;
  }
  const path = (...ids) => {
    if (!ids.every(validId)) throw failure('Invalid recovery identifier.', 'RECOVERY_INVALID');
    const [sid, aid, segmentId] = ids;
    return `/api/recovery/${sid}${aid ? `/${aid}` : ''}${segmentId ? `/segments/${segmentId}` : ''}`;
  };
  async function request(route, { method = 'GET', body, headers = {}, binary = false } = {}) {
    const controller = new AbortController();
    let timer;
    try {
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(failure('The local recovery service timed out. Browser recovery data has been kept.')); }, timeoutMs); });
      const response = await Promise.race([requestFetch(base + route, { method, body, headers, signal: controller.signal, credentials: 'same-origin', redirect: 'error', cache: 'no-store' }), timeout]);
      if (!response.ok) {
        let detail; try { detail = await response.json(); } catch {}
        throw failure(typeof detail?.error === 'string' ? detail.error : `The local recovery service returned ${response.status}. Browser recovery data has been kept.`, 'RECOVERY_SERVICE_FAILED', response.status);
      }
      return binary ? await response.blob() : await response.json();
    } catch (error) {
      if (error.code?.startsWith?.('RECOVERY_')) throw error;
      throw failure('The local recovery service is unavailable. Browser recovery data has been kept.');
    } finally { clearTimeout(timer); }
  }
  const json = body => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return {
    async begin(sessionId, details) {
      const data = await request(path(sessionId), { method: 'POST', ...json(details) });
      if (data.attempt?.attemptId !== details.attemptId || data.attempt?.sessionId !== sessionId || data.attempt?.sessionCreatedAt !== details.sessionCreatedAt) throw failure('Recovery begin acknowledgement did not match the requested attempt.');
      return data.attempt;
    },
    async manifest(sessionId) { const data = await request(path(sessionId)); return data.attempt || null; },
    async openSegment(sessionId, attemptId, segment) {
      const data = await request(path(sessionId, attemptId, segment.id), { method: 'PUT', ...json({ mimeType: segment.mimeType, startOffsetMs: segment.startOffsetMs }) });
      if (data.segment?.id !== segment.id || data.segment?.mimeType !== segment.mimeType || data.segment?.startOffsetMs !== segment.startOffsetMs) throw failure('Recovery segment acknowledgement did not match.');
      return data.segment;
    },
    async putChunk(sessionId, attemptId, segmentId, { blob, index, mimeType, sha256, endOffsetMs }) {
      if (!(blob instanceof Blob) || !Number.isSafeInteger(index) || index < 0 || !/^[a-f0-9]{64}$/.test(sha256)) throw failure('Invalid recording chunk.', 'RECOVERY_INVALID');
      const data = await request(`${path(sessionId, attemptId, segmentId)}/chunks/${index}`, { method: 'PUT', body: blob, headers: { 'Content-Type': mimeType, 'X-Chunk-SHA256': sha256, 'X-Chunk-End-Ms': String(endOffsetMs) } });
      if (data.saved !== true || data.index !== index || data.size !== blob.size || data.sha256 !== sha256) throw failure('Chunk acknowledgement did not match its index, size, and SHA-256 hash.');
      return data;
    },
    async seal(sessionId, attemptId, segmentId, details) {
      const data = await request(`${path(sessionId, attemptId, segmentId)}/seal`, { method: 'POST', ...json(details) });
      if (data.segment?.id !== segmentId || data.segment?.state !== 'sealed' || data.segment?.chunkCount !== details.chunkCount || data.segment?.endOffsetMs !== details.endOffsetMs || data.segment?.partial !== details.partial) throw failure('Sealed segment acknowledgement did not match the completed clip.');
      return data.segment;
    },
    getSegment(sessionId, attemptId, segmentId) { return request(`${path(sessionId, attemptId, segmentId)}/media`, { binary: true }); },
    discard(sessionId, attemptId) { path(sessionId, attemptId); return request(`${path(sessionId)}?attemptId=${encodeURIComponent(attemptId)}`, { method: 'DELETE' }); },
    async getSession(sessionId) { path(sessionId); const data = await request('/api/sessions'); if (!Array.isArray(data.sessions)) throw failure('The local session response was invalid.'); return data.sessions.find(session => session.id === sessionId) || null; }
  };
}
