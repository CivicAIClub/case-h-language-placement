// The student page needs its own interview and recording state. Faculty observations stay in the studio.
import {normalizeSession} from './domain.js';
import {validReport} from './student-report.js';

export const STUDENT_ENTRY = 'student-placement';
export const STUDENT_ATTEMPT_KEY = 'pomfret-spanish-placement.attempt.v1';

export function studentQuestionKey(session) {
  return session.id + '/' + session.turns.length + '/' + session.currentPrompt.id;
}

export function studentTextVisible(state) {
  const prompt = state.current.currentPrompt;
  const revealed = prompt.listening ? prompt.listeningSupport.transcriptShown : state.conditions.captionsRevealed;
  return Boolean(revealed && state.collapsedStudentText !== studentQuestionKey(state.current));
}

export function toggleStudentTranscript(state) {
  const session = state.current, prompt = session.currentPrompt;
  if (studentTextVisible(state)) {
    // Closing the disclosure changes the screen. Faculty still need the evidence of the first reveal.
    state.collapsedStudentText = studentQuestionKey(session);
    return;
  }
  state.collapsedStudentText = null;
  for (const conditions of [state.conditions, session.conditions]) {
    conditions.questionTextVisible = true;
    conditions.captionsRevealed = true;
  }
  if (prompt.listening) prompt.listeningSupport.transcriptShown = true;
}

export function isStudentId(id) {
  return typeof id === 'string' && /^h-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id);
}

export function referenceFor(id) {
  return isStudentId(id) ? id.slice(2, 10).toUpperCase() : '';
}

export function studentSnapshot(session) {
  if (!session || !isStudentId(session.id) || session.mode !== 'practice' ||
      session.conditions?.entry !== STUDENT_ENTRY || session.conditions.responseMode !== 'recording') return null;
  const fields = ['id','createdAt','revision','mode','scenarioId','conversationVersion','conditions','turns',
    'currentPrompt','complete','reason','durationMs','recordingAttemptId','recordingSegments','recordingType',
    'recordingPersistent','hasRecording','recordingRecovery','mediaIssue','unansweredListening','earlyFinish'];
  const data = Object.fromEntries(fields.filter(key => Object.hasOwn(session, key)).map(key => [key, session[key]]));
  if (Array.isArray(data.turns)) data.turns = data.turns.map(({transcript, ...turn}) => turn);
  if (Array.isArray(data.recordingRecovery?.unmergedTurns)) {
    data.recordingRecovery = {...data.recordingRecovery,unmergedTurns:data.recordingRecovery.unmergedTurns.map(({transcript,...turn}) => turn)};
  }
  const firstName = session.conditions.invited === true && typeof session.learner?.name === 'string'
    ? session.learner.name.trim().split(/\s+/)[0] : '';
  // The student's own "About you" answers travel with the attempt. Coursework entered by
  // faculty never goes back to the student page.
  const report = validReport(session.learner?.studentReport) ? {studentReport:{...session.learner.studentReport}} : {};
  return normalizeSession({...data, learner:{name:firstName || 'Placement ' + referenceFor(session.id),background:'Spanish placement conversation',...report}});
}

export function studentReceipt(session, {confirmed, recoveryPending = false}) {
  if (!session?.complete || !confirmed || recoveryPending || (session.hasRecording && session.recordingPersistent !== true)) {
    return {status:'pending', title:'Your recording still needs to save',
      message:'Keep this tab open. Check the saved recording before you leave.'};
  }
  if (!session.hasRecording || !session.turns.some(turn => turn.kind === 'recorded')) {
    return {status:'follow-up', title:'Your conversation has ended',
      message:'Your session is saved on this computer. A teacher will need a spoken response before choosing your course.'};
  }
  return {status:'submitted', title:'Conversation submitted',
    message:'Your recording is saved on this computer for a Spanish teacher to review. You can close this page.'};
}

export function studentRecoveryNeeded(session, draft) {
  if (!draft) return false;
  if (!session?.complete || session.hasRecording || session.id !== draft.id) return true;
  if (draft.segments.some(segment => segment.chunkCount > 0 || segment.bufferedBytes > 0)) return true;
  // A recorder can close before supplying a first media frame. A confirmed,
  // empty capture needs a follow-up, even though there are no bytes to retry.
  const saved = new Set(session.turns.map(turn => turn.id));
  return Boolean(draft.checkpoint?.session?.turns?.some(turn => !saved.has(turn.id)));
}
