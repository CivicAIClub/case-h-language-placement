// createGuide(element, guideId): an animated conversation guide.
//
//   const guide = createGuide(document.querySelector('.stage'), 'luna');
//   guide.setState('listening');                  // any of GUIDE_STATES, or 'listening-along'
//   await guide.speak(audioElement, spanishText);  // lip sync while that audio plays
//   guide.stop();                                  // stop following the audio, close the mouth
//   guide.destroy();                               // remove the guide from the page
//
// The conversation code only uses these four calls, so the artwork can change without
// touching it. speak() never starts or pauses the audio: the page does that. The guide
// follows whatever the audio element is doing, and its mouth closes the moment the audio
// is paused, stopped, restarted or ends.
import {LISTENING_ALONG, STILL_POSE, createGuideBrain} from './states.js';
import {SHAPES, mouthPaths, mouthTarget, restingMouth, stepMouth} from './mouth.js';
import {lidTravel, lowerLidTravel} from './art-parts.js';
import {buildTimeline, decodeLoudness, estimatedLoudness, loudnessFromSamples, sampleTimeline} from './timing.js';
import {CLIP_LOUDNESS} from './voice-manifest.js';
import {guideById} from './voices.js';
import {onEveryFrame} from './ticker.js';
import {luna} from './luna.js';
import {rio} from './rio.js';
import {sol} from './sol.js';

export {GUIDES, guideClip} from './voices.js';
export {GUIDE_STATES, LISTENING_ALONG} from './states.js';

const ART = {sol, luna, rio};
const SILENT = Object.freeze({shape:'closed', level:0, voiced:false});
// What the guide "says" when it is put in the speaking state with no clip (guides.html).
const BABBLE = 'Hola, ¿qué tal? Me alegra mucho conversar contigo hoy.';
const AFTER_SPEAKING = new Set(['idle','listening','thinking','encouraging','goodbye',LISTENING_ALONG]);

// The guide without any page: states, lip sync and audio events. Tests drive this
// directly with a fake clock and a fake audio element; createGuide() adds the drawing.
export function createGuideCore({render = () => {}, clock = () => performance.now(), random = Math.random, reducedMotion = false, loadTimeline = () => null} = {}) {
  const brain = createGuideBrain({random, reducedMotion});
  let mouth = restingMouth(), lastFrame = null, lastPose = null, speech = null, babble = null, destroyed = false;

  function sampleNow(now) {
    if (speech) {
      const audio = speech.audio;
      if (audio.paused || audio.ended || audio.seeking) return SILENT;
      return sampleTimeline(speech.timeline, audio.currentTime * 1000);
    }
    if (brain.state === 'speaking') {
      babble ??= buildTimeline(BABBLE, estimatedLoudness(BABBLE, 3800));
      return sampleTimeline(babble, now % 4600);
    }
    return SILENT;
  }

  function frame(now) {
    if (destroyed) return;
    const dt = lastFrame === null ? 16 : Math.min(100, Math.max(0, now - lastFrame));
    lastFrame = now;
    const sample = sampleNow(now);
    const pose = brain.pose(now, sample);
    let target = mouthTarget(sample, {reduced: brain.reducedMotion});
    if (!sample.voiced && pose.purse > .01) target = {...target, round: pose.purse * .8, wide: -pose.purse * .6};
    mouth = stepMouth(mouth, target, dt, {reduced: brain.reducedMotion});
    lastPose = pose;
    render(pose, mouth);
  }

  // Close the mouth right now, without waiting for the next frame.
  function hush() {
    mouth = restingMouth();
    if (lastPose) render(lastPose, mouth);
  }

  function release(result) {
    if (!speech) return;
    const finished = speech;
    speech = null;
    for (const off of finished.off) off();
    finished.settle(result);
    hush();
  }

  function speak(audio, text, {then = 'idle'} = {}) {
    if (destroyed) return Promise.resolve({completed:false});
    if (!audio || typeof audio.addEventListener !== 'function') throw new TypeError('speak() needs an audio element.');
    if (!AFTER_SPEAKING.has(then)) throw new TypeError('Unknown state after speaking: ' + then);
    release({completed:false});
    let settle;
    const done = new Promise(resolve => { settle = resolve; });
    const current = {audio, text: String(text ?? ''), timeline: null, measured: false, settle, off: []};
    speech = current;
    const on = (type, handler) => { audio.addEventListener(type, handler); current.off.push(() => audio.removeEventListener(type, handler)); };
    const estimate = () => { if (!current.measured) current.timeline = buildTimeline(current.text, estimatedLoudness(current.text, audio.duration * 1000)); };
    estimate();
    on('loadedmetadata', estimate);
    on('durationchange', estimate);
    on('playing', () => brain.setState('speaking', clock()));
    on('pause', () => { hush(); if (!audio.ended) brain.setState('idle', clock()); });
    on('ended', () => { hush(); brain.setState(then, clock()); current.settle({completed:true}); });
    for (const type of ['seeking','emptied','abort','error']) on(type, hush);
    if (!audio.paused && !audio.ended) brain.setState('speaking', clock());
    Promise.resolve(loadTimeline(audio, current.text)).then(timeline => {
      if (timeline && speech === current) { current.timeline = timeline; current.measured = true; }
    }).catch(() => {});
    return done;
  }

  return {
    frame,
    get state() { return brain.state; },
    setState(name) {
      if (destroyed) return;
      brain.setState(name, clock());
      if (name !== 'speaking' && speech && !speech.audio.paused) hush();
    },
    speak,
    stop() {
      release({completed:false});
      if (brain.state === 'speaking') brain.setState('idle', clock());
    },
    destroy() { release({completed:false}); destroyed = true; },
    setReducedMotion(value) { brain.setReducedMotion(value); hush(); }
  };
}

// ---- Drawing ----

function createRenderer(svg, art) {
  const find = name => svg.querySelector(`[data-rig="${name}"]`);
  const parts = {};
  for (const name of ['body','head','face','ear-l','ear-r','brow-l','brow-r','pupil-l','pupil-r','lid-l','lid-r','lowerlid-l','lowerlid-r','jaw','mouth-inner','mouth-clip','mouth-line','mouth-lip','mouth-tuck','tongue','teeth','teeth-lower','cheeks']) parts[name] = find(name);
  const written = new WeakMap();
  const set = (node, attribute, value) => {
    if (!node) return;
    let values = written.get(node);
    if (!values) written.set(node, values = {});
    if (values[attribute] === value) return;
    values[attribute] = value;
    node.setAttribute(attribute, value);
  };
  const f = value => (Math.round(value * 100) / 100).toString();
  const {head, eyes, brows, ears, mouth: mouthShape} = art.geometry;

  return function render(pose, mouth) {
    const scale = pose.bodyScale * (1 + .05 * pose.lean);
    set(parts.body, 'transform', `matrix(${f(scale)} 0 0 ${f(scale)} ${f(200 - 200 * scale)} ${f(400 - 400 * scale + pose.bodyY + 6 * pose.lean)})`);
    set(parts.head, 'transform', `translate(${f(pose.headX)} ${f(pose.headY)}) rotate(${f(pose.tilt)} ${head.x} ${head.y})`);
    set(parts.face, 'transform', `translate(${f(pose.faceX)} ${f(pose.faceY)})`);
    set(parts['ear-l'], 'transform', `rotate(${f(pose.earL)} ${ears.l.x} ${ears.l.y})`);
    set(parts['ear-r'], 'transform', `rotate(${f(pose.earR)} ${ears.r.x} ${ears.r.y})`);
    for (const side of ['l','r']) {
      const eye = eyes[side], raise = side === 'l' ? pose.browL : pose.browR;
      set(parts['pupil-' + side], 'transform', `translate(${f(pose.gazeX * eyes.look.x)} ${f(pose.gazeY * eyes.look.y)})`);
      set(parts['lid-' + side], 'transform', `translate(0 ${f(pose.lid * lidTravel(eye))})`);
      set(parts['lowerlid-' + side], 'transform', `translate(0 ${f(-pose.squint * lowerLidTravel(eye))})`);
      const b = brows[side];
      set(parts['brow-' + side], 'transform', `translate(0 ${f(-raise * 7)}) rotate(${f((side === 'l' ? -1 : 1) * pose.browTilt)} ${b.x} ${b.y})`);
    }
    const shape = mouthPaths(mouthShape, mouth, pose.smile);
    const shown = shape.inner ? 'visible' : 'hidden';
    set(parts['mouth-inner'], 'd', shape.inner || 'M0 0');
    set(parts['mouth-clip'], 'd', shape.inner || 'M0 0');
    set(parts['mouth-inner'], 'visibility', shown);
    set(parts['mouth-lip'], 'd', shape.inner || 'M0 0');
    set(parts['mouth-lip'], 'visibility', shown);
    set(parts['mouth-lip'], 'stroke-width', f(shape.lipWidth));
    set(parts.teeth, 'd', shape.teeth || 'M0 0');
    set(parts['teeth-lower'], 'd', shape.lower || 'M0 0');
    set(parts.tongue, 'd', shape.tongue || 'M0 0');
    set(parts['mouth-tuck'], 'd', shape.tuck || 'M0 0');
    set(parts['mouth-line'], 'd', shape.line);
    set(parts['mouth-line'], 'opacity', f(shape.lineOpacity));
    // The chin drops with the jaw and narrows or widens with the lips, around the mouth's middle.
    const jawWidth = .8 + .2 * shape.width;
    set(parts.jaw, 'transform', `translate(${f(mouthShape.x * (1 - jawWidth))} ${f(shape.jaw)}) scale(${f(jawWidth)} 1)`);
    set(parts.cheeks, 'transform', `translate(0 ${f(-pose.smile * 2 - pose.squint * 2)})`);
  };
}

let instances = 0;
const loudnessCache = new Map();

// Loudness for one clip: from voice-manifest.js when the voice script measured it,
// otherwise measured here from the audio file (same site only), once per clip.
async function loadTimeline(audio, text) {
  const source = audio.currentSrc || audio.src;
  if (!source || typeof location === 'undefined') return null;
  const url = new URL(source, location.href);
  if (url.origin !== location.origin) return null;
  const known = CLIP_LOUDNESS[url.pathname];
  if (known) return buildTimeline(text, {levels: decodeLoudness(known)});
  if (!loudnessCache.has(url.href)) loudnessCache.set(url.href, measureLoudness(url.href));
  const levels = await loudnessCache.get(url.href);
  return levels ? buildTimeline(text, {levels}) : null;
}

async function measureLoudness(href) {
  try {
    const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    if (!Offline) return null;
    const response = await fetch(href, {credentials:'same-origin'});
    if (!response.ok) return null;
    const bytes = await response.arrayBuffer();
    const context = new Offline(1, 1, 22050);
    const decoded = await new Promise((resolve, reject) => {
      const result = context.decodeAudioData(bytes, resolve, reject);
      if (result && typeof result.then === 'function') result.then(resolve, reject);
    });
    return loudnessFromSamples(decoded.getChannelData(0), decoded.sampleRate);
  } catch {
    return null;   // the guide keeps lip syncing from the text alone
  }
}

function drawArt(element, guideId) {
  const art = ART[guideId], guide = guideById(guideId);
  if (!art || !guide) throw new TypeError('Unknown guide: ' + guideId);
  if (!element || typeof element.appendChild !== 'function') throw new TypeError('A guide needs an element to draw in.');
  element.classList.add('guide');
  element.dataset.guide = guideId;
  element.innerHTML = `<svg class="guide-art" viewBox="0 0 400 400" preserveAspectRatio="xMidYMax meet" role="img" aria-label="${guide.name}, a ${guide.animal}, your conversation guide" focusable="false">${art.svg(`guide-${++instances}`)}</svg>`;
  return {guide, draw: createRenderer(element.firstElementChild, art)};
}

// A still picture of a guide holding one mouth shape. guides.html uses it for its chart
// of mouth drawings; nothing moves.
export function drawMouthShape(element, guideId, shape) {
  if (!SHAPES[shape]) throw new TypeError('Unknown mouth shape: ' + shape);
  drawArt(element, guideId).draw({...STILL_POSE}, {...SHAPES[shape]});
}

// options.reducedMotion: true or false to force it; left out, the device setting decides.
export function createGuide(element, guideId, {reducedMotion} = {}) {
  const {guide, draw} = drawArt(element, guideId);

  const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const wantsStill = () => reducedMotion ?? Boolean(query?.matches);
  const core = createGuideCore({render: draw, reducedMotion: wantsStill(), loadTimeline});
  const followDevice = () => core.setReducedMotion(wantsStill());
  if (reducedMotion === undefined) query?.addEventListener?.('change', followDevice);

  // Only animate guides that are on screen.
  let onScreen = true;
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => { onScreen = entries.at(-1).isIntersecting; }) : null;
  observer?.observe(element);

  let shownState = '';
  const stopTicking = onEveryFrame(now => {
    if (!onScreen) return;
    core.frame(now);
    if (core.state !== shownState) element.dataset.guideState = shownState = core.state;
  });
  core.frame(performance.now());
  element.dataset.guideState = shownState = core.state;

  return {
    id: guideId,
    name: guide.name,
    get state() { return core.state; },
    setState(name) { core.setState(name); element.dataset.guideState = shownState = core.state; },
    speak: (audio, text, options) => core.speak(audio, text, options),
    stop: () => core.stop(),
    destroy() {
      core.destroy();
      stopTicking();
      observer?.disconnect();
      query?.removeEventListener?.('change', followDevice);
      element.replaceChildren();
      element.classList.remove('guide');
      delete element.dataset.guide;
      delete element.dataset.guideState;
    }
  };
}
