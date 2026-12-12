// Automatic playback and submission require an explicit hands-free selection.
// Every delayed action belongs to a specific prompt and capture.
export function createTurnGuide({state, render, ask, listen, submit, stopAudio, available,
                                 schedule = setTimeout, cancel = clearTimeout, now = () => performance.now()}) {
  let timer, generation = 0;
  function clear() {
    generation++;
    cancel(timer);
    timer = undefined;
    state.turnCountdown = 0;
  }
  function active(prompt) {
    return state.guided && state.handsFree && state.current?.currentPrompt === prompt &&
      state.route === 'conversation' && !state.finishing && !state.pausing && !state.busy &&
      !state.current.complete && available();
  }
  function phase(name, hint = '') {
    state.turnPhase = name;
    state.turnHint = hint;
    render();
  }
  function reset() {
    clear();
    state.turnPhase = 'idle';
    state.turnHint = '';
    state.autoCapture = false;
  }
  function manual(hint = '') {
    reset();
    state.handsFree = false;
    stopAudio();
    // Keep a started response available to submit. Its detector can no longer send it.
    if (state.route === 'conversation') phase('manual', hint);
  }
  function next(delay = 0) {
    reset();
    const prompt = state.current?.currentPrompt;
    if (!prompt || !active(prompt)) return;
    const token = generation;
    const play = () => {
      if (token === generation && active(prompt) && !state.answerCapture) ask(prompt);
    };
    if (delay) timer = schedule(play, delay);
    else play();
  }
  function promptEvent(event) {
    clear();
    const prompt = state.current?.currentPrompt;
    if (event === 'error' || event === 'stopped') {
      manual(event === 'error' ? 'Audio unavailable. Read the question or try playing it again.' : 'Play or read the question when you’re ready.');
    } else if (event === 'start') {
      state.turnPhase = 'prompt';
      state.turnHint = '';
    } else if (event === 'complete' && active(prompt)) {
      listen();
    }
  }
  function enable() {
    if (!state.guided || state.busy || state.route !== 'conversation' || state.answerCapture?.atLimit) return;
    state.handsFree = true;
    if (state.answerCapture) {
      // Re-use the same microphone window. A previous pause cannot submit it.
      state.autoCapture = true;
      keepTalking();
    }
  }
  function keepTalking() {
    if (!state.autoCapture || !state.answerCapture || state.busy) return;
    clear();
    state.answerCapture.resetInactivity();
    phase('listening', 'Take your time. Continue speaking or submit when you’re ready.');
  }
  function activity(capture, event) {
    const prompt = state.current?.currentPrompt;
    if (capture !== state.answerCapture || !state.autoCapture || !active(prompt)) return;
    clear();
    if (event.type === 'speaking' || event.type === 'quiet') return phase(event.type);
    if (event.type === 'brief') return phase('listening', 'That was short. You can say more or submit your answer now.');
    if (event.type !== 'pause' || !(event.speechMs > 0)) return;
    const token = generation;
    const deadline = now() + 2500;
    function countdown() {
      if (token !== generation || !active(prompt) || capture !== state.answerCapture ||
          !state.autoCapture || capture.atLimit) return;
      const left = deadline - now();
      if (left <= 0) {
        clear();
        // A throttled background timer must never send an old turn.
        if (left < -1000) return manual('Select Submit my answer when you’re ready.');
        submit();
        return;
      }
      state.turnCountdown = Math.ceil(left / 1000);
      phase('pause');
      timer = schedule(countdown, left - (state.turnCountdown - 1) * 1000);
    }
    countdown();
  }
  return {clear, reset, manual, enable, next, activity, promptEvent, keepTalking};
}
