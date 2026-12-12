import test from 'node:test';
import assert from 'node:assert/strict';
import {studentTextVisible, toggleStudentTranscript} from '../src/student-attempt.js';
import {studentDeviceCheck, studentConversation, updateStudentConversation} from '../src/student-view.js';
import {createTurnGuide} from '../src/turn-guide.js';
import {LISTENING_ACTIVITIES, listeningAudioUrl, emptyListeningSupport, readyForListeningReply} from '../src/listening.js';
import {createMicMeter, createVoiceRouting, STUDENT_PROMPTS, solAudioUrl} from '../src/student-audio.js';

function routing(edition, clips) {
  const meta = {'meta[name="habla-voice"]':edition, 'meta[name="habla-voice-clips"]':clips};
  return createVoiceRouting({querySelector:selector=>meta[selector] == null ? null : {content:meta[selector]}});
}

const icon = name => name;

test('hands-free playback requires a separate opt-in and never replaces recording consent', () => {
  const state = {guided:true, cameraReady:true, serviceReady:true};
  const setup = studentDeviceCheck(state,icon);
  assert.match(setup,/id="hands-free" aria-describedby="hands-free-help"/);
  assert.doesNotMatch(setup,/id="hands-free"[^>]*checked/);
  assert.match(setup,/four minutes to think and answer, plus extra time/);
  assert.match(setup,/Start conversation, Sol plays each question automatically/);
  assert.match(setup,/Adults only/);
  const resume = studentDeviceCheck({...state,handsFree:true},icon,true);
  assert.match(resume,/id="hands-free"[^>]*checked/);
  assert.match(resume,/Resume conversation, Sol plays each question automatically/);
  assert.doesNotMatch(resume,/id="record-consent"[^>]*checked/);
  assert.match(resume,/data-action="begin-resume" disabled/);
  for (const other of [{publicDemo:true,guided:true},{guided:false}]) {
    assert.doesNotMatch(studentDeviceCheck(other,icon,true),/hands-free/);
    assert.doesNotMatch(studentConversation(other.publicDemo,false,other.guided),/toggle-hands-free|keep-talking/);
  }
  const interview = studentConversation(false,true,true);
  assert.match(interview,/data-action="toggle-hands-free" aria-pressed="false"/);
  assert.match(interview,/data-action="keep-talking" hidden/);
  assert.match(interview,/id="answer-guidance" role="status" aria-atomic="true"/);
  assert.doesNotMatch(interview,/<video/);
});

function conversationFixture() {
  const ownerDocument = {}, nodes = new Map();
  const get = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      dataset:{}, firstElementChild:{}, lastElementChild:{}, classList:{toggle(){}},
      setAttribute(key,value){this[key]=value;}, removeAttribute(key){delete this[key];},
      focus(){ownerDocument.activeElement=this;}
    });
    return nodes.get(selector);
  };
  const skip = [get('unknown'), get('not-learned')];
  const root = {dataset:{},ownerDocument,querySelector:get,querySelectorAll:()=>skip};
  const state = {
    current:{id:'fictional',turns:[],conditions:{maxDurationMs:240000},currentPrompt:{id:'opening',es:'¿Cómo estás?'}},
    guided:true,handsFree:true,turnPhase:'listening',autoCapture:true,answerCapture:{atLimit:false},
    localSpeechAvailable:true,conditions:{localAudioPlayed:true},remainingMs:211100
  };
  const update = (patch={},playing=false) => {
    Object.assign(state,patch);
    return updateStudentConversation(root,state,{icon,playing,minsec:ms=>String(ms/1000)});
  };
  return {state,get,update,skip,reply:get('#send-reply'),play:get('#student-play'),
    keep:get('[data-action="keep-talking"]'),mode:get('[data-action="toggle-hands-free"]'),ownerDocument};
}

test('automatic recording allows replay, manual submit and skipping even before speech', () => {
  const {get,update,skip,reply,play,mode,keep} = conversationFixture();
  assert.equal(update(),true);
  assert.equal(get('#elapsed').textContent,'212 left');
  assert.equal(mode['aria-pressed'],'true');
  for (const phase of ['listening','speaking','quiet','pause']) {
    assert.equal(update({turnPhase:phase,turnCountdown:3}),false);
    assert.equal(get('.student-answer').dataset.signal,phase);
    assert.equal(reply.lastElementChild.textContent,'Submit my answer');
    for (const control of [reply,play,mode,...skip]) assert.equal(control.disabled,false);
    assert.equal(keep.hidden,phase!=='pause');
  }
  update({answerCapture:null,localSpeechAvailable:false,turnPhase:'listening'});
  assert.equal(reply.disabled,false);
  assert.equal(reply.lastElementChild.textContent,'Submit my answer');
});

test('pause countdown keeps a stable spoken instruction and returns focus when cancelled', () => {
  const {get,update,keep,ownerDocument,reply} = conversationFixture();
  update({turnPhase:'pause',turnCountdown:3});
  const message = get('#answer-guidance').textContent;
  assert.match(message,/Speak again or choose Keep talking/);
  keep.focus();
  for (const seconds of [2,1]) {
    update({turnCountdown:seconds});
    assert.equal(get('.student-answer h3').textContent,'Sending in '+seconds+'…');
    assert.equal(get('#answer-guidance').textContent,message);
    assert.equal(ownerDocument.activeElement,keep);
  }
  update({turnPhase:'listening',turnHint:'Take your time.'});
  assert.equal(keep.hidden,true);
  assert.equal(ownerDocument.activeElement,reply);
  assert.equal(get('#answer-guidance').textContent,'Take your time.');
});

test('speech and Keep talking both cancel automatic submission while preserving the manual button', () => {
  const {state,update,keep,reply} = conversationFixture();
  let scheduled, time = 0, sent = 0, resets = 0;
  state.route = 'conversation';
  state.answerCapture.resetInactivity = () => resets++;
  const guide = createTurnGuide({state,render:()=>update(),available:()=>true,submit:()=>sent++,
    schedule:fn=>{scheduled=fn;},cancel:()=>{},now:()=>time});
  for (const speak of [true,false]) {
    guide.activity(state.answerCapture,{type:'pause',speechMs:1350});
    const oldTick = scheduled;
    assert.equal(keep.hidden,false);
    if (speak) guide.activity(state.answerCapture,{type:'speaking'});
    else guide.keepTalking();
    assert.equal(keep.hidden,true);
    assert.equal(reply.disabled,false);
    time+=2600;
    oldTick();
  }
  assert.equal(sent,0);
  assert.equal(resets,1);
});

test('guided manual mode allows replay or passing, while busy and unfinished passages still gate submission', () => {
  const {state,get,update,play,reply,mode,keep,skip} = conversationFixture();
  update({handsFree:false,autoCapture:false,turnPhase:'manual'});
  assert.equal(mode['aria-pressed'],'false');
  assert.equal(reply.disabled,false);
  for (const control of [play,mode,...skip]) assert.equal(control.disabled,false);
  for (const phase of ['starting','saving']) {
    update({handsFree:true,autoCapture:true,turnPhase:phase});
    for (const control of [play,get('#student-read'),mode,reply,...skip]) assert.equal(control.disabled,true);
    assert.equal(keep.hidden,true);
  }
  state.current.currentPrompt = {id:'listen-garden',listening:LISTENING_ACTIVITIES[0],listeningSupport:emptyListeningSupport()};
  update({turnPhase:'prompt',answerCapture:null,autoCapture:false},true);
  assert.equal(reply.disabled,true);
  assert.equal(play.disabled,false);
  update({turnPhase:'idle'});
  assert.equal(reply.disabled,true);
  state.current.currentPrompt.listeningSupport.completions=1;
  update({turnPhase:'listening',autoCapture:true});
  assert.equal(reply.disabled,false);
  reply.focus();
  update({busy:true,turnPhase:'saving'});
  assert.equal(reply['aria-disabled'],'true');
  assert.equal(keep.hidden,true);
});

test('the local voice opt-in resolves only known Sol and listening assets', () => {
  const local = routing('elevenlabs-v1'), original = routing();
  const requested = local.forStart();
  const urls = [
    ...['greeting', ...STUDENT_PROMPTS.keys()].map(id=>[id, 'sol-' + id, solAudioUrl(id)]),
    ...LISTENING_ACTIVITIES.map(({id})=>[id, 'listening-' + id, listeningAudioUrl(id)])
  ];
  assert.equal(urls.length, 16);
  for (const [id, filename, legacy] of urls) {
    assert.equal(local.url(id), '/assets/local-voice/' + filename + '.mp3');
    assert.equal(original.url(id), legacy);
    assert.equal(original.url(id, requested), legacy);
    assert.equal(local.url(id, {}), legacy);
    assert.equal(local.url(id, original.forStart()), legacy);
    assert.equal(routing('unsupported').url(id), legacy);
  }
  assert.equal(local.url('../private'), null);
  assert.equal(local.url('listen-garden'), null);
});

test('partial voice selection survives new clips, invitations, and sessions restored without an edition', () => {
  const partial = routing('elevenlabs-v1', ' greeting, opening, opening, garden-v1, invalid ');
  const full = routing('elevenlabs-v1');
  const invitation = partial.forStart({invited:true, studentStarted:false});
  assert.deepEqual(invitation, {voiceEdition:'elevenlabs-v1',voiceClips:['greeting','opening','garden-v1']});
  assert.deepEqual(full.forStart(invitation), invitation);
  assert.equal(full.url('greeting',invitation), '/assets/local-voice/sol-greeting.mp3');
  assert.equal(full.url('future',invitation), solAudioUrl('future'));
  assert.equal(full.url('voices-v1',invitation), listeningAudioUrl('voices-v1'));
  assert.equal(partial.url('future',full.forStart()), solAudioUrl('future'));
  assert.equal(routing('elevenlabs-v1','').url('opening'), solAudioUrl('opening'));
  const legacy = full.forStart({invited:true,studentStarted:true});
  assert.equal(full.url('greeting',legacy), solAudioUrl('greeting'));
  assert.equal(full.bundled(legacy), false);
  assert.equal(full.bundled({}), false);
});

test('closing a question or passage keeps its reading evidence and the answer available', () => {
  for (const passage of [false, true]) {
    const prompt = {id:'fictional-question'};
    if (passage) Object.assign(prompt, {listening:{}, listeningSupport:emptyListeningSupport()});
    const current = {id:'fictional-attempt', turns:[], currentPrompt:prompt, conditions:{}};
    const state = {current, conditions:{}};
    assert.equal(studentTextVisible(state), false);
    if (passage) assert.equal(readyForListeningReply(prompt), false);
    toggleStudentTranscript(state);
    assert.equal(studentTextVisible(state), true);
    toggleStudentTranscript(state);
    assert.equal(studentTextVisible(state), false);
    assert.equal(readyForListeningReply(prompt), true);
    assert.equal(state.conditions.captionsRevealed, true);
    assert.equal(current.conditions.questionTextVisible, true);
    if (passage) assert.equal(prompt.listeningSupport.transcriptShown, true);
    toggleStudentTranscript(state);
    assert.equal(studentTextVisible(state), true);
    toggleStudentTranscript(state);
    // A later occurrence of the same prompt has its own disclosure state.
    current.turns.push({});
    assert.equal(studentTextVisible(state), true);
  }
});

function meterFixture(reduced) {
  let frame, time = 0, amplitude = 0, closed = 0;
  const analyser = {getFloatTimeDomainData(samples) { samples.fill(amplitude); }};
  const browser = {
    AudioContext: class {
      createAnalyser() { return analyser; }
      createMediaStreamSource() { return {connect(target) { assert.equal(target, analyser); }}; }
      async resume() {}
      async close() { closed++; }
    },
    matchMedia: () => ({matches:reduced}),
    requestAnimationFrame(draw) { frame = draw; return 1; },
    cancelAnimationFrame() { frame = null; }
  };
  const values = [], label = {}, meter = {};
  meter.firstElementChild = {parentElement:meter, style:{set transform(value) { values.push(value); }}};
  const controller = createMicMeter(browser);
  return {controller, meter, label, values, get closed() { return closed; },
    sample(level) { amplitude = level; time += 50; frame?.(time); }};
}

test('the mic check distinguishes silence and brief peaks from sustained input, and releases its graph', () => {
  const f = meterFixture(false), stream = {};
  f.controller.attach(stream, f.meter, f.label);
  f.sample(0); f.sample(0); f.sample(0);
  assert.deepEqual(f.values, ['scaleX(0.00)']);
  f.sample(.1); f.sample(0); f.sample(.1); f.sample(.1);
  assert.match(f.label.textContent, /test your microphone/);
  f.sample(.1);
  assert.equal(f.label.textContent, 'Microphone input detected');
  f.controller.attach(stream, f.meter, f.label);
  assert.equal(f.closed, 0);
  f.controller.stop(); f.controller.stop();
  const writes = f.values.length;
  f.sample(0);
  assert.equal(f.values.length, writes);
  assert.equal(f.closed, 1);
});

test('the reduced-motion mic check gives a steady confirmation and resets on a new input', () => {
  const f = meterFixture(true);
  f.controller.attach({}, f.meter, f.label);
  f.sample(0); f.sample(.12); f.sample(.2); f.sample(.05); f.sample(0); f.sample(.24);
  assert.deepEqual(f.values, ['scaleX(0)', 'scaleX(1)']);
  assert.equal(f.label.textContent, 'Microphone input detected');
  f.controller.attach({}, f.meter, f.label);
  f.sample(0);
  assert.match(f.label.textContent, /test your microphone/);
  assert.equal(f.values.at(-1), 'scaleX(0)');
  f.controller.stop();
});

test('an unavailable input meter gives an honest device message and keeps the page usable', () => {
  const label = {}, meter = {firstElementChild:{}};
  meter.firstElementChild.parentElement = meter;
  const controller = createMicMeter({});
  controller.attach({}, meter, label);
  assert.equal(meter.hidden, true);
  assert.match(label.textContent, /level check is unavailable/);
  controller.stop();
});
