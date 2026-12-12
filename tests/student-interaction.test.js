import test from 'node:test';
import assert from 'node:assert/strict';
import {studentTextVisible, toggleStudentTranscript} from '../src/student-attempt.js';
import {LISTENING_ACTIVITIES, listeningAudioUrl, emptyListeningSupport, readyForListeningReply} from '../src/listening.js';
import {createMicMeter, createVoiceRouting, STUDENT_PROMPTS, solAudioUrl} from '../src/student-audio.js';

function routing(edition, clips) {
  const meta = {'meta[name="habla-voice"]':edition, 'meta[name="habla-voice-clips"]':clips};
  return createVoiceRouting({querySelector:selector=>meta[selector] == null ? null : {content:meta[selector]}});
}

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
