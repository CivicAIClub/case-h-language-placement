// Faculty review of locally recorded practice. Demo replies are simulated oral turns.
export const LITERATURE_COURSE = 'Advanced Spanish Literature and Culture';
export const RESPONSE_MODES = ['recording', 'rehearsal', 'example'];

export function recordingClips(session, segments = session.recordingSegments) {
  if (Array.isArray(segments) && segments.length) {
    return segments.filter(clip => typeof clip?.id === 'string' && clip.chunkCount > 0).map(clip => ({
      id: clip.id,
      key: JSON.stringify([session.recordingAttemptId, clip.id, clip.chunkCount, clip.endOffsetMs, clip.state, !!clip.partial])
    }));
  }
  const wholeKey = session.review?.wholeMediaHash ? 'whole:'+session.review.wholeMediaHash : 'whole';
  return session.hasRecording && !session.recordingAttemptId ? [{id: 'whole', key: wholeKey}] : [];
}

export function recordingReviewStatus(session) {
  const mode = session.conditions?.responseMode;
  if (mode === 'rehearsal') return 'Text rehearsal';
  if (session.mode === 'demo' && !session.hasRecording) return 'Guided example';
  if (session.benchmark && !mode) return 'Benchmark exercise';
  if (!session.complete) return 'Conversation in progress';
  // Clip metadata and old review checks can survive an interrupted save.
  if (!session.hasRecording || session.recordingPersistent === false ||
      (Array.isArray(session.recordingSegments) && session.recordingSegments.some(clip => clip?.chunkCount > 0 && clip.state !== 'sealed'))) {
    return 'Recording missing';
  }
  const clips = recordingClips(session);
  if (!clips.length) return 'Recording missing';
  const checks = session.review?.clipChecks || {};
  if (clips.some(clip => checks[clip.key] === 'unclear')) return 'Follow-up needed';
  if (clips.every(clip => checks[clip.key] === 'reviewed')) return 'Recording reviewed';
  return 'Recording to review';
}

export function spokenComparisonHold(session) {
  if (!session.complete || session.reason !== 'finished') return 'The interview ended before the full question sequence was submitted.';
  if (session.recordingPersistent === false) return 'The recording has not finished saving. Retry the local save before review.';
  if (!['Recording to review','Recording reviewed'].includes(recordingReviewStatus(session))) {
    return 'A complete, audible recording is needed for faculty review.';
  }
  if (session.recordingRecovery?.unmergedTurns?.length) return 'A checkpoint contains conflicting answers. Compare them with the recording.';
  if (session.recordingRecovery?.partial || (Array.isArray(session.recordingSegments) && session.recordingSegments.some(clip => clip?.partial))) {
    return 'The recording is partial or recovered. Review the surviving clips and check for missing answers.';
  }
  return '';
}

export function oralDecisionIssues(session) {
  const mode = session.conditions?.responseMode;
  if (!mode && !session.hasRecording && !session.recordingAttemptId) return [];
  if (mode === 'rehearsal') return ['Text rehearsal cannot supply a spoken placement decision.'];
  if (!session.complete) return ['Finish the conversation before saving a decision.'];
  if (session.mode === 'demo' && !session.hasRecording) return [];
  const status = recordingReviewStatus(session);
  if (status === 'Recording missing') return ['A saved recording is needed for a spoken placement decision.'];
  if (status === 'Follow-up needed') return ['An unclear recording needs another conversation before placement.'];
  if (status !== 'Recording reviewed') return ['Review every saved clip and confirm its audio before saving a placement.'];
  if (!session.turns?.length) return ['No conversation turns were submitted. Arrange a follow-up before placement.'];
  if (session.turns.every(turn => ['unknown','not-learned'].includes(turn.kind)) ||
      (mode === 'recording' && !session.turns.some(turn => turn.kind === 'recorded'))) {
    return ['A spoken response is needed. Arrange a follow-up when every answer was skipped.'];
  }
  return [];
}

export function literatureOfferingIssue(session, course, {saving=false}={}) {
  if (course !== LITERATURE_COURSE) return '';
  const review = session.review || {};
  const year = review.intakeStartYear;
  if (year === 2026) return 'Advanced Spanish Literature and Culture is unavailable for 2026–27.';
  if (saving || session.conditions?.responseMode || year != null || review.placement !== course) {
    if (!Number.isInteger(year) || year < 2026 || review.literatureConfirmedFor !== year) {
      return 'Enter the intake year and confirm the department offers Advanced Literature for that year.';
    }
  }
  return '';
}
