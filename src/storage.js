// Only this prototype's invented/practice sessions are stored. No remote calls.
import { validListeningSnapshot } from './listening.js';
import { RESPONSE_MODES } from './oral-review.js';
import {validSpeech} from './spoken-evidence.js';
import {validReport} from './student-report.js';
import {guideById} from './guides/voices.js';
const VERSION = 1;
const RECORDINGS = 'recordings';
const MAX_RECORDING_BYTES = 100 * 1024 * 1024;

function plain(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null;
}

function safeValue(value, depth = 0) {
  if (depth > 12) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'string') return value.length <= 50000;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.length <= 1000 && value.every(item => safeValue(item, depth + 1));
  return plain(value) && Object.entries(value).every(([key, item]) =>
    !['__proto__', 'constructor', 'prototype'].includes(key) && safeValue(item, depth + 1));
}

function text(value, max = 50000) { return typeof value === 'string' && value.length <= max; }
function validId(value) { return text(value, 200) && value.length > 0; }
function validWritten(work) {
  if (!plain(work) || work.version !== 1 || work.source !== 'learner-authored' || !['beginner','intermediate','strong'].includes(work.taskId)) return false;
  const snapshot = work.taskSnapshot;
  if (!plain(snapshot) || snapshot.id !== work.taskId || !['title','level','passage','readingPrompt','writingPrompt','note'].every(key => text(snapshot[key],10000) && snapshot[key].trim())) return false;
  if (![work.readingAnswer,work.writingAnswer].every(answer => text(answer,8000) && Array.from(answer).length <= 4000)) return false;
  if (work.submittedAt !== null && (!text(work.submittedAt,50) || !Number.isFinite(Date.parse(work.submittedAt)) || !work.readingAnswer.trim() || !work.writingAnswer.trim())) return false;
  return true;
}
// An early finish names two question numbers in a row, inside a finished conversation.
function validEarlyFinish(session) {
  const early = session.earlyFinish;
  if (!plain(early) || early.reason !== 'two-unfamiliar' || session.complete !== true) return false;
  if (!Array.isArray(early.questions) || early.questions.length !== 2 || !early.questions.every(n => Number.isInteger(n) && n >= 1 && n <= session.turns.length)) return false;
  if (early.questions[1] !== early.questions[0] + 1) return false;
  return Array.isArray(early.promptIds) && early.promptIds.length === 2 && early.promptIds.every(id => text(id, 200)) &&
    Object.keys(early).every(key => ['reason','questions','promptIds'].includes(key));
}
export function validateSession(session) {
  if (!plain(session) || !safeValue(session) || !validId(session.id)) return false;
  if (session.revision !== undefined && (!Number.isSafeInteger(session.revision) || session.revision < 0)) return false;
  if (!text(session.createdAt, 50) || !Number.isFinite(Date.parse(session.createdAt))) return false;
  if (!['demo', 'practice'].includes(session.mode)) return false;
  if (!plain(session.learner) || !text(session.learner.name, 200)) return false;
  if (session.learner.background !== undefined && !text(session.learner.background, 2000)) return false;
  if (session.learner.coursework !== undefined) {
    const course = session.learner.coursework;
    if (!plain(course) || !(course.years === null || (Number.isFinite(course.years) && course.years >= 0 && course.years <= 20))) return false;
    if (!['priorCourses', 'highestCourse', 'learningSetting', 'transcriptSummary'].every(key => text(course[key], 10000))) return false;
  }
  if (session.learner.studentReport !== undefined && !validReport(session.learner.studentReport)) return false;
  if (typeof session.complete !== 'boolean' || !Array.isArray(session.turns) || session.turns.length > 100) return false;
  if (session.earlyFinish !== undefined && !validEarlyFinish(session)) return false;
  if (!session.turns.every(turn => plain(turn) && validId(turn.id) && text(turn.question) && text(turn.answer) && validListeningSnapshot(turn))) return false;
  if (session.turns.some(t=>Object.hasOwn(t,'speech') && (t.kind!=='recorded'||session.conditions?.responseMode!=='recording'||!validSpeech(t.speech)))) return false;
  if (session.currentPrompt !== null && (!plain(session.currentPrompt) || !validId(session.currentPrompt.id) || !text(session.currentPrompt.es) || !validListeningSnapshot(session.currentPrompt))) return false;
  if (session.unansweredListening !== undefined && (!session.complete || !session.unansweredListening?.listening || !validListeningSnapshot(session.unansweredListening))) return false;
  const review = session.review;
  if (!plain(review) || !plain(review.marks) || !plain(review.scores) || !text(review.placement, 200) || !text(review.notes)) return false;
  if (!Object.values(review.marks).every(mark => text(mark, 40))) return false;
  if (!Object.values(review.scores).every(score => score === null || (Number.isFinite(score) && score >= 1 && score <= 4))) return false;
  if (review.context !== undefined && (!plain(review.context) || !['pending','reviewed','unavailable'].includes(review.context.status) || !text(review.context.repeatRationale, 10000))) return false;
  const criteriaValues = {present:['unassessed','not-yet','basic','comfortable'], past:['unassessed','not-yet','basic','good'], future:['unassessed','not-yet','basic','good'], subjunctive:['unassessed','not-yet','some','consistent']};
  if (review.criteria !== undefined && (!plain(review.criteria) || !Object.entries(review.criteria).every(([key,value]) => criteriaValues[key]?.includes(value)))) return false;
  if (review.criteriaSources !== undefined && (!plain(review.criteriaSources) || !Object.entries(review.criteriaSources).every(([key,value]) => Object.hasOwn(criteriaValues,key) && ['teacher','authored-example','unassessed'].includes(value)))) return false;
  if (review.noPriorExperienceConfirmed !== undefined && typeof review.noPriorExperienceConfirmed !== 'boolean') return false;
  if (session.written !== undefined && !validWritten(session.written)) return false;
  const responseMode = session.conditions?.responseMode;
  if (responseMode !== undefined && (!RESPONSE_MODES.includes(responseMode) ||
      (responseMode === 'example') !== (session.mode === 'demo') || session.written !== undefined)) return false;
  if (responseMode === 'recording' && session.turns.some(turn => !['recorded','unknown','not-learned'].includes(turn.kind))) return false;
  if (responseMode && [review.scores.reading,review.scores.writing].some(score => score != null)) return false;
  if (session.conditions?.entry !== undefined && !['studio','sundial-demo','student-placement'].includes(session.conditions.entry)) return false;
  if (session.conditions?.entry === 'student-placement' && responseMode !== 'recording') return false;
  if (session.conditions?.entry === 'student-placement' &&
      ['invited','studentStarted'].some(field => Object.hasOwn(session.conditions,field) && typeof session.conditions[field] !== 'boolean')) return false;
  // The student's chosen guide, when there is one, is one of the three guide ids.
  if (session.conditions?.guide !== undefined && (typeof session.conditions.guide !== 'string' || !guideById(session.conditions.guide))) return false;
  if (review.wholeMediaHash !== undefined && (typeof review.wholeMediaHash !== 'string' || !/^[a-f0-9]{64}$/.test(review.wholeMediaHash))) return false;
  if (review.clipChecks !== undefined && (!plain(review.clipChecks) ||
      !Object.entries(review.clipChecks).every(([key,value]) => key.length <= 650 && ['reviewed','unclear'].includes(value)))) return false;
  for (const year of [review.intakeStartYear, review.literatureConfirmedFor]) {
    if (year != null && (!Number.isInteger(year) || year < 2000 || year > 2200)) return false;
  }
  return true;
}

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function globalValue(key) { try { return globalThis[key]; } catch { return null; } }

/**
 * Metadata is kept in a path-specific versioned localStorage envelope. Recordings
 * use a separate, equally scoped IndexedDB database and never enter JSON.
 * getRecording(id) returns Blob|null; saves return {persistent:boolean}.
 * A damaged envelope is left untouched until the user explicitly calls clear().
 */
export function createRepository(options = {}) {
  const normalize = typeof options.normalize === 'function' ? options.normalize : value => value;
  function normalized(session) {
    const next = normalize(clone(session));
    if (!validateSession(next)) throw new TypeError('Invalid normalized session.');
    return clone(next);
  }
  const storage = Object.hasOwn(options, 'storage') ? options.storage : globalValue('localStorage');
  const indexedDB = Object.hasOwn(options, 'indexedDB') ? options.indexedDB : globalValue('indexedDB');
  const path = options.scope ?? globalValue('location')?.pathname ?? '/';
  const scope = encodeURIComponent(String(path).replace(/\/index\.html$/, '/'));
  const key = `case-h-studio:v${VERSION}:${scope}`;
  const databaseName = `case-h-studio-recordings:v${VERSION}:${scope}`;
  let records = [];
  const recordings = new Map();
  let metadataPersistent = Boolean(storage);
  let recordingPersistent = Boolean(indexedDB);
  let damaged = false;
  let metadataError = storage ? '' : 'Browser storage is unavailable. Changes are temporary until this page closes.';
  let recordingError = '';
  let dbPromise;

  if (storage) {
    try {
      const raw = storage.getItem(key);
      if (raw !== null) {
        const envelope = JSON.parse(raw);
        if (!plain(envelope) || !safeValue(envelope) || envelope.version !== VERSION || !Array.isArray(envelope.sessions)
          || envelope.sessions.length > 500 || !envelope.sessions.every(validateSession)
          || new Set(envelope.sessions.map(session => session.id)).size !== envelope.sessions.length) {
          throw new Error('Invalid stored sessions');
        }
        records = envelope.sessions.map(normalized);
      }
    } catch {
      damaged = true;
      metadataPersistent = false;
      metadataError = 'Saved session data is damaged or unavailable. It has been preserved; new changes are temporary. Reset this demo to start fresh.';
    }
  }

  function persist() {
    if (damaged) return { persistent: false };
    try {
      if (!storage) throw new Error('No storage');
      storage.setItem(key, JSON.stringify({ version: VERSION, sessions: records }));
      metadataPersistent = true;
      metadataError = '';
      return { persistent: true };
    } catch {
      metadataPersistent = false;
      metadataError = 'The browser could not save these changes. They are temporary until this page closes. Free storage and try again, or export your review.';
      return { persistent: false };
    }
  }

  function database() {
    if (!indexedDB) return Promise.reject(new Error('Browser video storage is unavailable.'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      let request;
      let settled = false;
      const timer = setTimeout(() => fail(new Error('Browser video storage did not open. Close other copies of the demo and try again.')), 2500);
      function fail(error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
      try { request = indexedDB.open(databaseName, VERSION); }
      catch (error) { fail(error); return; }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(RECORDINGS)) db.createObjectStore(RECORDINGS, { keyPath: 'id' });
      };
      request.onerror = () => fail(request.error || new Error('Could not open browser video storage.'));
      request.onblocked = () => fail(new Error('Browser video storage is blocked by another open copy.'));
      request.onsuccess = () => {
        if (settled) { request.result.close(); return; }
        settled = true;
        clearTimeout(timer);
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = undefined; };
        resolve(db);
      };
    }).catch(error => { dbPromise = undefined; throw error; });
    return dbPromise;
  }

  async function transaction(mode, action) {
    const db = await database();
    return new Promise((resolve, reject) => {
      let tx;
      let request;
      let value;
      let settled = false;
      const timer = setTimeout(() => {
        try { tx?.abort(); } catch { /* Already complete. */ }
        fail(new Error('Browser video storage stopped responding.'));
      }, 4000);
      function fail(error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error || new Error('Browser video storage failed.'));
      }
      try {
        tx = db.transaction(RECORDINGS, mode);
        request = action(tx.objectStore(RECORDINGS));
        request.onsuccess = () => { value = request.result; };
        request.onerror = () => fail(request.error);
        tx.onerror = () => fail(tx.error);
        tx.onabort = () => fail(tx.error || new Error('Browser video save was interrupted.'));
        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        };
      } catch (error) { fail(error); }
    });
  }

  function videoFailure(message) {
    recordingPersistent = false;
    recordingError = message;
    return { persistent: false };
  }

  return {
    get persistent() { return metadataPersistent; },
    get recordingPersistent() { return recordingPersistent; },
    get lastError() { return metadataError || recordingError; },
    async list() {
      return clone(records).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async save(session) {
      if (!validateSession(session)) throw new TypeError('Invalid session: changes were not saved.');
      if (!records.some(item => item.id === session.id) && records.length >= 500) {
        throw new Error('This local demo has reached 500 sessions. Export any needed reviews and remove old sessions first.');
      }
      const next = normalized(session);
      const index = records.findIndex(item => item.id === next.id);
      if (index === -1) records.push(next);
      else records[index] = next;
      return persist();
    },
    async remove(id) {
      if (!validId(id)) throw new TypeError('Invalid session identifier.');
      // Keep the session discoverable until video deletion has committed. A
      // failed delete must leave a row the user can select and retry.
      if (indexedDB) {
        try { await transaction('readwrite', store => store.delete(id)); }
        catch { return videoFailure('The recording could not be deleted. Its session has been kept so you can retry deletion.'); }
      }
      const previousRecords = records;
      records = records.filter(session => session.id !== id);
      const result = persist();
      if (!result.persistent) {
        records = previousRecords;
        metadataError = 'The session details could not be deleted from browser storage. The session has been kept so you can retry deletion.';
        return result;
      }
      recordings.delete(id);
      recordingError = '';
      return result;
    },
    async clear() {
      records = [];
      recordings.clear();
      try {
        if (!storage) throw new Error('No storage');
        storage.removeItem(key);
        damaged = false;
        metadataError = '';
        metadataPersistent = true;
      } catch {
        metadataPersistent = false;
        metadataError = 'The browser could not reset saved sessions. This view is empty, but earlier records may return on reload.';
      }
      if (indexedDB) {
        try { await transaction('readwrite', store => store.clear()); recordingError = ''; }
        catch { return videoFailure('The browser could not delete stored videos. Reset again before closing.'); }
      }
      return { persistent: metadataPersistent };
    },
    async saveRecording(id, blob) {
      if (!validId(id) || !(blob instanceof Blob) || blob.size === 0
        || !/^(video|audio)\//.test(blob.type)) {
        throw new TypeError('Invalid or empty recording: no video was saved.');
      }
      recordings.set(id, blob);
      if (blob.size > MAX_RECORDING_BYTES) {
        return videoFailure('The recording exceeds the 100 MB browser-saving limit and is available only while this page stays open. Download it now before closing.');
      }
      try {
        await transaction('readwrite', store => store.put({ id, blob }));
        recordingPersistent = true;
        recordingError = '';
        return { persistent: true };
      } catch {
        return videoFailure('The recording is available only while this page stays open. Download it now; browser video storage could not save it.');
      }
    },
    async getRecording(id) {
      if (!validId(id)) return null;
      if (recordings.has(id)) return recordings.get(id);
      if (!indexedDB) return null;
      try {
        const result = await transaction('readonly', store => store.get(id));
        const blob = result?.blob;
        if (blob instanceof Blob && blob.size > 0 && /^(video|audio)\//.test(blob.type)) return blob;
        return null;
      } catch {
        videoFailure('The browser could not read this recording. Reopen this demo in the browser where it was recorded.');
        return null;
      }
    },
  };
}
