import {getDecisionIssues} from './domain.js';
import {recordingClips} from './oral-review.js';
import {studentSnapshot} from './student-attempt.js';
import {recordingLimitMs} from './recording-time.js';

const failure = (status, code, message) => Object.assign(new Error(message), {status, code});
const conflict = () => failure(409, 'REVISION_CONFLICT', 'This session was changed in another browser or tab. Refresh the queue before saving or deleting it again.');

// Both storage backends apply these rules inside the transaction that writes the session.
export async function reviewSessionWrite(session, previous, {student, getManifest, getWholeHash}) {
  const expected = session.revision ?? 0;
  const actual = previous?.revision ?? 0;
  if (expected !== actual || (previous && session.revision === undefined) || actual >= Number.MAX_SAFE_INTEGER) throw conflict();
  if (student && !previous && session.conditions.invited) throw failure(400,'INVALID_INVITATION','Open a placement invitation created by faculty.');
  // An unused invitation from an earlier release can start with today's clock.
  // Once recording begins, even a faculty edit must preserve its timeline.
  if (previous && recordingLimitMs(previous) !== recordingLimitMs(session)) {
    const unused = previous.conditions?.invited && !previous.conditions.studentStarted &&
      !previous.complete && !previous.turns.length && !previous.hasRecording && !previous.recordingAttemptId;
    if (!unused || !student || !session.conditions.studentStarted ||
        session.conditions.interviewFlow !== 'guided-v1' || await getManifest()) {
      throw failure(409, 'SESSION_FORMAT_CHANGED', 'The timing rules belong to the original conversation.');
    }
  }
  if (student) {
    // New turns cannot supply faculty annotations. Restore only edits that
    // already belong to the confirmed turn in the same session.
    for (const turn of session.turns) delete turn.transcript;
    if (Array.isArray(session.recordingRecovery?.unmergedTurns)) {
      for (const turn of session.recordingRecovery.unmergedTurns) {
        if (turn && typeof turn === 'object') delete turn.transcript;
      }
    }
  }
  // The first recording can already be saving before the student submits a turn.
  // Check the archive inside the same transaction as the invitation reset.
  if (!student && previous?.conditions?.invited && previous.conditions.studentStarted && !session.conditions.studentStarted) {
    if (previous.complete || previous.turns.length || previous.hasRecording || previous.recordingAttemptId || await getManifest()) {
      throw failure(409, 'INVITATION_IN_USE', 'This invitation already has a conversation. Recover it on the original device or create a new invitation.');
    }
  }
  if (student && previous) {
    if (!studentSnapshot(previous) || previous.createdAt !== session.createdAt) throw conflict();
    if (previous.complete && previous.recordingPersistent && previous.hasRecording) throw conflict();
    if (Boolean(previous.conditions.invited) !== Boolean(session.conditions.invited)) throw conflict();
    if (previous.conditions.studentStarted) session.conditions.studentStarted = true;
    session.review = previous.review;
    session.learner = previous.learner;
    for (const turn of session.turns) {
      const savedTurn = previous.turns.find(item => item.id === turn.id);
      if (savedTurn?.transcript !== undefined) turn.transcript = savedTurn.transcript;
    }
  }
  const responseMode = session.conditions.responseMode;
  if (student && session.complete && session.hasRecording && session.recordingPersistent) {
    const manifest = await getManifest();
    const clips = manifest?.segments.filter(clip => clip.chunkCount > 0) || [];
    if (!clips.length || manifest.sessionCreatedAt !== session.createdAt || manifest.attemptId !== session.recordingAttemptId ||
        clips.some(clip => clip.state !== 'sealed') ||
        JSON.stringify(recordingClips(session,clips)) !== JSON.stringify(recordingClips(session))) {
      throw failure(422,'RECORDING_PENDING','Keep this tab open while the recording finishes saving.');
    }
  }
  if (previous?.conditions.responseMode && previous.conditions.responseMode !== responseMode) {
    throw failure(409, 'SESSION_FORMAT_CHANGED', 'The response mode belongs to the original conversation.');
  }
  if (session.review.placement && session.review.placement !== previous?.review.placement &&
      (previous || responseMode || session.review.intakeStartYear || session.hasRecording)) {
    const issues = getDecisionIssues(session, session.review.placement, {saving:true});
    if (issues.length) throw failure(422, 'DECISION_REVIEW_REQUIRED', issues.join(' '));
    if (session.recordingAttemptId) {
      const manifest = await getManifest();
      const clips = manifest?.segments.filter(clip => clip.chunkCount > 0) || [];
      if (!clips.length || manifest.sessionCreatedAt !== session.createdAt || manifest.attemptId !== session.recordingAttemptId ||
          clips.some(clip => clip.state !== 'sealed') ||
          JSON.stringify(recordingClips(session, clips)) !== JSON.stringify(recordingClips(session))) {
        throw failure(422, 'RECORDING_REVIEW_REQUIRED', 'Finish saving the recording and review its current clips before placing.');
      }
    } else if (responseMode === 'recording' || session.hasRecording) {
      const digest=await getWholeHash();
      if(!digest)throw failure(422,'RECORDING_REVIEW_REQUIRED','This recording has not reached local storage.');
      if(session.review.wholeMediaHash!==digest) {
        throw failure(422,'RECORDING_REVIEW_REQUIRED','Open and review the current recording before saving this decision.');
      }
    }
  }
  return {...session, revision:actual + 1};
}
