// Clip offsets always follow the recorder. Only the response clock receives credits.
export const MAX_CONVERSATION_MS = 240000;
export const MAX_SPEECH_WAIT_MS = 60000;
export const MAX_PLAYBACK_MS = 150000;
const LEGACY_LIMIT_MS = MAX_CONVERSATION_MS + MAX_SPEECH_WAIT_MS;
export const MAX_RECORDING_MS = LEGACY_LIMIT_MS + MAX_PLAYBACK_MS;

const playbackLimitMs = session => session?.conditions?.interviewFlow === 'guided-v1' ? MAX_PLAYBACK_MS : 0;
export const recordingLimitMs = session => LEGACY_LIMIT_MS + playbackLimitMs(session);

export function conversationLimitMs(session) {
  const limit = session?.conditions?.maxDurationMs;
  return Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, MAX_CONVERSATION_MS) : MAX_CONVERSATION_MS;
}

// Round only at the checkpoint or display boundary. The two credits cannot
// together exceed the time recorded, even if several callbacks fire in one tick.
const bounded = (ms, limit) => Math.max(0, Math.min(limit, Math.round(ms) || 0));
export function clockSnapshot(session, rawElapsed, speechWait = 0, playback = 0) {
  const elapsedMs = bounded(rawElapsed, recordingLimitMs(session));
  const speechWaitMs = bounded(speechWait, Math.min(elapsedMs, MAX_SPEECH_WAIT_MS));
  const playbackMs = bounded(playback, Math.min(elapsedMs - speechWaitMs, playbackLimitMs(session)));
  const activeMs = elapsedMs - speechWaitMs - playbackMs;
  return {elapsedMs, speechWaitMs, playbackMs, activeMs, remainingMs:Math.max(0, conversationLimitMs(session) - activeMs)};
}

const within = (ms, limit) => Number.isSafeInteger(ms) && ms >= 0 && ms <= limit;
export function validCheckpointTime(checkpoint) {
  if (!checkpoint) return false;
  const {session, elapsedMs, questionStartedMs = 0, speechWaitMs = 0, playbackMs = 0} = checkpoint;
  return within(elapsedMs, recordingLimitMs(session)) && within(questionStartedMs, elapsedMs)
    && within(speechWaitMs, MAX_SPEECH_WAIT_MS) && within(playbackMs, playbackLimitMs(session))
    && speechWaitMs + playbackMs <= elapsedMs;
}

export function activeRecordingMs(checkpoint, durableMs = 0) {
  if (!validCheckpointTime(checkpoint) || !within(durableMs, recordingLimitMs(checkpoint.session))) return Infinity;
  return Math.max(checkpoint.elapsedMs, durableMs) - (checkpoint.speechWaitMs ?? 0) - (checkpoint.playbackMs ?? 0);
}
