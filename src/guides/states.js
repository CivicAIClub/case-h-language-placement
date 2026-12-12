// The guide's state machine: what the face and body do in each state, and the small
// movements that run on top the whole time (breathing, blinks, glances, nods).
//
// This file has no drawing and no timers. pose(now) is a function of the time it is given,
// so tests can step through minutes of animation in a few milliseconds. guide.js calls it
// once per animation frame and hands the result to the drawing.
import {SHAPES} from './mouth.js';

export const GUIDE_STATES = Object.freeze(['greeting','idle','speaking','listening','thinking','encouraging','goodbye']);
// Shown while a two-voice listening passage plays: the guide listens along instead of talking.
export const LISTENING_ALONG = 'listening-along';
const ALL_STATES = new Set([...GUIDE_STATES, LISTENING_ALONG]);

// States that play once and then hand over to another state.
export const ONE_SHOT = Object.freeze({
  greeting:    {ms:2200, then:'idle'},
  encouraging: {ms:2000, then:'previous'},
  thinking:    {ms:5000, then:'idle'}       // a short beat; falls back to idle if nothing follows
});
const RETURN_TO = new Set(['idle','listening',LISTENING_ALONG]);

// The face each state settles into. Numbers are small on purpose.
//   smile 0..1, brow -1..1 (raised), browTilt in degrees (positive is a kind, worried tilt),
//   lid 0 open .. 1 closed, squint 0..1 (smiling eyes), lean 0..1 (toward the student),
//   tilt in degrees, gaze -1..1, face: how far the face turns (px), ears in degrees.
const BASE = {smile:.35, brow:0, browL:0, browR:0, browTilt:0, lid:0, squint:0, lean:0, tilt:0,
  gazeX:0, gazeY:0, faceX:0, faceY:0, earL:0, earR:0, purse:0};
export const POSES = Object.freeze({
  idle:        {...BASE},
  greeting:    {...BASE, smile:1, brow:.8, lid:-.12, squint:.5, tilt:6, earL:-8, earR:8},
  speaking:    {...BASE, smile:.3, brow:.15},
  listening:   {...BASE, smile:.42, brow:.35, lean:1, earL:-5, earR:5},
  thinking:    {...BASE, smile:.12, browL:.55, browR:-.15, lid:.04, tilt:-6, gazeX:.6, gazeY:-.55, faceX:4, faceY:-2, purse:.7},
  encouraging: {...BASE, smile:1, brow:.5, browTilt:8, squint:.58, lid:-.05, tilt:6, lean:.4},
  goodbye:     {...BASE, smile:1, brow:.55, squint:.62, lid:0, tilt:-5},
  [LISTENING_ALONG]: {...BASE, smile:.28, brow:.25, lid:.08, tilt:-5, gazeX:-.65, gazeY:.12, faceX:-6, earL:-10, earR:3}
});
// The still portrait used when the student's device asks for reduced motion.
export const STILL_POSE = Object.freeze({...BASE, smile:.4, lid:0, bodyY:0, bodyScale:1, headY:0, headX:0});

const EASE_MS = 170;       // how quickly the face moves into a new state
const JAW_MS = 60;         // how quickly the head follows the jaw while talking
const SACCADE_MS = 35;     // eyes jump quickly between points
const BLINK_MS = 160;

export function createGuideBrain({random = Math.random, reducedMotion = false} = {}) {
  let state = 'idle', previous = 'idle', since = 0, last = null;
  let reduced = reducedMotion;
  const current = {...POSES.idle};
  const between = (low, high) => low + random() * (high - low);
  // Upcoming small events, as absolute times. Set on the first frame.
  const timers = {blink:null, double:false, glance:null, ear:null, tilt:null, nod:null};
  const glance = {x:0, y:0};
  const events = {blinkAt:-Infinity, earAt:-Infinity, earSide:1, tiltAt:-Infinity, tiltSide:1, nodAt:-Infinity};

  function schedule(now) {
    timers.blink = now + between(3000, 6000);
    timers.glance = now + between(700, 2400);
    timers.ear = now + between(5000, 11000);
    timers.tilt = now + between(7000, 14000);
    timers.nod = now + between(1800, 2800);
  }

  function setState(name, now) {
    if (!ALL_STATES.has(name)) throw new TypeError('Unknown guide state: ' + name);
    if (name === state) { if (ONE_SHOT[name]) since = now; return state; }
    if (RETURN_TO.has(state)) previous = state;
    state = name;
    since = now;
    if (name === 'listening' || name === 'encouraging' || name === 'goodbye') timers.nod = now + (name === 'listening' ? between(900, 1600) : 250);
    return state;
  }

  function advance(now) {
    const shot = ONE_SHOT[state];
    if (shot && now - since >= shot.ms) {
      const next = shot.then === 'previous' ? previous : shot.then;
      state = next; since = now;
    }
  }

  // speech: {level 0..1} while the guide is talking, so the head moves with the voice.
  function pose(now, speech = null) {
    if (reduced) return {...STILL_POSE, state};
    if (last === null) { last = now; schedule(now); }
    advance(now);
    const dt = Math.max(0, Math.min(100, now - last));
    last = now;
    const target = POSES[state];
    const ease = 1 - Math.exp(-dt / EASE_MS);
    for (const key of Object.keys(BASE)) current[key] += (target[key] - current[key]) * ease;

    // Glances: small jumps of the eyes. Listening keeps them on the student.
    if (now >= timers.glance) {
      const roam = state === 'idle' ? 1 : state === 'listening' || state === 'speaking' ? .25 : .4;
      glance.x = between(-.45, .45) * roam;
      glance.y = between(-.3, .25) * roam;
      timers.glance = now + (state === 'idle' ? between(900, 2600) : between(1400, 3200));
    }
    const jump = 1 - Math.exp(-dt / SACCADE_MS);
    current.glanceX = (current.glanceX ?? 0) + (glance.x - (current.glanceX ?? 0)) * jump;
    current.glanceY = (current.glanceY ?? 0) + (glance.y - (current.glanceY ?? 0)) * jump;

    // Blinks every 3 to 6 seconds, sometimes two in a row.
    if (now >= timers.blink) {
      events.blinkAt = now;
      timers.double = random() < .15;
      timers.blink = now + between(3000, 6000);
    }
    let blink = blinkCurve(now - events.blinkAt);
    if (timers.double) blink = Math.max(blink, blinkCurve(now - events.blinkAt - BLINK_MS - 90));

    // An ear flick now and then, and in idle an occasional curious head tilt.
    if (now >= timers.ear) { events.earAt = now; events.earSide = random() < .5 ? -1 : 1; timers.ear = now + between(5000, 11000); }
    if (now >= timers.tilt) {
      if (state === 'idle') { events.tiltAt = now; events.tiltSide = random() < .5 ? -1 : 1; }
      timers.tilt = now + between(7000, 14000);
    }
    const flick = pulse(now - events.earAt, 420) * 9;
    const tilt = pulse(now - events.tiltAt, 2600) * 5 * events.tiltSide;

    // Nods: slow while listening, two warm ones when encouraging, one bow to say goodbye.
    if (now >= timers.nod) {
      if (state === 'listening' || state === LISTENING_ALONG) { events.nodAt = now; timers.nod = now + between(2600, 4200); }
      else if (state === 'encouraging') { events.nodAt = now; timers.nod = now + 900; }
      else if (state === 'goodbye') { events.nodAt = now; timers.nod = Infinity; }
      else timers.nod = now + 2000;
    }
    const nodLength = state === 'goodbye' ? 1300 : state === 'encouraging' ? 650 : 900;
    const nod = pulse(now - events.nodAt, nodLength) * (state === 'goodbye' ? 9 : state === 'encouraging' ? 6 : 4.5);

    // Breathing, about 15 breaths a minute.
    const breath = Math.sin(now / 4000 * Math.PI * 2);
    // The greeting starts with a small hop.
    const hop = state === 'greeting' ? pulse(now - since, 620) * 10 : 0;
    const level = speech?.level ?? 0;
    const talk = state === 'speaking' ? level : 0;
    // The head moves with the jaw: it lifts a little and rocks as each syllable opens.
    const jawTarget = state === 'speaking' && speech?.voiced ? (SHAPES[speech.shape]?.open ?? .4) * (.6 + .4 * level) : 0;
    current.jaw = (current.jaw ?? 0) + (jawTarget - (current.jaw ?? 0)) * (1 - Math.exp(-dt / JAW_MS));

    return {
      state,
      smile: current.smile,
      browL: current.brow + current.browL + talk * .22,
      browR: current.brow + current.browR + talk * .22,
      browTilt: current.browTilt,
      lid: Math.max(current.lid, blink),
      squint: current.squint * (1 - blink),
      gazeX: clamp(current.gazeX + current.glanceX, -1, 1),
      gazeY: clamp(current.gazeY + current.glanceY, -1, 1),
      faceX: current.faceX + current.glanceX * 3,
      faceY: current.faceY + current.glanceY * 2 + nod * .35,
      tilt: current.tilt + tilt + (state === 'speaking' ? Math.sin(now / 900) * 1.6 * (.4 + level) + current.jaw * 2.2 * Math.sin(now / 430) : 0),
      headY: nod - talk * 1.5 - current.jaw * 4.5,
      headX: 0,
      earL: current.earL - (events.earSide < 0 ? flick : 0),
      earR: current.earR + (events.earSide > 0 ? flick : 0),
      lean: current.lean,
      bodyY: -breath * 1.2 - hop,
      bodyScale: 1 + breath * .006,
      purse: current.purse
    };
  }

  return {
    get state() { advanceIfPossible(); return state; },
    setState(name, now) { return setState(name, now); },
    pose,
    setReducedMotion(value) { reduced = Boolean(value); },
    get reducedMotion() { return reduced; }
  };

  function advanceIfPossible() { if (last !== null) advance(last); }
}

// 0 → 1 → 0 over the given length, smooth at both ends.
function pulse(elapsed, length) {
  if (!(elapsed >= 0) || elapsed > length) return 0;
  return Math.sin(elapsed / length * Math.PI) ** 2;
}

// Quick close, a moment shut, slightly slower open.
function blinkCurve(elapsed) {
  if (!(elapsed >= 0) || elapsed > BLINK_MS) return 0;
  if (elapsed < 55) return elapsed / 55;
  if (elapsed < 85) return 1;
  return 1 - (elapsed - 85) / (BLINK_MS - 85);
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
