import { constants } from 'node:fs';
import { mkdir, open, rename, unlink, copyFile, readdir, lstat, rm } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { validateSession } from './src/storage.js';
import { normalizeSession } from './src/domain.js';
import { reviewSessionWrite } from './src/session-write.js';
import { studentSnapshot } from './src/student-attempt.js';
import { createRecordingStore } from './recording-store.mjs';

export const MAX_RECORDING_BYTES = 100 * 1024 * 1024;
export const MAX_SESSION_BYTES = 1024 * 1024;
const MAX_ENVELOPE_BYTES = 32 * 1024 * 1024;
const MAX_SESSIONS = 500;
const MAGIC = Buffer.from('CHREC01\n');
const queues = new Map();
const backedUp = new Map();

export function validSessionId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
}

export function validRecordingMime(value) {
  return typeof value === 'string' && value.length <= 200 &&
    /^(?:video\/(?:webm|mp4|ogg)|audio\/(?:webm|mp4|ogg|wav|x-wav|mpeg))(?:\s*;\s*codecs=(?:[a-z0-9.,_-]+|"[a-z0-9.,_ -]+"))?$/i.test(value);
}

function failure(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}
const clone = value => JSON.parse(JSON.stringify(value));
function conflict() {
  return failure(409, 'REVISION_CONFLICT', 'This session was changed in another browser or tab. Refresh the queue before saving or deleting it again.');
}

// All stores for a directory share one queue in this server process. Every task
// reads the current disk state, so a second repository does not cache old data.
function serialized(directory, action) {
  const previous = queues.get(directory) || Promise.resolve();
  const task = previous.catch(() => {}).then(action);
  const tail = task.catch(() => {});
  queues.set(directory, tail);
  tail.finally(() => { if (queues.get(directory) === tail) queues.delete(directory); });
  return task;
}

async function readBounded(filename, maximum) {
  let handle;
  try {
    handle = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maximum) throw failure(503, 'INVALID_LOCAL_FILE', 'The saved local file has an invalid size or format.');
    return { bytes: await handle.readFile(), stat };
  } finally { await handle?.close(); }
}

async function atomicWrite(filename, contents) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  let handle;
  try {
    handle = await open(temporary, 'wx', 0o600);
    await handle.writeFile(contents);
    await handle.sync();
    await handle.close();
    handle = null;
    await rename(temporary, filename);
  } finally {
    await handle?.close();
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

/** Local demo storage only: this is not an authenticated school service. */
export function createLocalStore({ dataDir } = {}) {
  if (typeof dataDir !== 'string' || !dataDir) throw new TypeError('A local data directory is required.');
  const directory = path.resolve(dataDir);
  const sessionFile = path.join(directory, 'sessions.json');
  const recordingsDirectory = path.join(directory, 'recordings');
  const recoveryDirectory = path.join(directory, 'recovery');
  // The filesystem may ignore case even though session identifiers do not.
  const recordingName = id => `${createHash('sha256').update(id).digest('hex')}.recording`;
  const recordingFile = id => path.join(recordingsDirectory, recordingName(id));
  const recovery = createRecordingStore({directory:recoveryDirectory,readSessions,atomicWrite,readBounded,validSessionId,validRecordingMime});

  async function initialize() {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await mkdir(recordingsDirectory, { recursive: true, mode: 0o700 });
    await mkdir(recoveryDirectory, { recursive: true, mode: 0o700 });
  }
  function run(action) {
    return serialized(directory, async () => {
      try { await initialize(); await recoverDeletions(); return await action(); }
      catch (error) {
        if (error.status) throw error;
        throw failure(503, 'LOCAL_STORAGE_UNAVAILABLE', 'The local service could not read or save its data. Existing files have been kept; check disk access and try again.');
      }
    });
  }
  async function damaged(stat) {
    const fingerprint = `${stat?.mtimeMs}:${stat?.size}`;
    if (backedUp.get(sessionFile) !== fingerprint) {
      const backup = path.join(directory, `sessions.corrupt-${Date.now()}-${randomUUID()}.json`);
      try {
        await copyFile(sessionFile, backup, constants.COPYFILE_EXCL);
        backedUp.set(sessionFile, fingerprint);
      } catch {
        throw failure(503, 'CORRUPT_SESSIONS', 'Saved sessions are damaged. The original file has been preserved, but a backup could not be created. Repair or restore it before saving.');
      }
    }
    throw failure(503, 'CORRUPT_SESSIONS', 'Saved sessions are damaged. The original file and a backup have been preserved. Repair or restore the file before saving; no sessions were overwritten.');
  }
  async function readSessions() {
    let stored;
    try { stored = await readBounded(sessionFile, MAX_ENVELOPE_BYTES); }
    catch (error) {
      if (error.code === 'ENOENT') return [];
      if (error.code === 'INVALID_LOCAL_FILE') return damaged();
      throw error;
    }
    try {
      const envelope = JSON.parse(stored.bytes.toString('utf8'));
      if (!envelope || Object.keys(envelope).sort().join(',') !== 'sessions,version' || envelope.version !== 1 ||
          !Array.isArray(envelope.sessions) || envelope.sessions.length > MAX_SESSIONS ||
          !envelope.sessions.every(session => validateSession(session) && validSessionId(session.id) &&
            Number.isSafeInteger(session.revision) && session.revision >= 1 &&
            Buffer.byteLength(JSON.stringify(session)) <= MAX_SESSION_BYTES) ||
          new Set(envelope.sessions.map(session => session.id)).size !== envelope.sessions.length) throw new Error('Invalid envelope');
      const sessions = envelope.sessions.map(session => normalizeSession(session));
      if (!sessions.every(validateSession)) throw new Error('Invalid normalized session');
      return sessions;
    } catch { return damaged(stored.stat); }
  }
  async function writeSessions(sessions) {
    const contents = JSON.stringify({ version: 1, sessions });
    if (Buffer.byteLength(contents) > MAX_ENVELOPE_BYTES) {
      throw failure(413, 'LOCAL_CAPACITY', 'The local session archive is full. Export needed reviews and remove old sessions before saving more.');
    }
    await atomicWrite(sessionFile, contents);
  }
  async function restoreStaged(staged, filename) {
    const existing = await lstat(filename).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (existing) throw failure(503, 'DELETION_RECOVERY_CONFLICT', 'Two recording copies need recovery. Both files have been preserved; repair local storage before saving.');
    await rename(staged, filename);
  }
  async function recoverDeletions() {
    const staged = [
      ...(await readdir(recordingsDirectory,{withFileTypes:true})).filter(entry=>/^[a-f0-9]{64}\.recording\.deleting$/.test(entry.name)).map(entry=>({entry,root:recordingsDirectory,isDirectory:false})),
      ...(await readdir(recoveryDirectory,{withFileTypes:true})).filter(entry=>/^[a-f0-9]{64}\.deleting$/.test(entry.name)).map(entry=>({entry,root:recoveryDirectory,isDirectory:true})),
    ];
    if (!staged.length) return;
    // Metadata is the commit record. Before its atomic replacement, restore the
    // staged media; after replacement, finish deletion. Never infer from timing.
    const active = new Set((await readSessions()).map(session => createHash('sha256').update(session.id).digest('hex')));
    for (const {entry,root,isDirectory} of staged) {
      if (isDirectory ? !entry.isDirectory() : !entry.isFile()) throw failure(503, 'DELETION_RECOVERY_FAILED', 'A recording deletion needs local recovery. Its files have been preserved.');
      const filename = entry.name.slice(0, -'.deleting'.length);
      const stagedPath = path.join(root, entry.name);
      if (active.has(filename.slice(0,64))) await restoreStaged(stagedPath,path.join(root,filename));
      else if(isDirectory) await rm(stagedPath,{recursive:true});
      else await unlink(stagedPath);
    }
  }
  async function readWholeRecording(id) {
    let bytes;
    try { ({ bytes } = await readBounded(recordingFile(id), MAX_RECORDING_BYTES + 512)); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    try {
      if (bytes.length < 13 || !bytes.subarray(0, 8).equals(MAGIC)) throw new Error('Invalid header');
      const headerSize = bytes.readUInt32BE(8);
      if (headerSize > 300 || headerSize < 1 || 12 + headerSize >= bytes.length) throw new Error('Invalid length');
      const header = JSON.parse(bytes.subarray(12, 12 + headerSize).toString('utf8'));
      const buffer = bytes.subarray(12 + headerSize);
      if (Object.keys(header).join(',') !== 'mimeType' || !validRecordingMime(header.mimeType) || buffer.length > MAX_RECORDING_BYTES) throw new Error('Invalid media');
      return { buffer, mimeType: header.mimeType };
    } catch { throw failure(503, 'INVALID_RECORDING', 'The saved recording is damaged and cannot be played. Its file has been preserved.'); }
  }

  function checkId(id) {
    if (!validSessionId(id)) throw failure(400, 'INVALID_ID', 'The session identifier is invalid.');
  }

  return {
    // These calls use the same queue and deletion recovery as session metadata.
    beginRecovery: (...args) => run(()=>recovery.beginRecovery(...args)),
    getRecovery: (...args) => run(()=>recovery.getRecovery(...args)),
    createSegment: (...args) => run(()=>recovery.createSegment(...args)),
    appendChunk: (...args) => run(()=>recovery.appendChunk(...args)),
    sealSegment: (...args) => run(()=>recovery.sealSegment(...args)),
    getSegmentMedia: (...args) => run(()=>recovery.getSegmentMedia(...args)),
    discardRecovery: (...args) => run(()=>recovery.discardRecovery(...args)),
    async list() {
      return run(async () => clone(await readSessions()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    },
    async getStudentAttempt(id) {
      checkId(id);
      return run(async () => studentSnapshot((await readSessions()).find(session => session.id === id)));
    },
    async save(input, {student = false} = {}) {
      if (!validateSession(input) || !validSessionId(input.id)) throw failure(400, 'INVALID_SESSION', 'The session is invalid; no changes were saved.');
      if (Buffer.byteLength(JSON.stringify(input)) > MAX_SESSION_BYTES) throw failure(413, 'SESSION_TOO_LARGE', 'This session exceeds the 1 MB local saving limit.');
      const session = student ? studentSnapshot(input) : normalizeSession(input);
      if (!session || !validateSession(session)) throw failure(400, 'INVALID_SESSION', 'The session is invalid; no changes were saved.');
      if (Buffer.byteLength(JSON.stringify(session)) > MAX_SESSION_BYTES) throw failure(413, 'SESSION_TOO_LARGE', 'This session exceeds the 1 MB local saving limit.');
      return run(async () => {
        const sessions = await readSessions();
        const index = sessions.findIndex(item => item.id === session.id);
        const saved = await reviewSessionWrite(session, sessions[index], {student,
          getManifest: () => recovery.getRecovery(session.id),
          getWholeHash: async () => {
            const recording = await readWholeRecording(session.id);
            return recording && createHash('sha256').update(recording.buffer).digest('hex');
          }
        });
        if (index === -1 && sessions.length >= MAX_SESSIONS) throw failure(413, 'SESSION_LIMIT', 'The local demo has reached 500 sessions. Export needed reviews and remove old sessions first.');
        if (Buffer.byteLength(JSON.stringify(saved)) > MAX_SESSION_BYTES) throw failure(413, 'SESSION_TOO_LARGE', 'This session exceeds the 1 MB local saving limit.');
        if (index === -1) sessions.push(saved);
        else sessions[index] = saved;
        await writeSessions(sessions);
        return student ? studentSnapshot(saved) : clone(saved);
      });
    },
    async remove(id, revision) {
      checkId(id);
      if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 0)) throw failure(400, 'INVALID_REVISION', 'The session revision is invalid.');
      return run(async () => {
        const sessions = await readSessions();
        const session = sessions.find(item => item.id === id);
        if (!session) return { persistent: true };
        if (revision !== undefined && revision !== (session.revision ?? 0)) throw conflict();
        const locations = [{filename:recordingFile(id),isDirectory:false},{filename:recovery.directoryForSession(id),isDirectory:true}];
        const staged = [];
        try {
          for(const location of locations) {
            const stat = await lstat(location.filename).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
            if(!stat)continue;
            if(location.isDirectory ? !stat.isDirectory() : !stat.isFile()) throw failure(503,'INVALID_RECORDING_FILE','The recording cannot be deleted safely. Its session and files have been preserved.');
            await rename(location.filename,location.filename+'.deleting');
            staged.push(location);
          }
          await writeSessions(sessions.filter(item => item.id !== id));
        }
        catch (error) {
          let restoreFailed=false;
          for(const location of staged.reverse()) {
            try { await restoreStaged(location.filename+'.deleting',location.filename); }
            catch { restoreFailed=true; }
          }
          if(restoreFailed)throw failure(503,'DELETION_RECOVERY_FAILED','Session deletion failed. Recordings are preserved in recovery files; restore disk access and retry.');
          throw error;
        }
        for(const location of staged) {
          try {
            if(location.isDirectory)await rm(location.filename+'.deleting',{recursive:true});
            else await unlink(location.filename+'.deleting');
          }
          catch { throw failure(503, 'DELETION_CLEANUP_FAILED', 'Session deletion was saved, but recording cleanup is pending. Restore disk access and retry deletion.'); }
        }
        return { persistent: true };
      });
    },
    async saveRecording(id, input, mimeType) {
      checkId(id);
      if (!Buffer.isBuffer(input) || input.length === 0 || !validRecordingMime(mimeType)) throw failure(400, 'INVALID_RECORDING', 'The recording is empty or its media format is unsupported.');
      if (input.length > MAX_RECORDING_BYTES) throw failure(413, 'RECORDING_TOO_LARGE', 'The recording exceeds the 100 MB local saving limit. Download it before closing this tab.');
      const buffer = Buffer.from(input);
      return run(async () => {
        const session=(await readSessions()).find(item=>item.id===id);
        if(!session)throw failure(404,'SESSION_NOT_FOUND','Save the session before saving its recording.');
        const hash=session.review.wholeMediaHash;
        if(hash && session.review.clipChecks?.['whole:'+hash]) {
          const existing=await readWholeRecording(id);
          if(existing?.mimeType===mimeType && existing.buffer.equals(buffer))return {persistent:true};
          throw failure(409,'RECORDING_REVIEWED','Clear the review of this recording before replacing it.');
        }
        const header = Buffer.from(JSON.stringify({ mimeType }));
        const length = Buffer.alloc(4);
        length.writeUInt32BE(header.length);
        await atomicWrite(recordingFile(id), Buffer.concat([MAGIC, length, header, buffer]));
        return { persistent: true };
      });
    },
    async getRecording(id) {
      checkId(id);
      return run(async () => {
        if (!(await readSessions()).some(session => session.id === id)) return null;
        return readWholeRecording(id);
      });
    },
  };
}
