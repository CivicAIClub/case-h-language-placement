import {getDecisionIssues, COURSEWORK_FIELDS, reportedCoursework} from './domain.js';
import {recordingClips} from './oral-review.js';
import {studentSnapshot} from './student-attempt.js';
import {courseworkFromReport, validReport} from './student-report.js';

const failure = (status, code, message) => Object.assign(new Error(message), {status, code});
const hasValue = value => value !== null && value !== undefined && value !== '';

// learner.reportedCoursework lists the coursework fields that hold only the student's own
// "About you" answers. The teacher review marks each one "Reported by the student" until a
// teacher edits it. Only these rules write the list:
//   - the student's report fills empty fields: those fields go on the list;
//   - an attempt the student made (not a faculty invitation): every field with a value, since
//     nothing in it came from faculty;
//   - a faculty save can only take fields off the list, and a field whose value changed comes off.
function filledFields(before, after) {
  return COURSEWORK_FIELDS.filter(key => !hasValue(before?.[key]) && hasValue(after?.[key]));
}
function withReported(learner, fields) {
  const next = {...learner};
  if (fields.length) next.reportedCoursework = fields; else delete next.reportedCoursework;
  return next;
}
function facultyReported(session, previous) {
  if (!previous) return [];
  const sent = session.learner?.reportedCoursework, now = session.learner?.coursework, before = previous.learner?.coursework;
  return reportedCoursework(previous).filter(key =>
    (sent === undefined || (Array.isArray(sent) && sent.includes(key))) && now?.[key] === before?.[key]);
}
const conflict = () => failure(409, 'REVISION_CONFLICT', 'This session was changed in another browser or tab. Refresh the queue before saving or deleting it again.');

// Both storage backends apply these rules inside the transaction that writes the session.
export async function reviewSessionWrite(session, previous, {student, getManifest, getWholeHash}) {
  const expected = session.revision ?? 0;
  const actual = previous?.revision ?? 0;
  if (expected !== actual || (previous && session.revision === undefined) || actual >= Number.MAX_SAFE_INTEGER) throw conflict();
  if (student && !previous && session.conditions.invited) throw failure(400,'INVALID_INVITATION','Open a placement invitation created by faculty.');
  if (student && previous) {
    if (!studentSnapshot(previous) || previous.createdAt !== session.createdAt) throw conflict();
    if (previous.complete && previous.recordingPersistent && previous.hasRecording) throw conflict();
    if (Boolean(previous.conditions.invited) !== Boolean(session.conditions.invited)) throw conflict();
    if (previous.conditions.studentStarted) session.conditions.studentStarted = true;
    session.review = previous.review;
    // The student can add "About you" once (an invited attempt is saved by faculty first);
    // after that the learner record belongs to faculty.
    const report = session.learner?.studentReport;
    session.learner = previous.learner;
    if (previous.learner.studentReport === undefined && validReport(report)) {
      const coursework = courseworkFromReport(previous.learner.coursework, report);
      session.learner = withReported({...previous.learner, studentReport:report, coursework}, filledFields(previous.learner.coursework, coursework));
    }
    for (const turn of session.turns) {
      const savedTurn = previous.turns.find(item => item.id === turn.id);
      if (savedTurn?.transcript !== undefined) turn.transcript = savedTurn.transcript;
    }
  } else if (student) {
    // A new attempt: the report fills the empty coursework fields for the teacher to check.
    if (validReport(session.learner?.studentReport)) {
      session.learner = {...session.learner, coursework:courseworkFromReport(session.learner.coursework, session.learner.studentReport)};
    }
    const coursework = session.learner?.coursework;
    if (session.learner) session.learner = withReported(session.learner, COURSEWORK_FIELDS.filter(key => hasValue(coursework?.[key])));
  } else if (session.learner) {
    session.learner = withReported(session.learner, facultyReported(session, previous));
  }
  const responseMode = session.conditions.responseMode;
  if (student && session.complete && session.hasRecording && session.recordingPersistent) {
    const manifest = await getManifest();
    const clips = manifest?.segments.filter(clip => clip.chunkCount > 0) || [];
    if (!clips.length || manifest.attemptId !== session.recordingAttemptId ||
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
      if (!clips.length || manifest.attemptId !== session.recordingAttemptId ||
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
