import {referenceFor, studentReceipt, studentQuestionKey, studentTextVisible} from './student-attempt.js';
import {readyForListeningReply} from './listening.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const stepNames = ['Welcome','Device check','Conversation','Finish'];
const stepFor = {intake:0, setup:1, conversation:2, recovery:2, resume:2, saving:3, complete:3};
const soundBars = '<span class="sound-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';

function sol() {
  return '<span class="sol-portrait" aria-hidden="true"><span class="sol-rays"></span><span class="sol-face"><i></i><i></i><b></b></span></span>';
}

function helpDialog() {
  return `<dialog id="student-help" class="student-dialog" aria-labelledby="help-title">
    <form method="dialog"><button class="student-close" aria-label="Close help">×</button></form>
    <h2 id="help-title">Placement help</h2>
    <h3>If you’re new to Spanish</h3><p>Use the Spanish you know. For an unfamiliar question, choose “I don’t understand” or “I haven’t learned this yet.”</p>
    <h3>If a device won’t connect</h3><p>Allow microphone access in your browser. If the camera is unavailable, choose “Use microphone only” on the device check. You can also try the example without recording.</p>
    <h3>If you can’t hear Sol</h3><p>Check your volume or headphones, then play the question again. You can also read the Spanish question or passage.</p>
    <h3>If you get disconnected</h3><p>Reopen or reload this tab on the same device. If a recording was saved, you can continue from the last saved point.</p>
    <form method="dialog"><button class="stu-primary">Got it</button></form></dialog>`;
}

export function studentProgress(route, icon) {
  const step = stepFor[route] ?? 0;
  return stepNames.map((label, i) => `<li class="${i < step ? 'done' : i === step ? 'current' : ''}" ${i === step ? 'aria-current="step"' : ''}>
    <span class="step-mark" aria-hidden="true">${i < step ? icon('check') : i+1}</span><span>${label}</span></li>`).join('');
}

export function studentShell() {
  return `<div class="student-site">
    <header class="school-header"><div class="school-header-inner">
      <div class="school-id"><span class="school-wordmark">Pomfret</span><span class="school-unit">World Languages</span></div>
      <button type="button" class="help-trigger" data-action="student-help"><span aria-hidden="true">?</span> Help</button></div></header>
    <main id="main" tabindex="-1"><nav aria-label="Placement progress" class="placement-progress"><ol></ol></nav>
    <div id="student-content"></div></main>${helpDialog()}</div>`;
}

export function studentWelcome(icon, invitation, publicDemo = false) {
  return `<section class="welcome-pair"><div class="welcome-copy">
    ${invitation ? `<p class="invited-name">Welcome, ${escape(invitation.learner.name)}.</p>` : ''}
    <h1>Spanish placement</h1>
    <p class="student-lead">${publicDemo ? 'Try a practice conversation in Spanish with Sol. Your recording and answers stay in this browser.' : 'Have a short conversation in Spanish with Sol. It helps your teacher find a class that fits what you already know.'}</p>
    <div class="welcome-facts"><span>${icon('clock')} ${publicDemo ? 'Up to 4 minutes' : '4 minutes to answer, plus listening time'}</span><span>${icon('mic')} Speaking and listening</span></div>
    <button class="stu-primary" data-action="start-intake">Check my devices ${icon('arrow')}</button>
    <a href="/practice.html" class="sample-link">Try an example without recording</a>
    </div><div class="sol-poster"><div class="poster-waves" aria-hidden="true"></div>
      <div class="poster-greeting" lang="es">¡Hola!</div>${sol()}
      <div class="sol-signature"><div><strong>Sol</strong><span>Your conversation partner</span></div>
      <button class="hear-sol" data-action="play-greeting" aria-label="Hear Sol’s greeting" aria-pressed="false">${soundBars}<span>Hear Sol</span></button></div></div></section>
    <section class="student-before" aria-labelledby="before-title"><h2 id="before-title">Before you begin</h2>
      <div><details><summary>What will I need?</summary><p>Use a microphone and headphones or speakers in a quiet spot. If your camera doesn’t work, you can use just your microphone.</p></details>
      <details><summary>What if I’m new to Spanish?</summary><p>You can start at any level. Answer in your own words, replay a question, or tell Sol you haven’t learned something yet.</p></details>
      <details><summary>Who decides my placement?</summary><p>${publicDemo ? 'This is a demonstration. For an actual placement, a Spanish teacher would review your conversation and previous coursework.' : 'A Spanish teacher reviews your recording alongside your previous coursework and chooses your course.'}</p></details></div></section>`;
}

export function studentDeviceCheck(state, icon, resume = false) {
  const ready = state.cameraReady, consent = Boolean(state.studentConsent);
  const heading = resume ? 'Reconnect your devices' : 'Check your devices';
  const start = resume ? 'Resume conversation' : 'Start conversation';
  const guided = state.guided && !state.publicDemo;
  const lead = resume ? 'Your earlier answers are saved. Recording starts again when you choose Resume conversation.' :
    guided ? 'You have four minutes to think and answer, plus extra time to listen to Sol.' :
    'Check your sound and camera. You have four minutes of conversation time once you start.';
  return `<section class="student-step"><h1>${heading}</h1><p class="student-lead">${lead}</p>
    <div class="device-grid"><div class="device-picture">${state.audioOnly ? '' : '<video id="camera-preview" muted autoplay playsinline aria-label="Your camera preview"></video>'}
      ${state.audioOnly ? `<div class="camera-placeholder">${icon('mic')}<strong>Microphone only</strong><span>Your camera is off.</span></div>` : ready ? '' : `<div class="camera-placeholder">${icon('camera')}<strong>Camera preview</strong><span>Your picture will appear here.</span></div>`}
      <span class="camera-caption"><i class="${ready ? 'ready' : ''}"></i>${ready ? state.audioOnly ? 'Microphone on · preview only' : 'Camera on · preview only' : 'Camera off'}</span></div>
    <div class="device-controls"><h2>Camera and microphone</h2><p>Connect your devices, then say a few words. If your camera isn’t working, choose microphone only.</p>
      <div class="device-options"><button class="stu-secondary" data-action="enable-media">${icon('camera')}${ready && !state.audioOnly ? 'Reconnect devices' : 'Connect my devices'}</button>
      <button class="stu-link" data-action="enable-audio">${ready && state.audioOnly ? 'Reconnect microphone' : 'Use microphone only'}</button></div>
      ${ready ? `<div class="level-check"><span id="student-mic-meter" aria-hidden="true"><i></i></span><span id="mic-feedback" role="status"></span></div>` : ''}
      ${state.mediaError ? `<p class="stu-warning" role="alert">${escape(state.mediaError)} <a href="/practice.html">Try the example without recording</a></p>` : ''}
      <div class="device-speaker"><h3>Speaker check</h3><button class="stu-link" data-action="play-greeting" aria-pressed="false">${icon('sound')}<span>Play a greeting</span></button></div></div></div>
    ${guided ? `<div class="record-permission hands-free-choice">
      <label><input type="checkbox" id="hands-free" aria-describedby="hands-free-help" ${state.handsFree ? 'checked' : ''}><span>Use hands-free mode <span>(optional)</span></span></label>
      <p id="hands-free-help">After you choose ${start}, Sol plays each question automatically. A long pause starts a countdown to send your answer. Speak again or choose Keep talking to keep your turn.</p>
    </div>` : ''}
    <div class="record-permission"><label><input type="checkbox" id="record-consent" ${consent ? 'checked' : ''}><span>I agree to record ${state.audioOnly ? 'my voice only' : 'my voice and video'} for this practice interview.</span></label>
    <p>Adults only. Use fictional answers. Anyone with access to the studio ${state.publicDemo ? 'in this browser' : 'on this computer'} can review or delete this recording. Nothing goes to the school.</p></div>
    ${state.storageWarning || state.recordingWarning ? `<p class="stu-warning" role="status">${escape(state.storageWarning || state.recordingWarning)}</p>` : ''}
    ${state.serviceReady ? '' : '<button class="stu-secondary" data-action="student-reconnect">Check connection</button>'}
    <div class="step-actions"><button class="stu-primary" data-action="${resume ? 'begin-resume' : 'begin-session'}" ${ready && consent && state.serviceReady ? '' : 'disabled'}>${start} ${icon('arrow')}</button>
    <button class="stu-link" data-action="${resume ? 'open-recovery' : 'nav'}" ${resume ? 'data-id="'+escape(state.recoveryId)+'"' : 'data-route="intake"'}>${resume ? 'Back to saved conversation' : 'Back to welcome'}</button></div></section>`;
}

export function studentConversation(publicDemo = false, audioOnly = false, guided = false) {
  const showMode = guided && !publicDemo;
  return `<section class="student-interview"><div class="interview-heading"><div><h1>Conversation with Sol</h1></div>
    <div class="interview-tools">
      <div class="interview-time"><i class="live-dot"></i> Recording${audioOnly ? ' audio' : ''} <span aria-hidden="true">/</span> <span id="elapsed"></span></div>
      ${showMode ? `<button class="turn-mode" type="button" data-action="toggle-hands-free" aria-pressed="false" aria-describedby="turn-mode-help">Hands-free <span aria-hidden="true">Off</span></button>
        <span id="turn-mode-help" hidden>Sol plays questions automatically and sends your answer after a long pause. Speak again to keep your turn.</span>` : ''}
    </div></div>
    <div class="student-stage"><div class="question-area"><div class="question-turn" id="question-number"></div>
      <h2 id="student-prompt-title" tabindex="-1" aria-describedby="question-number"></h2>
      <p class="question-instruction"></p>
      <div class="student-play-actions"><button class="stu-audio" id="student-play"><span aria-hidden="true"></span><span></span></button>
      <button class="stu-link" id="student-read" aria-controls="student-question-text"></button></div>
      <div id="student-question-text" class="student-caption" hidden></div>
      <button class="stu-link hearing-issue" data-action="audio-issue" hidden>I can’t hear the passage</button>
      </div><div class="sol-on-call">${sol()}<div class="sol-tag">${soundBars}<span>Sol</span></div>
      ${audioOnly ? '' : '<video id="camera-preview" muted playsinline autoplay aria-label="Your camera preview"></video>'}</div></div>
    <div class="student-answer"><div><h3>Your answer</h3><p id="answer-guidance" role="status" aria-atomic="true"></p></div>
      <div class="answer-actions">
        ${showMode ? '<button class="stu-secondary" type="button" data-action="keep-talking" hidden>Keep talking</button>' : ''}
        <button class="stu-primary" id="send-reply" data-action="send-reply" aria-describedby="answer-guidance"><span aria-hidden="true"></span><span></span></button>
      </div></div>
    <div class="skip-answer"><span>If this is unfamiliar</span><button class="stu-link" data-action="unknown">I don’t understand</button><button class="stu-link" data-action="not-learned">I haven’t learned this yet</button></div>
    <div class="interview-foot"><span id="recording-durability"></span><span id="save-alert" role="alert" hidden></span><button class="stu-link" data-action="student-finish">Finish early</button></div></section>
    <dialog id="finish-dialog" class="student-dialog" aria-labelledby="end-title"><h2 id="end-title">Finish your conversation?</h2><p>Recording will stop. <span id="unfinished-answer" hidden>Your current answer will stay on the recording but won’t be submitted as a separate answer. Choose Keep talking to submit it first.</span> ${publicDemo ? 'Your practice answers will be saved in this browser.' : 'The answers recorded so far will be saved for faculty review.'}</p>
    <div class="step-actions"><button class="stu-primary" data-action="student-submit">Finish and submit</button><form method="dialog"><button class="stu-secondary" autofocus>Keep talking</button></form></div></dialog>`;
}

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function labelButton(button, symbol, label, icon) {
  if (button.dataset.symbol !== symbol) {
    button.firstElementChild.innerHTML = icon(symbol);
    button.dataset.symbol = symbol;
  }
  setText(button.lastElementChild, label);
}

function updateStudentAnswer(root, state, {icon, playing, eligible, passage, automatic, phase, busy}) {
  const reply = root.querySelector('#send-reply');
  const keep = root.querySelector('[data-action="keep-talking"]');
  const focused = root.ownerDocument?.activeElement;
  let title = 'Your answer';
  let label = state.localSpeechAvailable ? 'Start my answer' : 'Continue after speaking';
  let guidance, signal = 'idle';
  if (state.speechRequest || phase === 'saving') {
    signal = 'saving';
    label = 'Saving your answer…';
    guidance = 'Your answer is being saved on this computer.';
  } else if (playing) {
    signal = 'prompt';
    guidance = state.handsFree && phase ? 'Listen to Sol. Wait for your turn to speak.' :
      'Listen to Sol. You can answer after the audio stops.';
  } else if (!eligible) {
    guidance = passage ? 'Play the full passage or read it before answering.' : 'Play or read Sol’s question before answering.';
  } else if (phase === 'starting') {
    guidance = 'Getting ready to listen. Wait a moment before speaking.';
  } else if (state.answerCapture?.atLimit) {
    title = 'Your answer is ready';
    label = 'Submit my answer';
    guidance = 'Your 45-second answer is ready. Select Submit my answer to continue.';
  } else if (automatic) {
    label = 'Submit my answer';
    if (phase === 'pause') {
      signal = 'pause';
      title = 'Sending in ' + (state.turnCountdown || 3) + '…';
      // Announce the action once. The visible countdown changes every second.
      guidance = 'Speak again or choose Keep talking to stop the countdown.';
    } else if (phase === 'speaking') {
      signal = 'speaking';
      title = 'I can hear you';
      guidance = 'A long pause starts a countdown. Keep speaking or submit when you’re ready.';
    } else if (phase === 'quiet') {
      signal = 'quiet';
      title = 'Still listening';
      guidance = 'Try speaking closer to the microphone, or switch to manual controls.';
    } else {
      signal = 'listening';
      title = 'Your turn';
      guidance = 'Speak in Spanish when you’re ready. Sol is listening.';
    }
  } else if (state.answerCapture) {
    label = 'Submit my answer';
    title = 'Your microphone is listening';
    guidance = phase ? 'Submit when you finish speaking. Replaying the question restarts your answer.' :
      'Speak in Spanish. Select Submit my answer when you’re finished.';
  } else {
    guidance = state.localSpeechAvailable ? 'Select Start my answer when you’re ready to speak.' :
      'Say your answer in Spanish, then continue. Your microphone is recording.';
  }
  if (busy && signal !== 'saving') label = 'Please wait…';
  if (phase && state.turnHint && !busy && !playing && signal !== 'pause') guidance = state.turnHint;
  root.querySelector('.student-answer').dataset.signal = signal;
  setText(root.querySelector('.student-answer h3'), title);
  setText(root.querySelector('#answer-guidance'), guidance);
  labelButton(reply, state.answerCapture || automatic ? 'check' : 'mic', label, icon);
  // The app guards busy submissions. Retain keyboard focus through a save.
  reply.disabled = playing || !eligible || (busy && focused !== reply);
  reply.setAttribute('aria-disabled', String(reply.disabled || busy));
  if (keep) {
    const wasHidden = keep.hidden;
    keep.hidden = signal !== 'pause' || busy;
    // Keep the short cancellation window reachable on small screens and long transcripts.
    if (wasHidden && !keep.hidden) root.querySelector('.student-answer').scrollIntoView?.({block:'nearest',behavior:'instant'});
    if (keep.hidden && focused === keep && !reply.disabled) reply.focus({preventScroll:true});
  }
}

// Keep the live video, native controls and focus in place while the audio or answer state changes.
export function updateStudentConversation(root, state, {icon, minsec, playing}) {
  const session = state.current, prompt = session.currentPrompt, passage = prompt.listening;
  const find = selector => root.querySelector(selector);
  const play = find('#student-play'), read = find('#student-read');
  const caption = find('#student-question-text'), title = find('#student-prompt-title');
  const key = studentQuestionKey(session), newQuestion = root.dataset.question !== key;
  const heard = passage ? prompt.listeningSupport.starts > 0 : state.conditions.localAudioPlayed;
  const visible = studentTextVisible(state);
  const eligible = passage ? readyForListeningReply(prompt) : heard || state.conditions.captionsRevealed;
  const guided = state.guided && !state.publicDemo;
  const phase = guided ? state.turnPhase || 'idle' : null;
  const automatic = Boolean(guided && state.handsFree && state.autoCapture);
  const manualCapture = Boolean(state.answerCapture && !automatic && !guided);
  const busy = Boolean(state.busy || state.speechRequest || phase === 'starting' || phase === 'saving');
  if (newQuestion) {
    root.dataset.question = key;
    setText(find('#question-number'), 'Question ' + (session.turns.length + 1));
    setText(title, passage ? passage.title : 'Listen to Sol’s question');
    if (passage) title.lang = 'es'; else title.removeAttribute('lang');
    setText(find('.question-instruction'), passage ? 'Listen to the passage and the question at the end.' : 'You can listen again or read along in Spanish.');
    caption.innerHTML = (passage ? passage.lines.map(line => `<p lang="es"><strong>${escape(line.speaker)}</strong> ${escape(line.text)}</p>`).join('') : '') + `<p lang="es">${escape(prompt.es)}</p>`;
    play.dataset.action = passage ? 'play-listening' : 'student-question';
    read.dataset.action = passage ? 'show-listening-text' : 'show-question';
    find('.hearing-issue').hidden = !passage;
    const remaining = Math.max(0, Number.isFinite(state.remainingMs) ? state.remainingMs :
      session.conditions.maxDurationMs - Math.max(0, (performance.now() - state.started) - (state.speechWaitMs || 0)));
    setText(find('#elapsed'), minsec(Math.ceil(remaining / 1000) * 1000) + ' left');
  }
  const mode = find('[data-action="toggle-hands-free"]');
  if (mode) {
    mode.disabled = busy || Boolean(!state.handsFree && state.answerCapture?.atLimit);
    mode.setAttribute('aria-pressed', String(Boolean(state.handsFree)));
    setText(mode.lastElementChild, state.handsFree ? 'On' : 'Off');
  }
  labelButton(play, playing ? 'stop' : 'play', playing ? 'Stop audio' : heard ? 'Listen again' : passage ? 'Play passage and question' : 'Play question', icon);
  play.disabled = busy || manualCapture;
  read.disabled = busy;
  find('.hearing-issue').disabled = busy;
  setText(read, (visible ? 'Hide ' : 'Read ') + (passage ? 'passage and question' : 'question'));
  read.setAttribute('aria-expanded', String(visible));
  caption.hidden = !visible;
  find('.sol-on-call').classList.toggle('sol-speaking', playing);
  updateStudentAnswer(root, state, {icon, playing, eligible, passage, automatic, phase, busy});
  for (const button of root.querySelectorAll('.skip-answer button')) button.disabled = busy || manualCapture;
  return newQuestion;
}

export function studentComplete(state, icon, confirmed, recoveryPending) {
  const s = state.current, receipt = studentReceipt(s,{confirmed,recoveryPending});
  const pending = receipt.status === 'pending';
  if (state.publicDemo && !pending) {
    receipt.title = 'Practice conversation saved';
    receipt.message = s.hasRecording ? 'Your recording and answers are saved in this browser on this device.' : 'Your answers are saved in this browser. There is no recorded clip for this attempt.';
  }
  return `<section class="student-result"><div class="result-icon ${pending ? 'pending' : ''}">${icon(pending ? 'clock' : receipt.status === 'submitted' ? 'check' : 'info')}</div>
    <h1>${receipt.title}</h1><p class="student-lead">${receipt.message}</p>
    ${!pending ? `<dl class="receipt-line"><div><dt>Placement reference</dt><dd>${escape(referenceFor(s.id))}</dd></div><div><dt>Answers saved</dt><dd>${s.turns.length}</dd></div></dl>
    <p>${state.publicDemo ? `<a href="/studio?reference=${escape(referenceFor(s.id))}">Review or delete this practice recording in the studio</a>` : 'A teacher can review this practice conversation with your prior coursework in the studio on this computer. No school placement has been submitted.'}</p>
    ${state.invitationId ? '' : '<button class="stu-secondary" data-action="student-new">Return to welcome</button>'}` : '<button class="stu-primary" data-action="student-retry-save">Check saved recording</button>'}</section>`;
}

export function studentInvitationUnavailable(message) {
  return `<section class="student-result"><h1>Check your invitation</h1><p class="student-lead">${escape(message)}</p>
    <button class="stu-secondary" data-action="student-retry-save">Check again</button></section>`;
}

export function studentRecovery(state, icon, minsec) {
  const d = state.recoveryDraft;
  return `<section class="student-result"><div class="result-icon pending">${icon('repeat')}</div><h1>Continue your conversation</h1>
    <p class="student-lead">Your devices are off. ${d ? 'You can reconnect and carry on from your saved question, or finish with the answers you already gave.' : 'Your previous conversation could not be reopened. Check again to see whether it was saved.'}</p>
    ${d ? `<dl class="receipt-line"><div><dt>Recording saved through</dt><dd>${minsec(d.lastDurableMs)}</dd></div><div><dt>Answers saved</dt><dd>${d.checkpoint?.session?.turns?.length || 0}</dd></div></dl>` : ''}
    ${state.recoveryBlockReason || state.recordingWarning ? `<p class="stu-warning" role="status">${escape(state.recoveryBlockReason || state.recordingWarning)}</p>` : ''}
    <div class="step-actions">${d ? `<button class="stu-primary" data-action="prepare-resume" data-id="${escape(d.id)}" ${state.recoveryBlockReason || state.recoveryBusy ? 'disabled' : ''}>Reconnect devices</button>
    <button class="stu-secondary" data-action="finish-recovery" data-id="${escape(d.id)}" ${state.recoveryBusy ? 'disabled' : ''}>Finish with saved answers</button>` : '<button class="stu-primary" data-action="student-retry-save">Check again</button>'}
    ${state.allowNewAttempt ? '<button class="stu-link" data-action="student-new">Start a new conversation</button>' : ''}</div></section>`;
}
