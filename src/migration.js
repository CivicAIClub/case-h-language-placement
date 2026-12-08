// Explicit, repeatable copying from this browser into this computer's local queue.
// Browser originals are read only. A pending recording can be retried independently
// of metadata, so retries never replace a teacher's later notes or decisions.
const clone = value => structuredClone(value);
const isMedia = blob => blob instanceof Blob && blob.size > 0 && /^(audio|video)\//i.test(blob.type);

async function targetId(scope, sourceId) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${scope}|${sourceId}`));
  const hex = Array.from(new Uint8Array(digest)).slice(0, 16).map(n => n.toString(16).padStart(2, '0')).join('');
  return `browser-${hex}`;
}

async function saveCanonical(repository, session) {
  const result = await repository.save(session);
  if (result?.persistent !== true || !result.session || result.session.id !== session.id) {
    throw new Error('The local service did not confirm that the copied session was saved.');
  }
  return result.session;
}

function copiedSession(original, id, scope, normalizeSession) {
  const session = normalizeSession(clone(original));
  session.id = id;
  session.revision = 0;
  session.legacyId = original.id;
  session.hasRecording = false;
  session.recordingPersistent = false;
  session.migration = {
    sourceId: original.id,
    sourceScope: scope,
    recordingExpected: original.hasRecording === true,
    recordingCopied: false,
  };
  const turnIds = new Map();
  session.turns = session.turns.map((turn, i) => {
    const nextId = `${id}-t${i + 1}`;
    turnIds.set(turn.id, nextId);
    return { ...turn, id: nextId };
  });
  session.review.marks = Object.fromEntries(Object.entries(session.review.marks || {}).map(([key, value]) => [turnIds.get(key) || key, value]));
  return session;
}

/**
 * Returns counts for new metadata, existing metadata, completed video copies and
 * still-pending videos. Only metadata creation failures reject the whole call;
 * media failures (including its final metadata conflict) stay retryable.
 */
export async function migrateBrowserSessions({ browserRepository, serverRepository, normalizeSession, scope = '/' } = {}) {
  if (!browserRepository || !serverRepository || typeof normalizeSession !== 'function') {
    throw new TypeError('Browser and local repositories and a session normalizer are required.');
  }
  if (typeof scope !== 'string') throw new TypeError('The browser path scope must be text.');
  // Match storage.js: an explicit index.html and its directory use one store.
  scope = scope.replace(/\/index\.html$/, '/');
  const originals = await browserRepository.list();
  const existing = await serverRepository.list();
  if (!Array.isArray(originals) || !Array.isArray(existing)) throw new TypeError('The repositories returned invalid session lists.');
  const targets = new Map(existing.map(session => [session.id, session]));
  const counts = { copied: 0, skipped: 0, mediaCopied: 0, mediaPending: 0 };

  for (const original of originals) {
    const id = await targetId(scope, original.id);
    let target = targets.get(id);
    if (target) {
      counts.skipped++;
    } else {
      target = await saveCanonical(serverRepository, copiedSession(original, id, scope, normalizeSession));
      targets.set(id, target);
      counts.copied++;
    }

    const expected = original.hasRecording === true || target.migration?.recordingExpected === true;
    if (!expected || (target.hasRecording === true && target.recordingPersistent === true)) continue;

    try {
      // A previous upload may have succeeded before its metadata write conflicted.
      // Adapter getRecording can also return temporary memory, so even an existing
      // Blob must receive a durable save confirmation before setting hasRecording.
      let blob = null;
      try { blob = await serverRepository.getRecording(id); } catch { /* Try the browser original next. */ }
      if (!isMedia(blob)) blob = await browserRepository.getRecording(original.id);
      if (!isMedia(blob)) { counts.mediaPending++; continue; }
      const mediaResult = await serverRepository.saveRecording(id, blob);
      if (mediaResult?.persistent !== true) { counts.mediaPending++; continue; }

      const completed = clone(target);
      completed.hasRecording = true;
      completed.recordingPersistent = true;
      completed.recordingType = blob.type;
      completed.migration = {
        ...(completed.migration || {}), sourceId: original.id, sourceScope: scope,
        recordingExpected: true, recordingCopied: true,
      };
      target = await saveCanonical(serverRepository, completed);
      targets.set(id, target);
      counts.mediaCopied++;
    } catch {
      // Keep the original and the existing target discoverable. A later call
      // reloads its revision and resumes the video without replacing teacher work.
      counts.mediaPending++;
    }
  }
  return counts;
}
