// Media offsets include local transcription waits. The conversation clock excludes them.
export const MAX_CONVERSATION_MS = 240000;
export const MAX_SPEECH_WAIT_MS = 60000;
export const MAX_RECORDING_MS = MAX_CONVERSATION_MS + MAX_SPEECH_WAIT_MS;

export function validCheckpointTime({elapsedMs, questionStartedMs = 0, speechWaitMs = 0}) {
  return Number.isSafeInteger(elapsedMs) && elapsedMs >= 0 && elapsedMs <= MAX_RECORDING_MS
    && Number.isSafeInteger(questionStartedMs) && questionStartedMs >= 0 && questionStartedMs <= elapsedMs
    && Number.isSafeInteger(speechWaitMs) && speechWaitMs >= 0 && speechWaitMs <= Math.min(elapsedMs, MAX_SPEECH_WAIT_MS);
}

export function activeRecordingMs(checkpoint, durableMs = 0) {
  if (!validCheckpointTime(checkpoint) || !Number.isSafeInteger(durableMs) || durableMs < 0 || durableMs > MAX_RECORDING_MS) return Infinity;
  return Math.max(checkpoint.elapsedMs, durableMs) - (checkpoint.speechWaitMs ?? 0);
}

export function conversationLimitMs(session) {
  const limit = session.conditions?.maxDurationMs;
  return Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, MAX_CONVERSATION_MS) : MAX_CONVERSATION_MS;
}
