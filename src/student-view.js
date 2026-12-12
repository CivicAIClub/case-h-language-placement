import {referenceFor, studentReceipt, studentQuestionKey, studentTextVisible} from './student-attempt.js';
import {readyForListeningReply} from './listening.js';
import {STUDENT_GUIDES, studentGuide, GUIDE_STATUS} from './student-call.js';
import {YEAR_OPTIONS, LAST_COURSE_OPTIONS, HOME_OPTIONS, SCHOOL_MAX} from './student-report.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const stepNames = ['Welcome','About you','Device check','Conversation','Finish'];
const stepFor = {intake:0, about:1, setup:2, conversation:3, recovery:3, resume:3, saving:4, complete:4};
const soundBars = '<span class="sound-bars" aria-hidden="true"><i></i><i></i><i></i></span>';
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

// A frame the app fills with a live guide (see createGuideMounts in student-call.js).
function guideSlot(guideId, state, className) {
  return `<div class="${className}" data-guide-slot data-guide="${escape(guideId)}" data-guide-state="${state}"></div>`;
}

function helpDialog() {
  return `<dialog id="student-help" class="student-dialog" aria-labelledby="help-title">
    <form method="dialog"><button class="student-close" aria-label="Close help">×</button></form>
    <h2 id="help-title">Placement help</h2>
    <h3>If you’re new to Spanish</h3><p>Use the Spanish you know. For an unfamiliar question, choose “I don’t understand” or “I haven’t learned this yet.”</p>
    <h3>If a device won’t connect</h3><p>Allow camera and microphone access in your browser’s site settings. Close any other app using the camera, then try the device check again.</p>
    <h3>If you can’t hear your guide</h3><p>Check your volume or headphones, then select Play question. You can also read the Spanish question or passage.</p>
    <h3>If you get disconnected</h3><p>Reopen or reload this tab on the same device. If a recording was saved, you can continue from the last saved point.</p>
    <form method="dialog"><button class="stu-primary">Got it</button></form></dialog>`;
}

export function studentProgress(route, icon) {
  const step = stepFor[route] ?? 0;
  return stepNames.map((label, i) => `<li class="${i < step ? 'done' : i === step ? 'current' : ''}" ${i === step ? 'aria-current="step"' : ''}>
    <span class="step-mark" aria-hidden="true">${i < step ? icon('check') : i+1}</span><span class="step-name">${label}</span></li>`).join('');
}

// The page frame: crimson band, the school's name in the serif, then the placement steps.
export function studentShell() {
  return `<div class="student-site">
    <div class="pf-band" aria-hidden="true"></div>
    <header class="pf-header student-header"><span class="pf-wordmark"><span class="pf-wordmark-name">Pomfret</span><span class="pf-wordmark-unit">World Languages · Spanish Placement</span></span>
      <button type="button" class="help-trigger" data-action="student-help"><span aria-hidden="true">?</span><span class="help-word">Help</span></button></header>
    <main id="main" tabindex="-1"><nav aria-label="Placement progress" class="placement-progress"><ol></ol></nav>
    <div id="student-content"></div></main>
    <footer class="pf-footer student-footer"><span>Built by the Civic AI Club</span></footer>${helpDialog()}</div>`;
}

// The three guides, live, as a choice. The chosen one says hello when it is picked.
function guidePicker(chosen) {
  const guide = studentGuide(chosen);
  return `<div class="guide-picker"><fieldset class="guide-choice"><legend class="pf-label">Choose your guide</legend>
    <div class="guide-options">${STUDENT_GUIDES.map(option => `<label class="guide-option">
      <input type="radio" name="student-guide" value="${option.id}" ${option.id === guide.id ? 'checked' : ''}>
      ${guideSlot(option.id, option.id === guide.id ? 'greeting' : 'idle', 'guide-option-art')}
      <span class="guide-option-text"><span class="guide-option-name">${option.name}</span><span class="guide-option-kind">${capital(option.animal)}</span></span>
      <span class="guide-option-mark" aria-hidden="true">${option.id === guide.id ? 'Your guide' : 'Choose'}</span></label>`).join('')}</div></fieldset>
    <div class="guide-greeting"><p class="guide-hello" lang="es">¡Hola! Soy <span data-guide-name>${guide.name}</span>.</p>
      <button class="hear-guide" data-action="play-greeting" aria-pressed="false" aria-label="Hear ${guide.name}’s greeting">${soundBars}<span>Hear ${guide.name}</span></button></div></div>`;
}

// Keep the live guides in place when the student picks another one.
export function updateGuidePicker(root, chosen) {
  const guide = studentGuide(chosen);
  for (const option of root.querySelectorAll('.guide-option')) {
    const input = option.querySelector('input');
    input.checked = input.value === guide.id;
    option.querySelector('.guide-option-mark').textContent = input.checked ? 'Your guide' : 'Choose';
  }
  for (const name of root.querySelectorAll('[data-guide-name]')) name.textContent = guide.name;
  const hear = root.querySelector('[data-action="play-greeting"]');
  if (hear) {
    hear.querySelector('span:last-child').textContent = 'Hear ' + guide.name;
    hear.setAttribute('aria-label', `Hear ${guide.name}’s greeting`);
    hear.setAttribute('aria-pressed', 'false');
  }
  const lead = root.querySelector('[data-guide-lead]');
  if (lead) lead.textContent = guide.name;
}

export function studentWelcome(icon, invitation, publicDemo = false, chosen) {
  const guide = studentGuide(chosen);
  return `<section class="welcome-sheet"><div class="welcome-copy">
    ${invitation ? `<p class="invited-name">Welcome, ${escape(invitation.learner.name)}.</p>` : ''}
    <h1>Spanish placement</h1>
    <p class="student-lead">${publicDemo ? 'Try a practice conversation in Spanish with a guide you choose. Your recording and answers stay in this browser.' : 'Have a short video conversation in Spanish with a guide you choose. It helps your teacher find a class that fits what you already know.'}</p>
    <ul class="welcome-facts"><li>${icon('clock')}<span>Up to 4 minutes</span></li><li>${icon('mic')}<span>Speaking and listening</span></li></ul></div>
    ${guidePicker(guide.id)}
    <div class="welcome-start"><div class="welcome-start-row"><button class="stu-primary" data-action="start-intake">Get started ${icon('arrow')}</button>
    <p class="welcome-with">You’ll talk with <strong data-guide-lead>${guide.name}</strong>.</p></div>
    ${publicDemo ? '<a href="/case-h-language-placement/studio" class="sample-link">Explore a fictional example without recording</a>' : ''}</div></section>
    <section class="student-before" aria-labelledby="before-title"><h2 id="before-title">Before you begin</h2>
      <div><details><summary>What will I need?</summary><p>Find a quiet spot with a camera, microphone and sound. You’ll check them before your conversation begins.</p></details>
      <details><summary>What if I’m new to Spanish?</summary><p>You can start at any level. Answer in your own words, replay a question, or tell your guide you haven’t learned something yet.</p></details>
      <details><summary>Who decides my placement?</summary><p>${publicDemo ? 'This is a demonstration. For an actual placement, a Spanish teacher would review your conversation and previous coursework.' : 'A Spanish teacher reviews your recording alongside your previous coursework and chooses your course.'}</p></details></div></section>`;
}

export function studentDeviceCheck(state, icon, resume = false, chosen) {
  const ready = state.cameraReady, consent = Boolean(state.studentConsent), guide = studentGuide(chosen);
  const heading = resume ? 'Reconnect your devices' : 'Check your devices';
  const start = resume ? 'Resume conversation' : 'Start conversation';
  return `<section class="student-step"><h1>${heading}</h1><p class="student-lead">${resume ? 'Your earlier answers are saved. Recording starts again when you choose Resume conversation.' : `Check your picture and sound. ${guide.name} asks the first question when you start, and the four-minute timer starts then too.`}</p>
    <div class="device-grid"><div class="device-picture"><video id="camera-preview" muted autoplay playsinline aria-label="Your camera preview"></video>
      ${ready ? '' : `<div class="camera-placeholder">${icon('camera')}<strong>Camera preview</strong><span>Your picture will appear here.</span></div>`}
      <span class="camera-caption"><i class="${ready ? 'ready' : ''}"></i>${ready ? 'Camera on · preview only' : 'Camera off'}</span></div>
    <div class="device-controls"><h2>Camera and microphone</h2><p>Allow both devices in your browser, then say a few words to check your microphone.</p>
      <button class="stu-secondary" data-action="enable-media">${icon('camera')}${ready ? 'Reconnect devices' : 'Connect my devices'}</button>
      ${ready ? `<div class="level-check"><span id="student-mic-meter" aria-hidden="true"><i></i></span><span id="mic-feedback" role="status"></span></div>` : ''}
      ${state.mediaError ? `<p class="stu-warning" role="alert">${escape(state.mediaError)}</p>` : ''}
      <div class="device-speaker">${guideSlot(guide.id, 'idle', 'speaker-guide')}<div><h3>Speaker check</h3><p>Turn your sound on and listen to ${guide.name}.</p>
        <button class="stu-link" data-action="play-greeting" aria-pressed="false" aria-label="Hear ${guide.name}’s greeting">${icon('sound')}<span>Hear ${guide.name}</span></button></div></div></div></div>
    <div class="record-permission"><label><input type="checkbox" id="record-consent" ${consent ? 'checked' : ''}><span>${state.publicDemo ? 'I agree to save this practice recording in my browser.' : 'I agree to have my conversation recorded for faculty review.'}</span></label>
    <p>${state.publicDemo ? 'Only a consenting adult should record this demo. Use fictional answers. You can review your recording in the studio on this browser.' : 'For this local walkthrough, only a consenting adult should record. Video, audio and speech processing stay on this computer.'}</p></div>
    ${state.storageWarning || state.recordingWarning ? `<p class="stu-warning" role="status">${escape(state.storageWarning || state.recordingWarning)}</p>` : ''}
    ${state.serviceReady ? '' : '<button class="stu-secondary" data-action="student-reconnect">Check connection</button>'}
    <div class="step-actions"><button class="stu-primary" data-action="${resume ? 'begin-resume' : 'begin-session'}" ${ready && consent && state.serviceReady ? '' : 'disabled'}>${start} ${icon('arrow')}</button>
    <button class="stu-link" data-action="${resume ? 'open-recovery' : 'nav'}" ${resume ? 'data-id="'+escape(state.recoveryId)+'"' : 'data-route="about"'}>${resume ? 'Back to saved conversation' : 'Back to About you'}</button></div></section>`;
}

const ABOUT_ERRORS = {
  years:'Choose how many years of Spanish classes you’ve had.',
  lastCourse:'Choose the last Spanish course you finished.',
  homeSpanish:'Choose whether you speak Spanish at home.'
};
function choiceList(options, value) {
  return options.map(option => `<option value="${option.value}" ${String(value ?? '') === option.value ? 'selected' : ''}>${option.label}</option>`).join('');
}
function aboutError(field, missing) {
  return missing.includes(field) ? `<p class="stu-warning about-error" id="about-${field}-error">${ABOUT_ERRORS[field]}</p>` : '';
}
function invalid(field, missing) {
  return missing.includes(field) ? `aria-invalid="true" aria-describedby="about-${field}-error"` : '';
}

// "About you": a short step before the device check. Not a <form>, so Enter in the school
// box can never submit the page and put the answers in the address bar.
export function studentAbout(icon, {draft = {}, missing = [], note = false} = {}) {
  if (note) {
    return `<section class="student-step about-note"><h1>You’ll start in Spanish 1</h1>
      <p class="student-lead">Thanks for telling us. Spanish 1 is made for students who are new to Spanish, so you don’t need to have the conversation. A Spanish teacher confirms every placement.</p>
      <p>You can close this page now. If you’d still like to try the conversation, you’re welcome to.</p>
      <div class="step-actions"><button class="stu-link about-anyway" data-action="about-anyway">Have the conversation anyway ${icon('arrow')}</button>
      <button class="stu-link" data-action="about-change">Change my answers</button></div></section>`;
  }
  return `<section class="student-step about-step"><h1>About you</h1>
    <p class="student-lead">A few quick questions about your Spanish so far. Your teacher sees your answers next to your conversation.</p>
    ${missing.length ? `<p class="stu-warning" role="alert">Answer the questions marked below to continue.</p>` : ''}
    <div class="about-form" role="group" aria-label="About you">
      <div class="about-field"><label for="about-years">Years of Spanish classes</label>
        <select class="pf-select" id="about-years" name="years" ${invalid('years', missing)}><option value="">Choose one</option>${choiceList(YEAR_OPTIONS, draft.years)}</select>${aboutError('years', missing)}</div>
      <div class="about-field"><label for="about-course">Last Spanish course you finished</label>
        <select class="pf-select" id="about-course" name="lastCourse" ${invalid('lastCourse', missing)}><option value="">Choose one</option>${choiceList(LAST_COURSE_OPTIONS, draft.lastCourse)}</select>${aboutError('lastCourse', missing)}</div>
      <div class="about-field"><label for="about-school">Your last school <span class="about-optional">(optional)</span></label>
        <input class="pf-input" id="about-school" name="lastSchool" maxlength="${SCHOOL_MAX}" autocomplete="off" value="${escape(draft.lastSchool)}"></div>
      <fieldset class="about-field about-home" ${invalid('homeSpanish', missing)}><legend>Do you speak Spanish at home?</legend>
        <div class="about-choices">${HOME_OPTIONS.map(option => `<label class="about-choice"><input type="radio" name="homeSpanish" value="${option.value}" ${draft.homeSpanish === option.value ? 'checked' : ''}><span>${option.label}</span></label>`).join('')}</div>
        ${aboutError('homeSpanish', missing)}</fieldset>
    </div>
    <div class="step-actions"><button class="stu-primary" data-action="about-continue">Continue ${icon('arrow')}</button>
    <button class="stu-link" data-action="nav" data-route="intake">Back to welcome</button></div></section>`;
}

// The kind early finish: the guide thanks the student for a moment before the finish screen.
export const EARLY_THANKS = '¡Muchas gracias por tu tiempo! Hasta pronto.';
export function updateStudentThanks(root) {
  if (!root) return;
  const caption = document.getElementById('student-question-text');
  if (caption && caption.dataset.thanks !== 'true') {
    caption.dataset.thanks = 'true';
    caption.innerHTML = `<p lang="es">${escape(EARLY_THANKS)}</p>`;
  }
  if (caption) caption.hidden = false;
  const status = root.querySelector('#guide-status');
  if (status) { setText(status.lastElementChild, 'Saying thanks'); status.classList.remove('is-speaking'); }
  // The question and answer controls step aside: there is nothing left to answer.
  root.classList.add('is-thanking');
  setText(root.querySelector('#question-number'), 'All done');
  const title = root.querySelector('#student-prompt-title');
  if (title) { setText(title, 'Thank you'); title.removeAttribute('lang'); }
  setText(root.querySelector('.question-instruction'), 'Your conversation is finishing. Your answers are being saved.');
  setText(root.querySelector('.student-answer h3'), 'Nothing more to answer');
  setText(root.querySelector('#answer-guidance'), 'You’ll see the finish screen in a moment.');
  for (const button of root.querySelectorAll('.call-panel button, .skip-answer button, .interview-foot button')) button.disabled = true;
}

// The conversation as a video call: the guide fills most of the stage, the student's own
// camera is a tile beside it, and the Spanish text appears as captions under the guide when
// the student chooses Read question. The answer button and the two "unfamiliar" choices share
// one block (.student-answer), so on a phone student.css can keep that block on screen.
export function studentConversation(publicDemo = false, chosen) {
  const guide = studentGuide(chosen);
  return `<section class="student-interview"><div class="interview-heading"><h1>Conversation with ${guide.name}</h1>
    <p class="interview-time"><span class="record-dot" aria-hidden="true"></span><span class="interview-time-label">Recording</span><span id="elapsed"></span></p></div>
    <div class="call-grid"><div class="call-main">
      <figure class="call-tile call-guide-tile">${guideSlot(guide.id, 'listening', 'call-guide')}
        <figcaption class="call-plate"><span class="call-name">${guide.name}</span><span class="call-status" id="guide-status">${soundBars}<span>Listening</span></span></figcaption></figure>
      <div id="student-question-text" class="call-captions" hidden></div></div>
      <figure class="call-tile call-you-tile"><video id="camera-preview" muted playsinline autoplay aria-label="Your camera"></video>
        <figcaption class="call-plate call-plate--you"><span class="call-you">You</span><span class="call-status">Recording</span></figcaption></figure>
    </div>
    <div class="call-panel"><div class="question-area"><p class="question-turn" id="question-number"></p>
      <h2 id="student-prompt-title" tabindex="-1" aria-describedby="question-number"></h2>
      <p class="question-instruction"></p>
      <div class="student-play-actions"><button class="stu-audio" id="student-play"><span aria-hidden="true"></span><span></span></button>
      <button class="stu-link" id="student-read" aria-controls="student-question-text"></button></div>
      <button class="stu-link hearing-issue" data-action="audio-issue" hidden>I can’t hear the passage</button></div>
    <div class="student-answer"><div class="answer-copy"><h3>Your answer</h3><p id="answer-guidance" role="status"></p></div>
      <button class="stu-primary" id="send-reply" data-action="send-reply" aria-describedby="answer-guidance"><span aria-hidden="true"></span><span></span></button>
      <div class="skip-answer" role="group" aria-labelledby="skip-label"><span id="skip-label">If this is unfamiliar</span><button class="stu-link" data-action="unknown">I don’t understand</button><button class="stu-link" data-action="not-learned">I haven’t learned this yet</button></div></div></div>
    <div class="interview-foot"><span id="recording-durability"></span><button class="stu-link" data-action="student-finish">Finish early</button></div></section>
    <dialog id="finish-dialog" class="student-dialog" aria-labelledby="end-title"><h2 id="end-title">Finish your conversation?</h2><p>Your camera and microphone will stop. ${publicDemo ? 'Your practice answers will be saved in this browser.' : 'The answers recorded so far will be saved for faculty review.'}</p>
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

function updateStudentAnswer(root, state, {icon, playing, eligible, passage, guide}) {
  const reply = root.querySelector('#send-reply');
  let title = 'Your answer';
  let label = state.localSpeechAvailable ? 'Start my answer' : 'Continue after speaking';
  let guidance;
  if (state.speechRequest) {
    label = 'Saving your answer…';
    guidance = 'Your answer is being saved on this computer.';
  } else if (state.answerCapture) {
    label = 'Submit my answer';
    title = state.answerCapture.atLimit ? 'Your answer is ready' : 'Your microphone is listening';
    guidance = state.answerCapture.atLimit ? 'Your 45-second answer is ready. Select Submit my answer to continue.' :
      'Speak in Spanish. Select Submit my answer when you’re finished.';
  } else if (playing) {
    guidance = passage ? 'Listen to the passage. You can answer after the audio stops.' : `Listen to ${guide.name}. You can answer after the audio stops.`;
  } else if (!eligible && state.autoplayBlocked) {
    guidance = passage ? 'Your browser kept the sound off. Select Play passage and question to listen.' : `Your browser kept the sound off. Select Play question to hear ${guide.name}.`;
  } else if (!eligible) {
    guidance = passage ? 'Play the full passage or read it before answering.' : `${guide.name} will ask the question out loud. You can also read it.`;
  } else {
    guidance = state.localSpeechAvailable ? 'Select Start my answer when you’re ready to speak.' :
      'Say your answer in Spanish, then continue. Your microphone is recording.';
  }
  if (state.busy && !state.speechRequest) label = 'Please wait…';
  setText(root.querySelector('.student-answer h3'), title);
  setText(root.querySelector('#answer-guidance'), guidance);
  labelButton(reply, state.answerCapture ? 'check' : 'mic', label, icon);
  reply.disabled = playing || !eligible;
  // The click handler already blocks a busy submission. Keep its button focused while it saves.
  reply.setAttribute('aria-disabled', String(reply.disabled || state.busy));
}

// Keep the live video, the guide, native controls and focus in place while the audio or
// answer state changes.
export function updateStudentConversation(root, state, {icon, minsec, playing, guideState, chosen}) {
  const session = state.current, prompt = session.currentPrompt, passage = prompt.listening;
  const guide = studentGuide(chosen);
  const find = selector => root.querySelector(selector);
  const play = find('#student-play'), read = find('#student-read');
  const caption = document.getElementById('student-question-text'), title = find('#student-prompt-title');
  const key = studentQuestionKey(session), newQuestion = root.dataset.question !== key;
  const heard = passage ? prompt.listeningSupport.starts > 0 : state.conditions.localAudioPlayed;
  const visible = studentTextVisible(state);
  const eligible = passage ? readyForListeningReply(prompt) : heard || state.conditions.captionsRevealed;
  const recording = Boolean(state.answerCapture);
  if (newQuestion) {
    root.dataset.question = key;
    setText(find('#question-number'), 'Question ' + (session.turns.length + 1));
    setText(title, passage ? passage.title : `Listen to ${guide.name}’s question`);
    if (passage) title.lang = 'es'; else title.removeAttribute('lang');
    setText(find('.question-instruction'), passage ? 'Listen to the two voices and the question at the end. You can play it again or read along.' : 'You can play it again or read along in Spanish.');
    caption.innerHTML = (passage ? passage.lines.map(line => `<p lang="es"><strong>${escape(line.speaker)}</strong> ${escape(line.text)}</p>`).join('') : '') + `<p lang="es">${escape(prompt.es)}</p>`;
    play.dataset.action = passage ? 'play-listening' : 'student-question';
    read.dataset.action = passage ? 'show-listening-text' : 'show-question';
    find('.hearing-issue').hidden = !passage;
    const remaining = Math.max(0, session.conditions.maxDurationMs - Math.max(0, (performance.now() - state.started) - (state.speechWaitMs || 0)));
    setText(find('#elapsed'), minsec(Math.ceil(remaining / 1000) * 1000) + ' left');
  }
  labelButton(play, playing ? 'stop' : 'play', playing ? 'Stop audio' : heard ? 'Play again' : passage ? 'Play passage and question' : 'Play question', icon);
  play.disabled = recording || state.busy;
  setText(read, (visible ? 'Hide ' : 'Read ') + (passage ? 'passage and question' : 'question'));
  read.setAttribute('aria-expanded', String(visible));
  caption.hidden = !visible;
  const status = find('#guide-status');
  if (status) {
    setText(status.lastElementChild, GUIDE_STATUS[guideState] || 'Listening');
    status.classList.toggle('is-speaking', guideState === 'speaking');
  }
  updateStudentAnswer(root, state, {icon, playing, eligible, passage, guide});
  for (const button of root.querySelectorAll('.skip-answer button')) button.disabled = state.busy || recording;
  return newQuestion;
}

export function studentSaving() {
  return `<section class="student-result" role="status"><div class="result-body"><h1>Saving your conversation</h1>
    <p class="student-lead">Recording has stopped. Keep this page open while your answers and recording are saved.</p></div></section>`;
}

export function studentComplete(state, icon, confirmed, recoveryPending, chosen) {
  const s = state.current, receipt = studentReceipt(s,{confirmed,recoveryPending});
  const pending = receipt.status === 'pending', guide = studentGuide(chosen);
  if (state.publicDemo && !pending) {
    receipt.title = 'Practice conversation saved';
    receipt.message = s.hasRecording ? 'Your recording and answers are saved in this browser on this device.' : 'Your answers are saved in this browser. There is no recorded clip for this attempt.';
  }
  return `<section class="student-result ${pending ? '' : 'student-result--guide'}">${pending ? `<div class="result-icon pending">${icon('clock')}</div>` :
    `<figure class="result-guide">${guideSlot(guide.id, 'goodbye', 'result-guide-art')}<figcaption><span class="call-name">${guide.name}</span><span lang="es">¡Hasta pronto!</span></figcaption></figure>`}
    <div class="result-body"><h1>${receipt.title}</h1>${s.earlyFinish && !pending ? `<p class="student-lead early-note">You told ${guide.name} that two questions in a row were new to you, so ${guide.name} stopped there instead of asking harder ones. That’s completely fine, and it helps your teacher find the right class.</p>` : ''}<p class="student-lead">${receipt.message}</p>
    ${!pending ? `<dl class="receipt-line"><div><dt>Placement reference</dt><dd>${escape(referenceFor(s.id))}</dd></div><div><dt>Answers saved</dt><dd>${s.turns.length}</dd></div></dl>
    <p>${state.publicDemo ? '<a href="/case-h-language-placement/studio">Open the studio to review this practice attempt</a>' : 'Your teacher will consider your conversation and your prior coursework. Your course is decided after that review.'}</p>
    ${state.invitationId ? '' : '<button class="stu-secondary" data-action="student-new">Return to welcome</button>'}` : '<button class="stu-primary" data-action="student-retry-save">Check saved recording</button>'}</div></section>`;
}

export function studentInvitationUnavailable(message) {
  return `<section class="student-result"><div class="result-body"><h1>Check your invitation</h1><p class="student-lead">${escape(message)}</p>
    <button class="stu-secondary" data-action="student-retry-save">Check again</button></div></section>`;
}

export function studentRecovery(state, icon, minsec) {
  const d = state.recoveryDraft;
  return `<section class="student-result"><div class="result-icon pending">${icon('repeat')}</div><div class="result-body"><h1>Continue your conversation</h1>
    <p class="student-lead">Your devices are off. ${d ? 'You can reconnect and carry on from your saved question, or finish with the answers you already gave.' : 'Your previous conversation could not be reopened. Check again to see whether it was saved.'}</p>
    ${d ? `<dl class="receipt-line"><div><dt>Recording saved through</dt><dd>${minsec(d.lastDurableMs)}</dd></div><div><dt>Answers saved</dt><dd>${d.checkpoint?.session?.turns?.length || 0}</dd></div></dl>` : ''}
    ${state.recoveryBlockReason || state.recordingWarning ? `<p class="stu-warning" role="status">${escape(state.recoveryBlockReason || state.recordingWarning)}</p>` : ''}
    <div class="step-actions">${d ? `<button class="stu-primary" data-action="prepare-resume" data-id="${escape(d.id)}" ${state.recoveryBlockReason || state.recoveryBusy ? 'disabled' : ''}>Reconnect devices</button>
    <button class="stu-secondary" data-action="finish-recovery" data-id="${escape(d.id)}" ${state.recoveryBusy ? 'disabled' : ''}>Finish with saved answers</button>` : '<button class="stu-primary" data-action="student-retry-save">Check again</button>'}
    ${state.allowNewAttempt ? '<button class="stu-link" data-action="student-new">Start a new conversation</button>' : ''}</div></div></section>`;
}
