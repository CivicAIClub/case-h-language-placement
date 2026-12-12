// The student's video call with a guide: which guide the student chose, putting live guides
// into the page, and the short beats between an answer and the next question.
//
// The conversation itself (questions, recording, saving) stays in app.js. This file only
// decides what the guide does and when the next question is asked out loud.
import {createGuide} from './guides/guide.js';
import {GUIDES, guideById} from './guides/voices.js';

export const DEFAULT_GUIDE = 'sol';
// Remembers the choice on the welcome screen across a reload, before an attempt exists.
export const GUIDE_CHOICE_KEY = 'pomfret-spanish-placement.guide.v1';

// Any saved or typed value becomes one of the three guide ids.
export const studentGuideId = value => guideById(value)?.id ?? DEFAULT_GUIDE;
export const studentGuide = value => guideById(studentGuideId(value));
export const STUDENT_GUIDES = GUIDES;

// The guide on the attempt wins; before an attempt exists, the welcome screen's choice.
export function chosenGuideId(state) {
  return studentGuideId(state.current?.conditions?.guide ?? state.guideId);
}

// What happens before the guide asks a question out loud.
//   first:      right after Start conversation, a quick hello and then the first question
//   unfamiliar: after "I don't understand" or "I haven't learned this yet", a kind smile first
//   otherwise:  a short thinking beat after an answer
// Each step is {at: ms from now, state} or {at, ask: true}.
export function callBeats({first = false, unfamiliar = false} = {}) {
  if (first) return [{at:0, state:'greeting'}, {at:900, ask:true}];
  if (unfamiliar) return [{at:0, state:'encouraging'}, {at:1300, state:'thinking'}, {at:2100, ask:true}];
  return [{at:0, state:'thinking'}, {at:1100, ask:true}];
}

// Runs one set of beats at a time. Starting new beats or cancelling drops the old ones,
// so a question is never asked twice and never asked over the student's answer.
export function createCallPacer({setTimer = setTimeout, clearTimer = clearTimeout} = {}) {
  let timers = [], run = 0;
  function cancel() {
    for (const timer of timers) clearTimer(timer);
    timers = [];
    run++;
  }
  function start(beats, {onState, onAsk}) {
    cancel();
    const mine = run;
    let left = beats.length;
    for (const beat of beats) {
      timers.push(setTimer(() => {
        if (mine !== run) return;
        left--;
        if (left === 0) timers = [];
        if (beat.state) onState(beat.state);
        if (beat.ask) onAsk();
      }, beat.at));
    }
  }
  return {start, cancel, get pending() { return timers.length > 0; }};
}

// The state the guide rests in when nothing else is happening on the call.
export function restingGuideState({questionPlaying, passagePlaying, busy, finished}) {
  if (finished) return 'goodbye';
  if (questionPlaying) return 'speaking';
  if (passagePlaying) return 'listening-along';
  if (busy) return 'thinking';
  return 'listening';
}

// The words on the guide's name plate.
export const GUIDE_STATUS = Object.freeze({
  speaking:'Asking', listening:'Listening', 'listening-along':'Listening along',
  thinking:'Thinking', encouraging:'Listening', greeting:'Saying hello', idle:'Listening', goodbye:'Saying goodbye'
});

// Puts a live guide into every [data-guide-slot data-guide="..."] on the page, once, and
// removes guides whose element has left the page. data-guide-state sets the first state.
export function createGuideMounts({create = createGuide, root = () => document} = {}) {
  const mounted = new Map();
  function sync() {
    for (const [element, entry] of mounted) {
      if (!element.isConnected || element.dataset.guide !== entry.id) {
        entry.guide.destroy();
        mounted.delete(element);
      }
    }
    for (const element of root().querySelectorAll('[data-guide-slot][data-guide]')) {
      if (mounted.has(element)) continue;
      const id = studentGuideId(element.dataset.guide), first = element.dataset.guideState;
      element.dataset.guide = id;
      const guide = create(element, id);
      if (first && first !== guide.state) guide.setState(first);
      mounted.set(element, {id, guide});
    }
  }
  return {
    sync,
    get: element => (element && mounted.get(element)?.guide) || null,
    get size() { return mounted.size; },
    destroyAll() { for (const {guide} of mounted.values()) guide.destroy(); mounted.clear(); }
  };
}
