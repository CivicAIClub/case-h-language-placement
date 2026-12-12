import { createRecoveryJournal } from './recovery-journal.js';
import { createRecoveryRepository } from './recovery-repository.js';
import { activeRecordingMs, conversationLimitMs, recordingLimitMs, validCheckpointTime } from './recording-time.js';

const MAX_PART = 8 * 1024 * 1024;
const copy = value => structuredClone(value);
const error = (message, code = 'RECOVERY_FAILED') => Object.assign(new Error(message), { code });
const stable = value => JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left.localeCompare(right))) : item);
function requireCaptureQuestion(session) {
  const prompt = session?.currentPrompt;
  if (session?.complete !== false || !prompt || typeof prompt !== 'object' || Array.isArray(prompt)
    || typeof prompt.id !== 'string' || !prompt.id.trim() || typeof prompt.es !== 'string' || !prompt.es.trim()) {
    throw error('The saved checkpoint is complete or has no current question. Recover clips without resuming.', 'RECOVERY_BLOCKED');
  }
}

/** Durable local capture first, independently retryable local-service replication. */
export function createRecordingRecovery(options = {}) {
  const journal = options.journal || createRecoveryJournal(options);
  const service = options.service || createRecoveryRepository(options);
  const onProgress = options.onProgress || (() => {}), onError = options.onError || (() => {});
  const idFactory = options.idFactory || (prefix => `${prefix}-${crypto.randomUUID()}`);
  const now = options.now || Date.now, heartbeatMs = options.heartbeatMs ?? 5000;
  let activeId = null, segmentId = null, capturing = false, heartbeat = null;
  let localTail = Promise.resolve(), syncTail = Promise.resolve(), syncWanted = false, syncing = false;
  const volatile = new Map();

  function report(cause, fatal) {
    const issue = cause instanceof Error ? cause : error(String(cause));
    issue.fatal = fatal;
    if (!fatal) issue.code = 'RECOVERY_SYNC_PENDING';
    try { onError(issue); } catch {}
    return issue;
  }
  const local = action => {
    const result = localTail.then(action); localTail = result.catch(() => {}); return result;
  };
  function checkpointValue(session, checkpoint = {}) {
    const cp = copy({ ...checkpoint, session: checkpoint.session || session });
    if (!cp.session || cp.session.id !== session.id || cp.session.createdAt !== session.createdAt
      || !Number.isSafeInteger(cp.session.revision) || cp.session.revision < 1) throw error('A saved matching session is required for recovery.', 'RECOVERY_INVALID');
    cp.baseRevision = cp.session.revision;
    cp.draft = typeof cp.draft === 'string' ? cp.draft : '';
    cp.sampleId ??= null;
    cp.elapsedMs ??= 0; cp.questionStartedMs ??= 0; cp.conditions ??= {};
    if (!validCheckpointTime(cp) || recordingLimitMs(session) !== recordingLimitMs(cp.session)) {
      throw error('Recovery checkpoint times are invalid.', 'RECOVERY_INVALID');
    }
    return cp;
  }
  const newSegment = start => ({ id: idFactory('clip'), mimeType: '', startOffsetMs: start, endOffsetMs: start, partial: false, state: 'open', chunkCount: 0, uploadedCount: 0, serviceSealed: false });
  function withBuffers(draft) {
    if (!draft) return null;
    const result = copy(draft);
    for (const segment of result.segments) segment.bufferedBytes = (volatile.get(draft.id) || [])
      .filter(item => item.segmentId === segment.id).reduce((sum, item) => sum + item.blob.size - item.cursor, 0);
    return result;
  }
  function summary(draft) {
    const segments = withBuffers(draft).segments.map(segment => ({ ...segment, persistent: Boolean(segment.serviceSealed) }));
    const playable = segments.filter(segment => segment.chunkCount > 0);
    const pending = (volatile.get(draft.id) || []).reduce((sum, item) => sum + Math.ceil((item.blob.size - item.cursor) / MAX_PART), 0);
    return { id: draft.id, attemptId: draft.attemptId, checkpoint: copy(draft.checkpoint), segments,
      persistent: playable.length > 0 && !pending && playable.every(segment => segment.serviceSealed),
      lastDurableMs: draft.lastDurableMs, pendingChunks: pending + segments.reduce((sum, segment) => sum + segment.chunkCount - (segment.uploadedCount || 0), 0), totalBytes: draft.totalBytes };
  }
  async function progress(id) { const draft = await journal.get(id); if (!draft) return null; const result = summary(draft); try { onProgress(result); } catch {} return result; }
  function own(id) {
    activeId = id; clearInterval(heartbeat); heartbeat = null;
    if (heartbeatMs > 0) {
      heartbeat = setInterval(() => journal.heartbeat(id).catch(cause => { clearInterval(heartbeat); heartbeat = null; report(cause, true); }), heartbeatMs);
      heartbeat.unref?.();
    }
  }
  async function hash(blob) {
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }
  async function verifyArchivedBytes(id, attemptId, clip) {
    if (!service.archiveSegment) {
      // Repeating the same seal verifies the stored bytes on the local service
      // without transferring the recording back into the browser.
      const {chunkCount, endOffsetMs, partial} = clip;
      await service.seal(id, attemptId, clip.id, {chunkCount, endOffsetMs, partial});
      return;
    }
    const blob = await service.getSegment(id, attemptId, clip.id);
    if (!(blob instanceof Blob) || !blob.size) throw error('The saved browser clip is missing. Retry to restore it from the recovery copy.');
    let offset = 0;
    for (const chunk of clip.chunks) {
      const part = blob.slice(offset, offset + chunk.size);
      if (part.size !== chunk.size || await hash(part) !== chunk.sha256) {
        throw error('The saved browser clip failed verification. Retry to restore it from the recovery copy.');
      }
      offset += chunk.size;
    }
    if (offset !== blob.size) throw error('The saved browser clip has an unexpected length. The recovery copy was kept.');
  }
  async function drain(id) {
    const queue = volatile.get(id) || [];
    while (queue.length) {
      const item = queue[0];
      while (item.cursor < item.blob.size) {
        const draft = await journal.get(id), segment = draft?.segments.find(segment => segment.id === item.segmentId);
        if (!segment) throw error('The recording segment is no longer available.');
        const part = item.blob.slice(item.cursor, item.cursor + MAX_PART, item.mimeType);
        // A byte prefix has no reliable duration. Only the final slice of a
        // recorder event can advance the event's durable time checkpoint.
        const endOffsetMs = item.cursor + part.size === item.blob.size ? item.endOffsetMs : segment.endOffsetMs;
        await journal.appendChunk(id, segment.id, { blob: part, index: segment.chunkCount, mimeType: item.mimeType, endOffsetMs, sha256: await hash(part) });
        item.cursor += part.size;
      }
      queue.shift();
    }
    volatile.delete(id);
  }
  async function sync(id) {
    let draft = await journal.get(id); if (!draft) return;
    if (service.archiveSegment) {
      // The public site already has durable chunks in the browser journal. Transfer a
      // completed clip to its permanent browser archive before releasing that journal.
      const sealed = draft.segments.filter(segment => segment.state === 'sealed' && segment.chunkCount);
      if (sealed.length) {
        const manifest = await service.manifest(id);
        for (const segment of sealed) {
          const archived = manifest?.attemptId === draft.attemptId && manifest.segments.find(clip => clip.id === segment.id);
          if (segment.serviceSealed && archived?.chunkCount === segment.chunkCount) continue;
          await service.archiveSegment(draft, segment, await journal.getChunks(id, segment.id));
          await journal.update(id, record => {
            const saved = record.segments.find(clip => clip.id === segment.id);
            saved.uploadedCount = segment.chunkCount;
            saved.serviceSealed = true;
            return record;
          });
        }
      }
      return progress(id);
    }
    const remoteAttempt = await service.begin(id, { attemptId: draft.attemptId, sessionCreatedAt: draft.sessionCreatedAt });
    for (const original of draft.segments) {
      draft = await journal.get(id);
      let segment = draft.segments.find(segment => segment.id === original.id);
      if (!segment.chunkCount) continue;
      const chunks = await journal.getChunks(id, segment.id);
      const remote = remoteAttempt.segments?.find(item => item.id === segment.id);
      const remoteChunks = remote?.chunks || [];
      if (remote && (remote.mimeType !== segment.mimeType || remote.startOffsetMs !== segment.startOffsetMs
        || remoteChunks.length > chunks.length || remoteChunks.some((item, index) => item.index !== index
          || item.sha256 !== chunks[index]?.sha256 || item.size !== chunks[index]?.blob.size || item.endOffsetMs !== chunks[index]?.endOffsetMs))) {
        throw error('The service recording manifest differs from this browser journal. Both copies were preserved.', 'RECOVERY_SERVICE_FAILED');
      }
      const serviceSealed = remote?.state === 'sealed' && remoteChunks.length === chunks.length
        && remote.endOffsetMs === segment.endOffsetMs && remote.partial === segment.partial && segment.state === 'sealed';
      if (remote?.state === 'sealed' && !serviceSealed) throw error('The service sealed a different recording boundary. Browser recovery was preserved.', 'RECOVERY_SERVICE_FAILED');
      await journal.update(id, record => { const target = record.segments.find(s => s.id === segment.id); target.uploadedCount = remoteChunks.length; target.serviceSealed = serviceSealed; return record; });
      segment.uploadedCount = remoteChunks.length;
      if (serviceSealed) continue;
      await service.openSegment(id, draft.attemptId, segment);
      for (const chunk of chunks) {
        if (chunk.index < (segment.uploadedCount || 0)) continue;
        await service.putChunk(id, draft.attemptId, segment.id, chunk);
        await journal.update(id, record => { const target = record.segments.find(s => s.id === segment.id); target.uploadedCount = Math.max(target.uploadedCount || 0, chunk.index + 1); return record; });
        segment.uploadedCount = chunk.index + 1;
      }
      draft = await journal.get(id); segment = draft.segments.find(s => s.id === segment.id);
      if (segment.state === 'sealed' && segment.uploadedCount === segment.chunkCount) {
        await service.seal(id, draft.attemptId, segment.id, { chunkCount: segment.chunkCount, endOffsetMs: segment.endOffsetMs, partial: segment.partial });
        await journal.update(id, record => { record.segments.find(s => s.id === segment.id).serviceSealed = true; return record; });
      } else if (segment.state !== 'sealed') break; // The service accepts one open clip at a time.
    }
    return progress(id);
  }
  function scheduleSync(id) {
    syncWanted = true;
    if (syncing) return syncTail;
    syncing = true;
    syncTail = (async () => {
      try {
        while (syncWanted) {
          syncWanted = false;
          try { await sync(id); } catch (cause) {
            // A service outage is retryable while recording; losing the local
            // journal or its lease must stop capture even when noticed by sync.
            report(cause, Boolean(cause.code?.startsWith?.('RECOVERY_') && cause.code !== 'RECOVERY_SERVICE_FAILED'));
          }
        }
      } finally { syncing = false; }
    })();
    return syncTail;
  }
  async function sealOpen(id, partial) {
    return journal.update(id, draft => {
      for (const segment of draft.segments.filter(segment => segment.state === 'open')) {
        const buffered = (volatile.get(id) || []).some(item => item.segmentId === segment.id);
        segment.partial = Boolean(partial || buffered || segment.sealRequested);
        segment.sealRequested = true;
        if (!buffered) segment.state = 'sealed';
      }
      return draft;
    });
  }

  return {
    async begin(session, checkpoint) {
      if (capturing) throw error('Finish the current capture before beginning another.');
      if (session?.complete) throw error('A completed session cannot begin recording recovery.');
      requireCaptureQuestion(session);
      await localTail; await syncTail;
      if (activeId) { clearInterval(heartbeat); heartbeat = null; await journal.release(activeId); activeId = null; }
      const cp = checkpointValue(session, checkpoint), segment = newSegment(cp.elapsedMs);
      requireCaptureQuestion(cp.session);
      try {
        await journal.create({ id: session.id, attemptId: idFactory('attempt'), sessionCreatedAt: session.createdAt, createdAt: new Date(now()).toISOString(), checkpoint: cp, segments: [segment], totalBytes: 0, lastDurableMs: 0 });
        own(session.id); segmentId = segment.id; capturing = true; scheduleSync(session.id);
        return await progress(session.id);
      } catch (cause) { throw report(cause, true); }
    },
    async resume(draftOrId, serverSession, checkpoint) {
      if (capturing) throw error('Finish the current capture before resuming another.');
      await localTail; await syncTail;
      const id = typeof draftOrId === 'string' ? draftOrId : draftOrId?.id;
      let draft = await journal.get(id);
      if (!draft) throw error('This recovery draft no longer exists.', 'RECOVERY_BLOCKED');
      if (!serverSession) throw error('The parent session was deleted or is unavailable; recover clips without resuming.', 'RECOVERY_BLOCKED');
      if (serverSession.id !== draft.id || serverSession.createdAt !== draft.sessionCreatedAt) throw error('The session identity no longer matches; this checkpoint cannot resume.', 'RECOVERY_BLOCKED');
      if (serverSession.complete) throw error('The session is already complete; recover clips without resuming.', 'RECOVERY_BLOCKED');
      requireCaptureQuestion(serverSession);
      requireCaptureQuestion(draft.checkpoint.session);
      if (serverSession.revision !== draft.checkpoint.baseRevision) throw error('The server session changed after this checkpoint; it cannot resume.', 'RECOVERY_BLOCKED');
      if (activeId && activeId !== id) await journal.release(activeId);
      await journal.claim(id); own(id);
      try {
        draft = await journal.get(id);
        if (!draft || serverSession.id !== draft.id || serverSession.createdAt !== draft.sessionCreatedAt || serverSession.revision !== draft.checkpoint.baseRevision) {
          throw error('The checkpoint changed while its recovery lease was being acquired; refresh before resuming.', 'RECOVERY_BLOCKED');
        }
        const cp = checkpoint ? checkpointValue(serverSession, checkpoint) : copy(draft.checkpoint);
        if (checkpoint && stable(cp) !== stable(draft.checkpoint)) throw error('The proposed resume checkpoint differs from the current saved draft. Refresh before resuming.', 'RECOVERY_BLOCKED');
        requireCaptureQuestion(cp.session);
        if (cp.baseRevision !== draft.checkpoint.baseRevision || !validCheckpointTime(cp)
          || recordingLimitMs(cp.session) !== recordingLimitMs(serverSession)) {
          throw error('The resume checkpoint does not match the durable recording.', 'RECOVERY_BLOCKED');
        }
        await local(() => drain(id));
        const durable = await journal.get(id);
        const elapsed = activeRecordingMs(cp, durable.lastDurableMs);
        if (!Number.isFinite(elapsed)) throw error('The durable recording time is invalid. Recover clips without resuming.', 'RECOVERY_BLOCKED');
        // A final chunk can outlive the last timed checkpoint. Preserve the
        // exact question and unsent draft while never restarting before media
        // already committed, including retry-buffer bytes just drained above.
        cp.elapsedMs = Math.max(cp.elapsedMs, durable.lastDurableMs);
        if (elapsed >= conversationLimitMs(cp.session)) throw error('The conversation time limit has been reached. Recover clips without resuming.', 'RECOVERY_BLOCKED');
        await sealOpen(id, true);
        const segment = newSegment(cp.elapsedMs);
        await journal.update(id, record => { record.checkpoint = cp; record.segments.push(segment); return record; });
        segmentId = segment.id; capturing = true; scheduleSync(id); return await progress(id);
      } catch (cause) {
        clearInterval(heartbeat); heartbeat = null; capturing = false; segmentId = null; activeId = null;
        await journal.release(id).catch(() => {});
        throw cause;
      }
    },
    onChunk(event) {
      if (!capturing || !activeId || !segmentId) return Promise.reject(error('No recovery capture is active.'));
      const id = activeId, targetSegment = segmentId;
      return local(async () => {
        try {
          if (!(event.blob instanceof Blob) || event.blob.size === 0) return progress(id);
          const draft = await journal.get(id), segment = draft.segments.find(s => s.id === targetSegment);
          if (!Number.isFinite(event.elapsedMs) || event.elapsedMs < 0) throw error('The recorder supplied an invalid time offset.');
          const endOffsetMs = Math.min(recordingLimitMs(draft.checkpoint.session), Math.max(segment.endOffsetMs, segment.startOffsetMs + Math.round(event.elapsedMs)));
          const queue = volatile.get(id) || []; queue.push({ blob: event.blob, mimeType: event.mimeType || event.blob.type, segmentId: targetSegment, endOffsetMs, cursor: 0 }); volatile.set(id, queue);
          await drain(id); scheduleSync(id); return await progress(id);
        } catch (cause) { throw report(cause, true); }
      });
    },
    checkpoint(checkpoint) {
      if (!activeId) return Promise.reject(error('No recovery journal is active.'));
      const id = activeId;
      return local(async () => {
        try { const draft = await journal.get(id), cp = checkpointValue(draft.checkpoint.session, checkpoint);
          if (cp.elapsedMs < draft.lastDurableMs) cp.elapsedMs = draft.lastDurableMs;
          await journal.update(id, record => { record.checkpoint = cp; return record; }); return progress(id);
        } catch (cause) { throw report(cause, true); }
      });
    },
    async finish({ partial = false } = {}) {
      if (!activeId) return null;
      const id = activeId; await localTail; capturing = false;
      try { await local(() => drain(id)); } catch (cause) { report(cause, true); partial = true; }
      await sealOpen(id, partial); segmentId = null; await scheduleSync(id); return progress(id);
    },
    async retry(id) {
      if (capturing) throw error('Stop capture before retrying a recovered recording.');
      await syncTail; if (activeId && activeId !== id) await journal.release(activeId); await journal.claim(id); own(id);
      try {
        await local(() => drain(id));
        await sealOpen(id, true);
        // An archive entry may outlive its blob. An explicit retry must be
        // able to replace missing bytes even if the metadata still matches.
        if (service.archiveSegment) await journal.update(id, record => {
          for (const segment of record.segments) {
            segment.serviceSealed = false;
            segment.uploadedCount = 0;
          }
          return record;
        });
        await scheduleSync(id);
        return await progress(id);
      }
      catch (cause) { throw report(cause, true); }
    },
    list: async () => (await journal.list()).map(withBuffers), get: async id => withBuffers(await journal.get(id)),
    async prepareDiscard(id) {
      if (capturing) throw error('Stop recording before preparing to discard recovery.');
      await localTail; await syncTail;
      if (activeId && activeId !== id) await journal.release(activeId);
      await journal.claim(id); own(id);
      return withBuffers(await journal.get(id));
    },
    async discard(id) {
      if (capturing && activeId === id) throw error('Stop recording before discarding recovery.');
      await syncTail; await localTail; await journal.claim(id); await journal.remove(id); volatile.delete(id);
      if (activeId === id) { clearInterval(heartbeat); heartbeat = null; activeId = null; segmentId = null; }
      return { discarded: true };
    },
    async confirmCommitted(id, committedSession) {
      if (capturing) throw error('Finish recording before confirming final metadata.');
      await syncTail; const draft = await journal.get(id); if (!draft) return { removed: true };
      const result = summary(draft), session = await service.getSession(id);
      if (!result.persistent || result.pendingChunks) throw error('Recording segments are not all durable on the local service.');
      if (!session?.complete || session.hasRecording === false || session.recordingPersistent === false
        || session.id !== id || session.createdAt !== draft.sessionCreatedAt || !Number.isSafeInteger(session.revision)
        || session.revision < Math.max(draft.checkpoint.baseRevision, committedSession?.revision || 0)) throw error('Confirmed final complete session metadata is required before removing recovery.');
      const ids = new Set((session.recordingSegments || []).map(segment => segment.id));
      if (session.recordingAttemptId !== draft.attemptId || draft.segments.some(segment => segment.chunkCount > 0 && !ids.has(segment.id))) throw error('Final session metadata does not reference every recording attempt segment.');
      const manifest = await service.manifest(id);
      if (manifest?.attemptId !== draft.attemptId || manifest.sessionCreatedAt !== draft.sessionCreatedAt) throw error('The service recording attempt could not be reconfirmed; browser recovery was kept.');
      for (const segment of draft.segments.filter(segment => segment.chunkCount > 0)) {
        const remote = manifest.segments?.find(item => item.id === segment.id), chunks = await journal.getChunks(id, segment.id);
        if (!remote || remote.state !== 'sealed' || remote.chunkCount !== chunks.length || remote.mimeType !== segment.mimeType
          || remote.startOffsetMs !== segment.startOffsetMs || remote.endOffsetMs !== segment.endOffsetMs || remote.partial !== segment.partial
          || remote.chunks?.length !== chunks.length || remote.chunks.some((item, index) => item.index !== index
            || item.sha256 !== chunks[index]?.sha256 || item.size !== chunks[index]?.blob.size || item.endOffsetMs !== chunks[index]?.endOffsetMs)) {
          throw error('A durable service clip could not be reconfirmed; browser recovery was kept.');
        }
        await verifyArchivedBytes(id, draft.attemptId, remote);
      }
      const claimed = await journal.claim(id);
      if (claimed.attemptId !== draft.attemptId || claimed.totalBytes !== draft.totalBytes
        || stable(claimed.checkpoint) !== stable(draft.checkpoint) || stable(claimed.segments) !== stable(draft.segments)) {
        if (activeId !== id) await journal.release(id);
        throw error('The recording changed during confirmation. The newer recovery copy was kept.');
      }
      await journal.remove(id); volatile.delete(id);
      if (activeId === id) { clearInterval(heartbeat); heartbeat = null; activeId = null; segmentId = null; }
      return { removed: true };
    },
    async release() {
      clearInterval(heartbeat); heartbeat = null; await localTail; await syncTail;
      if (activeId) await journal.release(activeId);
      activeId = null; segmentId = null; capturing = false;
    },
    async getLocalSegment(id, selectedSegmentId) {
      return local(async () => {
        const draft = await journal.get(id), segment = draft?.segments.find(segment => segment.id === selectedSegmentId);
        if (!segment) throw error('The local recording segment is unavailable.');
        const chunks = await journal.getChunks(id, selectedSegmentId);
        const buffered = (volatile.get(id) || []).filter(item => item.segmentId === selectedSegmentId);
        const parts = [...chunks.map(chunk => chunk.blob), ...buffered.map(item => item.blob.slice(item.cursor))];
        if (!parts.length) return null;
        return new Blob(parts, { type: segment.mimeType || buffered[0]?.mimeType });
      });
    }
  };
}
