import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_GUIDE, GUIDE_STATUS, callBeats, chosenGuideId, createCallPacer, createGuideMounts,
  restingGuideState, studentGuide, studentGuideId} from '../src/student-call.js';
import {GUIDE_STATES, LISTENING_ALONG} from '../src/guides/states.js';
import {createGuideAudio} from '../src/student-audio.js';
import {createListeningPlayer} from '../src/listening-player.js';
import {studentSnapshot, STUDENT_ENTRY} from '../src/student-attempt.js';
import {newSession, normalizeSession} from '../src/domain.js';

test('any saved or typed value becomes one of the three guides', () => {
  assert.equal(DEFAULT_GUIDE, 'sol');
  for (const id of ['sol', 'luna', 'rio']) assert.equal(studentGuideId(id), id);
  for (const value of [undefined, null, '', 'Río', 'LUNA', '__proto__', 'constructor', '<img src=x>', 42, {}])
    assert.equal(studentGuideId(value), 'sol');
  assert.equal(studentGuide('rio').name, 'Río');
  assert.equal(studentGuide('nobody').name, 'Sol');
});

test('the guide saved on the attempt wins over the welcome screen choice', () => {
  assert.equal(chosenGuideId({guideId:'luna'}), 'luna');
  assert.equal(chosenGuideId({guideId:'luna', current:{conditions:{guide:'rio'}}}), 'rio');
  assert.equal(chosenGuideId({guideId:'luna', current:{conditions:{}}}), 'luna');
  assert.equal(chosenGuideId({current:{conditions:{guide:'someone-else'}}}), 'sol');
  assert.equal(chosenGuideId({}), 'sol');
});

test('each set of beats asks exactly once, last, after the states before it', () => {
  for (const options of [{first:true}, {unfamiliar:true}, {}]) {
    const beats = callBeats(options);
    assert.equal(beats.filter(beat => beat.ask).length, 1);
    assert.equal(beats.at(-1).ask, true);
    for (let i = 1; i < beats.length; i++) assert.ok(beats[i].at >= beats[i - 1].at);
    for (const beat of beats.filter(beat => beat.state)) assert.ok(GUIDE_STATES.includes(beat.state), beat.state);
  }
  assert.equal(callBeats({first:true})[0].state, 'greeting');
  assert.equal(callBeats({unfamiliar:true})[0].state, 'encouraging');
  assert.equal(callBeats()[0].state, 'thinking');
  // A short beat: the next question comes within a few seconds.
  for (const options of [{first:true}, {unfamiliar:true}, {}]) assert.ok(callBeats(options).at(-1).at <= 3000);
});

function fakeClock() {
  let now = 0, next = 1;
  const timers = new Map();
  return {
    setTimer: (fn, at) => { const id = next++; timers.set(id, {fn, due: now + at}); return id; },
    clearTimer: id => timers.delete(id),
    advance(ms) {
      now += ms;
      for (const [id, timer] of [...timers].sort((a, b) => a[1].due - b[1].due)) {
        if (timer.due <= now && timers.has(id)) { timers.delete(id); timer.fn(); }
      }
    },
    get count() { return timers.size; }
  };
}

test('the pacer runs one set of beats and asks the question once', () => {
  const clock = fakeClock(), seen = [];
  const pacer = createCallPacer(clock);
  pacer.start(callBeats({unfamiliar:true}), {onState: s => seen.push(s), onAsk: () => seen.push('ask')});
  assert.equal(pacer.pending, true);
  clock.advance(0);
  assert.deepEqual(seen, ['encouraging']);
  clock.advance(5000);
  assert.deepEqual(seen, ['encouraging', 'thinking', 'ask']);
  assert.equal(pacer.pending, false);
  clock.advance(5000);
  assert.deepEqual(seen, ['encouraging', 'thinking', 'ask']);
});

test('cancelling or starting again drops the old beats, so nothing is asked twice', () => {
  const clock = fakeClock(), seen = [];
  const pacer = createCallPacer(clock);
  const handlers = tag => ({onState: s => seen.push(tag + ':' + s), onAsk: () => seen.push(tag + ':ask')});
  pacer.start(callBeats(), handlers('a'));
  clock.advance(0);
  pacer.cancel();
  assert.equal(pacer.pending, false);
  assert.equal(clock.count, 0);
  clock.advance(5000);
  assert.deepEqual(seen, ['a:thinking']);

  pacer.start(callBeats(), handlers('b'));
  clock.advance(500);
  pacer.start(callBeats({first:true}), handlers('c'));
  clock.advance(5000);
  assert.deepEqual(seen, ['a:thinking', 'b:thinking', 'c:greeting', 'c:ask']);

  // A timer that fires late, after a cancel, does nothing.
  const late = [];
  const stubborn = createCallPacer({setTimer: fn => { late.push(fn); return late.length; }, clearTimer: () => {}});
  stubborn.start(callBeats(), {onState: s => seen.push('d:' + s), onAsk: () => seen.push('d:ask')});
  stubborn.cancel();
  for (const fn of late) fn();
  assert.equal(seen.some(item => item.startsWith('d:')), false);
});

test('the guide rests in the state that matches the call', () => {
  const none = {questionPlaying:false, passagePlaying:false, busy:false, finished:false};
  assert.equal(restingGuideState(none), 'listening');
  assert.equal(restingGuideState({...none, busy:true}), 'thinking');
  assert.equal(restingGuideState({...none, passagePlaying:true, busy:true}), LISTENING_ALONG);
  assert.equal(restingGuideState({...none, questionPlaying:true, passagePlaying:true}), 'speaking');
  assert.equal(restingGuideState({...none, questionPlaying:true, finished:true}), 'goodbye');
  for (const state of [...GUIDE_STATES, LISTENING_ALONG]) assert.equal(typeof GUIDE_STATUS[state], 'string', state);
});

function fakeSlot(guide, state) {
  return {dataset: {guideSlot: '', guide, ...(state ? {guideState: state} : {})}, isConnected: true};
}

test('live guides are put into each slot once and removed when their slot leaves the page', () => {
  const made = [];
  const create = (element, id) => {
    const guide = {id, state:'greeting', destroyed:false, setState(s) { this.state = s; }, destroy() { this.destroyed = true; }};
    made.push({element, guide});
    return guide;
  };
  let slots = [fakeSlot('luna', 'listening'), fakeSlot('rio'), fakeSlot('<b>bad</b>', 'goodbye')];
  const mounts = createGuideMounts({create, root: () => ({querySelectorAll: () => slots})});
  mounts.sync();
  assert.equal(mounts.size, 3);
  assert.deepEqual(made.map(m => [m.guide.id, m.guide.state]), [['luna','listening'], ['rio','greeting'], ['sol','goodbye']]);
  assert.equal(slots[2].dataset.guide, 'sol');
  assert.equal(mounts.get(slots[0]), made[0].guide);
  assert.equal(mounts.get(null), null);

  mounts.sync();
  assert.equal(made.length, 3, 'a second sync does not draw the guides again');

  slots[0].isConnected = false;
  slots[1].dataset.guide = 'sol';
  slots = slots.slice(1);
  mounts.sync();
  assert.equal(made[0].guide.destroyed, true);
  assert.equal(made[1].guide.destroyed, true, 'a slot that changes guide gets a fresh one');
  assert.equal(made.at(-1).guide.id, 'sol');
  assert.equal(mounts.size, 2);

  mounts.destroyAll();
  assert.equal(mounts.size, 0);
  assert.ok(made.every(m => m.guide.destroyed));
});

function fakeAudio() {
  const audio = {paused:true, muted:false, src:'', plays:[], pending:null,
    play() {
      this.plays.push({src:this.src, muted:this.muted});
      this.paused = false;
      return new Promise((resolve, reject) => { this.pending = {resolve, reject}; });
    },
    pause() { this.paused = true; }};
  return audio;
}

test('one reused audio element is unlocked by a muted play inside the Start tap', async () => {
  let made = 0;
  const audio = fakeAudio();
  const guideAudio = createGuideAudio(() => { made++; return audio; });
  guideAudio.unlock('/assets/sol-greeting-v1.mp3');
  assert.deepEqual(audio.plays, [{src:'/assets/sol-greeting-v1.mp3', muted:true}]);
  audio.pending.resolve();
  await new Promise(resolve => setTimeout(resolve));
  assert.equal(audio.paused, true);
  assert.equal(audio.muted, false);

  assert.equal(guideAudio.createAudio('/assets/sol-opening-v1.mp3'), audio);
  assert.equal(guideAudio.createAudio('/assets/sol-future-v1.mp3'), audio);
  assert.equal(made, 1);
  assert.equal(audio.src, '/assets/sol-future-v1.mp3');
  assert.equal(guideAudio.element, audio);
});

test('a question that starts before the unlock finishes is not paused or left muted', async () => {
  const audio = fakeAudio();
  const guideAudio = createGuideAudio(() => audio);
  guideAudio.unlock('/assets/sol-greeting-v1.mp3');
  const unlockPlay = audio.pending;
  guideAudio.createAudio('/assets/sol-opening-v1.mp3');
  audio.play();
  unlockPlay.resolve();
  await new Promise(resolve => setTimeout(resolve));
  assert.equal(audio.paused, false);
  assert.equal(audio.muted, false);
  // Unlocking while a clip plays does nothing.
  guideAudio.unlock('/assets/sol-greeting-v1.mp3');
  assert.equal(audio.plays.length, 2);
  assert.equal(audio.src, '/assets/sol-opening-v1.mp3');
});

test('a refused unlock leaves the element unmuted', async () => {
  const audio = fakeAudio();
  const guideAudio = createGuideAudio(() => audio);
  guideAudio.unlock('/assets/sol-greeting-v1.mp3');
  audio.pending.reject(Object.assign(new Error('blocked'), {name:'NotAllowedError'}));
  await new Promise(resolve => setTimeout(resolve));
  assert.equal(audio.muted, false);
  guideAudio.unlock('');
  assert.equal(audio.plays.length, 1);
});

test('a browser that keeps sound off reports blocked, and a broken clip reports error', async () => {
  for (const [name, expected] of [['NotAllowedError', 'blocked'], ['NotSupportedError', 'error'], [undefined, 'error']]) {
    const events = [];
    const player = createListeningPlayer(() => ({play: () => Promise.reject(Object.assign(new Error('no'), name ? {name} : {})), pause() {}}));
    player.play('/assets/sol-opening-v1.mp3', event => events.push(event));
    await new Promise(resolve => setTimeout(resolve));
    assert.deepEqual(events, [expected]);
    assert.equal(player.active, false);
  }
});

test('the chosen guide is saved with the attempt and survives a reload', () => {
  const session = newSession({mode:'practice', conditions:{entry:STUDENT_ENTRY, responseMode:'recording', guide:'luna'}});
  const saved = studentSnapshot(normalizeSession(session));
  assert.equal(saved.conditions.guide, 'luna');
  const reloaded = normalizeSession(JSON.parse(JSON.stringify(saved)));
  assert.equal(chosenGuideId({guideId:'rio', current:reloaded}), 'luna');
});
