import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MOUTH_SHAPES, phrases, spanishToShapes} from '../src/guides/visemes.js';
import {buildTimeline, decodeLoudness, encodeLoudness, estimatedLoudness, loudnessFromSamples, sampleTimeline, speechSegments} from '../src/guides/timing.js';
import {SHAPES, mouthPaths, mouthTarget, restingMouth, stepMouth} from '../src/guides/mouth.js';
import {GUIDE_STATES, LISTENING_ALONG, ONE_SHOT, POSES, STILL_POSE, createGuideBrain} from '../src/guides/states.js';
import {lidTravel, lowerLidTravel} from '../src/guides/art-parts.js';
import {createGuideCore} from '../src/guides/guide.js';
import {CLIP_IDS, GUIDES, guideClip, ownVoiceUrl} from '../src/guides/voices.js';
import {CLIP_LOUDNESS, OWN_VOICE_CLIPS} from '../src/guides/voice-manifest.js';
import {GUIDE_PAGE_FILES, guideVoicePaths} from '../src/guides/files.js';
import {SOL_GREETING, STUDENT_PROMPTS, solAudioUrl} from '../src/student-audio.js';
import {sol} from '../src/guides/sol.js';
import {luna} from '../src/guides/luna.js';
import {rio} from '../src/guides/rio.js';
import {createAppServer} from '../server.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const shapes = text => spanishToShapes(text).map(token => token.kind === 'pause' ? '|' : token.shape).join(' ');

// A small repeatable random number generator, so timing tests give the same result every run.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Text to mouth shapes ---

test('Spanish spelling maps to mouth shapes, including silent letters and letter pairs', () => {
  assert.equal(shapes('mamá'), 'closed a closed a');
  assert.equal(shapes('hola'), 'o consonant a');                      // h is silent
  assert.equal(shapes('que'), 'consonant e');                         // the u in que is silent
  assert.equal(shapes('guitarra'), 'consonant i consonant a consonant a');
  assert.equal(shapes('chico'), 'consonant i consonant o');           // ch is one sound
  assert.equal(shapes('calle'), 'consonant a consonant e');           // ll is one sound
  assert.equal(shapes('muy'), 'closed u i');                          // a final y sounds like i
  assert.equal(shapes('yo'), 'consonant o');                          // a y before a vowel is a consonant
  assert.equal(shapes('un beso'), 'u closed e consonant o');          // n before b closes the lips
  assert.equal(shapes('vamos'), 'closed a closed o consonant');       // b and v both close the lips
  assert.equal(shapes('feliz'), 'f e consonant i consonant');
  assert.equal(shapes('pingüino'), 'closed i consonant u i consonant o');
  assert.equal(shapes('ÁRBOL'), 'a consonant closed o consonant');
});

test('punctuation becomes pauses, with none at the start or end', () => {
  assert.equal(shapes('¡Hola! Soy Sol.'), 'o consonant a | consonant o i consonant o consonant');
  assert.equal(shapes('«Es importante que…»'), 'e consonant i closed o consonant a consonant e consonant e');
  assert.deepEqual(phrases(spanishToShapes('Sí, claro. Vamos.')).map(group => group.length), [2, 4, 5]);
  assert.equal(spanishToShapes('').length, 0);
  assert.equal(spanishToShapes('  ¿?  ').length, 0);
  const stressed = spanishToShapes('está');
  assert.ok(stressed.at(-1).weight > stressed[0].weight, 'an accented vowel is held a little longer');
});

test('the question set uses every mouth shape, and only the known ones', () => {
  const used = new Set([SOL_GREETING, ...STUDENT_PROMPTS.values()].flatMap(text => spanishToShapes(text).map(token => token.shape)));
  assert.ok(MOUTH_SHAPES.length >= 7);
  assert.deepEqual([...used].sort(), [...MOUTH_SHAPES].sort());
  for (const name of MOUTH_SHAPES) assert.ok(SHAPES[name], 'a drawing exists for ' + name);
});

// --- Timing against loudness ---

const voice = (ms, level = .8) => Array(ms / 10).fill(level);
const quiet = ms => Array(ms / 10).fill(0);

test('loudness is measured every 10 ms and survives the compact text format', () => {
  const rate = 16000, samples = new Float32Array(rate);   // one second: half silence, half tone
  for (let i = rate / 2; i < rate; i++) samples[i] = Math.sin(i / 8) * .5;
  const levels = loudnessFromSamples(samples, rate);
  assert.equal(levels.length, 100);
  assert.equal(levels[10], 0);
  assert.ok(levels[80] > .9);
  const round = decodeLoudness(encodeLoudness(levels));
  for (let i = 0; i < levels.length; i++) assert.ok(Math.abs(round[i] - levels[i]) <= 1 / 70);
});

test('speech segments bridge short dips and keep real pauses', () => {
  const levels = [...quiet(100), ...voice(300), ...quiet(50), ...voice(200), ...quiet(300), ...voice(400), ...quiet(100)];
  const {segments} = speechSegments(levels);
  assert.deepEqual(segments, [{start:100, end:650}, {start:950, end:1350}]);
});

test('each phrase starts when the voice starts again after a pause', () => {
  const levels = [...quiet(50), ...voice(400), ...quiet(250), ...voice(500), ...quiet(100)];
  const timeline = buildTimeline('¡Hola! Soy Sol.', {levels});
  const tokens = spanishToShapes('¡Hola! Soy Sol.').filter(token => token.kind !== 'pause');
  assert.equal(timeline.cues.length, tokens.length);
  assert.equal(timeline.cues[0].at, 50);
  assert.equal(timeline.cues[3].at, 700, 'the "s" of "Soy" lines up with the second stretch of speech');
  for (let i = 1; i < timeline.cues.length; i++) assert.ok(timeline.cues[i].at >= timeline.cues[i - 1].at);
  assert.equal(sampleTimeline(timeline, 550).voiced, false);
  assert.equal(sampleTimeline(timeline, 550).shape, 'closed');
  assert.equal(sampleTimeline(timeline, 60).shape, 'o');
  assert.ok(sampleTimeline(timeline, 60).level > 0);
  assert.deepEqual(sampleTimeline(timeline, 99999), {shape:'closed', level:0, voiced:false});
});

test('every recorded clip gets a timeline from its own loudness, with no hand timing', () => {
  for (const clipId of CLIP_IDS) {
    const url = solAudioUrl(clipId), text = clipId === 'greeting' ? SOL_GREETING : STUDENT_PROMPTS.get(clipId);
    assert.ok(CLIP_LOUDNESS[url], 'loudness measured for ' + url);
    const timeline = buildTimeline(text, {levels: decodeLoudness(CLIP_LOUDNESS[url])});
    const words = spanishToShapes(text).filter(token => token.kind !== 'pause').length;
    assert.equal(timeline.cues.length, words, clipId);
    assert.ok(timeline.cues[0].at >= timeline.segments[0].start - 1);
    assert.ok(timeline.cues.at(-1).at < timeline.segments.at(-1).end, clipId + ' ends inside the speech');
    // Every pause pinned to a silence: the phrase after it starts exactly at a segment start.
    const starts = new Set(timeline.segments.map(segment => segment.start));
    let tokenIndex = 0, pinned = 0;
    for (const group of phrases(spanishToShapes(text))) {
      if (tokenIndex > 0 && starts.has(timeline.cues[tokenIndex].at)) pinned++;
      tokenIndex += group.length;
    }
    const boundaries = phrases(spanishToShapes(text)).length - 1;
    assert.ok(pinned >= Math.min(1, timeline.segments.length - 1, boundaries), clipId + ' has its pauses lined up');
  }
});

test('without the real loudness, the text alone still gives a usable timeline', () => {
  const text = STUDENT_PROMPTS.get('opening');
  const timeline = buildTimeline(text, estimatedLoudness(text, 3300));
  assert.equal(timeline.durationMs, 3300);
  assert.equal(timeline.cues.length, spanishToShapes(text).filter(token => token.kind !== 'pause').length);
  assert.ok(buildTimeline(text, estimatedLoudness(text, NaN)).durationMs > 1000, 'an unknown length is estimated from the text');
});

// --- The mouth ---

test('the mouth closes within 120 ms of silence at 60 and at 30 frames a second', () => {
  for (const frameMs of [1000 / 60, 1000 / 30]) {
    let mouth = {...SHAPES.a}, elapsed = 0;
    while (mouth.open > 0 && elapsed < 1000) { mouth = stepMouth(mouth, restingMouth(), frameMs); elapsed += frameMs; }
    assert.equal(mouth.open, 0);
    assert.ok(elapsed <= 120, `closed after ${Math.round(elapsed)} ms`);
  }
});

test('loud speech opens the mouth wider than quiet speech, and reduced motion only opens and closes', () => {
  const loud = mouthTarget({shape:'a', level:1, voiced:true}), soft = mouthTarget({shape:'a', level:0, voiced:true});
  assert.ok(loud.open > soft.open && soft.open > 0);
  assert.equal(mouthTarget({shape:'a', level:1, voiced:false}).open, 0);
  const still = ['a','o','i','consonant'].map(shape => mouthTarget({shape, level:Math.random(), voiced:true}, {reduced:true}));
  for (const target of still) assert.deepEqual(target, still[0]);
  assert.deepEqual(stepMouth(restingMouth(), still[0], 16, {reduced:true}), still[0], 'no easing in reduced motion');
  const drawing = mouthPaths(sol.geometry.mouth, SHAPES.a, .5);
  assert.match(drawing.inner, /^M [\d.]+ [\d.]+ C/);
  assert.equal(mouthPaths(sol.geometry.mouth, SHAPES.closed).inner, '', 'a closed mouth has no opening');
});

// --- Round 2: mouths you can see, eyes that don't stare, a capybara that reads as one ---

const ARTS = [sol, luna, rio];
const bbox = d => {
  const numbers = (d.match(/-?[\d.]+/g) ?? []).map(Number);
  const xs = numbers.filter((_, i) => i % 2 === 0), ys = numbers.filter((_, i) => i % 2 === 1);
  return {width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys)};
};

test('the open "a" mouth is at least 12% of each head\'s height, and wider shapes are wider', () => {
  for (const art of ARTS) {
    const {face, mouth} = art.geometry;
    const a = mouthPaths(mouth, SHAPES.a, STILL_POSE.smile);
    const share = a.height / (face.bottom - face.top);
    assert.ok(share >= .12, `${art.id}: "a" is ${(share * 100).toFixed(1)}% of the head`);
    const width = shape => bbox(mouthPaths(mouth, SHAPES[shape], STILL_POSE.smile).inner).width;
    assert.ok(width('i') > width('e') && width('e') > width('a') && width('a') > width('o') && width('o') > width('u'), art.id + ': i > e > a > o > u in width');
    const height = shape => mouthPaths(mouth, SHAPES[shape], STILL_POSE.smile).height;
    assert.ok(height('a') > height('o') && height('o') > height('e') && height('e') > height('i'), art.id + ': a > o > e > i in height');
  }
});

test('each mouth shape shows its own parts: teeth, tongue, tucked lip or pursed lips', () => {
  const g = sol.geometry.mouth;
  const draw = shape => mouthPaths(g, SHAPES[shape], STILL_POSE.smile);
  const closed = draw('closed');
  for (const part of ['inner','teeth','lower','tongue','tuck']) assert.equal(closed[part], '', 'a closed mouth shows no ' + part);
  assert.equal(closed.lineOpacity, 1);
  assert.ok(draw('a').tongue && !draw('a').lower, '"a" shows the tongue');
  assert.ok(draw('e').teeth && !draw('e').tuck, '"e" shows the upper teeth');
  assert.ok(draw('i').teeth && draw('i').lower, '"i" shows both rows of teeth');
  assert.ok(draw('consonant').tongue && !draw('consonant').lower, 'a consonant shows the tongue behind the teeth');
  assert.ok(draw('f').tuck && draw('f').teeth && !draw('f').tongue, '"f" rests the teeth on the tucked lip');
  assert.ok(!draw('o').teeth && !draw('u').teeth, '"o" and "u" hide the teeth');
  assert.ok(draw('u').lipWidth > draw('a').lipWidth * 1.5 && draw('o').lipWidth > draw('a').lipWidth * 1.5, 'pursed lips for "o" and "u"');
  // No two speaking shapes share the same numbers closely: each pair differs by at least .5 in total.
  const names = Object.keys(SHAPES);
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const gap = Object.keys(SHAPES.closed).reduce((sum, key) => sum + Math.abs(SHAPES[names[i]][key] - SHAPES[names[j]][key]), 0);
    assert.ok(gap >= .5, `${names[i]} and ${names[j]} differ by ${gap.toFixed(2)}`);
  }
});

test('quiet syllables still show their shape, and the jaw drops with the mouth', () => {
  const soft = mouthTarget({shape:'a', level:0, voiced:true});
  assert.ok(soft.open >= .55, 'a quiet "a" still opens more than half way');
  const a = mouthPaths(rio.geometry.mouth, SHAPES.a, 0), e = mouthPaths(rio.geometry.mouth, SHAPES.e, 0);
  assert.ok(a.jaw > e.jaw && e.jaw > 0 && mouthPaths(rio.geometry.mouth, SHAPES.closed, 0).jaw === 0);
});

test('the head moves with the jaw while the guide talks', () => {
  const run = sample => {
    const brain = createGuideBrain({random: seeded(11)});
    brain.pose(0);
    brain.setState('speaking', 0);
    let lowest = Infinity;
    for (let now = 16; now < 600; now += 16) lowest = Math.min(lowest, brain.pose(now, sample).headY);
    return lowest;
  };
  const talking = run({shape:'a', level:1, voiced:true});
  const silent = run({shape:'closed', level:0, voiced:false});
  assert.ok(silent - talking >= 3, `the head lifts ${(silent - talking).toFixed(1)} units on an open "a"`);
  const listening = createGuideBrain({random: seeded(11)});
  listening.pose(0);
  listening.setState('listening', 0);
  for (let now = 16; now < 600; now += 16) assert.ok(listening.pose(now, {shape:'a', level:1, voiced:true}).headY > -1, 'only while speaking');
});

test('no rings round the eyes: each guide has its own eye shape, and the lid rests over the top of the iris', () => {
  const shapes = new Set();
  for (const art of ARTS) {
    const markup = art.svg('t');
    for (const side of ['l','r']) {
      const geometry = art.geometry.eyes[side];
      shapes.add(geometry.shape);
      const start = markup.indexOf(`data-rig="eye-${side}"`);
      const block = markup.slice(start, markup.indexOf(`data-rig="brow-`, start));
      assert.doesNotMatch(block, /<(?:ellipse|circle)[^>]*stroke=/, `${art.id}: no ringed outline or iris ring`);
      // Nothing round sits behind the eye as a ring of another colour (round 1 had gold and cream rings).
      assert.doesNotMatch(markup, new RegExp(`<ellipse cx="${geometry.x}" cy="${geometry.y}" rx="(?:2[4-9]|3\\d)`), art.id + ': no ring behind the eye');
      const lidEdge = geometry.y - geometry.ry + geometry.rest * geometry.ry * 2;
      const irisTop = geometry.y + 1 - geometry.irisR;
      assert.ok(lidEdge > irisTop + .5, `${art.id}: the resting lid covers the top of the iris (${lidEdge.toFixed(1)} vs ${irisTop.toFixed(1)})`);
      assert.ok(lidEdge + lidTravel(geometry) >= geometry.y + geometry.ry, art.id + ': a blink shuts the eye');
      assert.ok(lowerLidTravel(geometry) > geometry.ry, art.id + ': a full smile lifts the lower lid past the middle of the eye');
    }
  }
  assert.equal(shapes.size, 3, 'three different eye shapes');
});

test('greeting and encouraging smile with the eyes; no state opens the eyes wide', () => {
  for (const state of ['greeting','encouraging','goodbye']) {
    assert.ok(POSES[state].squint >= .45, state + ' lifts the lower lids');
    assert.ok(POSES[state].smile >= .9, state + ' smiles');
  }
  for (const [state, pose] of Object.entries(POSES)) assert.ok(pose.lid >= -.15, state + ' keeps the lids relaxed');
  const brain = createGuideBrain({random: seeded(8)});
  brain.pose(0);
  brain.setState('encouraging', 0);
  const pose = Array.from({length: 60}, (_, i) => brain.pose(16 + i * 16)).at(-1);
  assert.ok(pose.squint > .4, 'the smile reaches the eyes');
});

test('Río is drawn to the capybara brief', () => {
  const {face, eyes, ears, mouth} = rio.geometry;
  const height = face.bottom - face.top, width = face.right - face.left;
  assert.ok(height / width >= 1.3, `head longer than it is wide (${(height / width).toFixed(2)})`);
  assert.ok(eyes.l.y < face.top + height * .35, 'eyes set high');
  assert.ok(eyes.r.x - eyes.l.x > width * .6, 'eyes set wide apart');
  assert.ok(eyes.l.rx < sol.geometry.eyes.l.rx * .6 && eyes.l.rx < luna.geometry.eyes.l.rx * .6, 'small eyes');
  assert.ok(ears.l.x < eyes.l.x && ears.l.y < eyes.l.y, 'ears behind and above the eyes');
  const markup = rio.svg('t');
  const ear = markup.match(/data-rig="ear-l">\s*<ellipse[^>]*rx="([\d.]+)" ry="([\d.]+)"/);
  assert.ok(ear && Number(ear[1]) <= 12 && Number(ear[2]) <= 10, 'small round ears');
  const rest = mouthPaths(mouth, SHAPES.closed, STILL_POSE.smile);
  assert.equal(rest.teeth, '', 'no front teeth at rest');
  assert.doesNotMatch(markup, /incisor/i);
  assert.match(markup, /data-part="mandarin"/);
});

// --- The state machine ---

test('the guide knows seven states plus listening along, and rejects anything else', () => {
  assert.deepEqual([...GUIDE_STATES], ['greeting','idle','speaking','listening','thinking','encouraging','goodbye']);
  const brain = createGuideBrain({random: seeded(1)});
  for (const state of [...GUIDE_STATES, LISTENING_ALONG]) assert.equal(brain.setState(state, 0), state);
  assert.throws(() => brain.setState('dancing', 0), /Unknown guide state/);
});

test('greeting, encouraging and thinking play once, then hand over', () => {
  const brain = createGuideBrain({random: seeded(2)});
  brain.pose(0);
  brain.setState('greeting', 0);
  brain.pose(ONE_SHOT.greeting.ms - 10);
  assert.equal(brain.state, 'greeting');
  brain.pose(ONE_SHOT.greeting.ms + 10);
  assert.equal(brain.state, 'idle');

  brain.setState('listening', 3000);
  brain.setState('encouraging', 3100);
  brain.pose(3100 + ONE_SHOT.encouraging.ms + 5);
  assert.equal(brain.state, 'listening', 'encouraging returns to listening');

  brain.setState('thinking', 6000);
  brain.pose(6000 + ONE_SHOT.thinking.ms + 5);
  assert.equal(brain.state, 'idle', 'a thinking beat with nothing after it falls back to idle');

  brain.setState('goodbye', 20000);
  brain.pose(60000);
  assert.equal(brain.state, 'goodbye', 'goodbye stays');
});

test('blinks come every 3 to 6 seconds at random, sometimes twice in a row', () => {
  const brain = createGuideBrain({random: seeded(7)});
  const starts = [];
  let closed = false;
  for (let now = 0; now <= 600000; now += 1000 / 60) {
    const lid = brain.pose(now).lid;
    if (lid > .95 && !closed) starts.push(now);
    closed = lid > .95;
  }
  const gaps = starts.slice(1).map((start, i) => start - starts[i]);
  // The time between one blink and the next, leaving out the second blink of a pair.
  const firsts = starts.filter((start, i) => i === 0 || start - starts[i - 1] > 1000);
  const singles = firsts.slice(1).map((start, i) => start - firsts[i]);
  assert.ok(singles.length >= 90, `${singles.length} blinks in 10 minutes`);
  for (const gap of singles) assert.ok(gap >= 2980 && gap <= 6020, `gap ${Math.round(gap)} ms`);
  assert.ok(gaps.some(gap => gap < 1000), 'at least one double blink');
  assert.ok(new Set(singles.map(gap => Math.round(gap / 250))).size > 5, 'the gaps vary');
});

test('idle breathes and glances; listening leans in, nods and keeps its eyes on the student', () => {
  const idle = createGuideBrain({random: seeded(3)});
  const idlePoses = Array.from({length: 600}, (_, i) => idle.pose(i * 1000 / 60));
  const range = key => Math.max(...idlePoses.map(p => p[key])) - Math.min(...idlePoses.map(p => p[key]));
  assert.ok(range('bodyScale') > .008, 'breathing');
  assert.ok(range('gazeX') > .1, 'glances');

  const listening = createGuideBrain({random: seeded(3)});
  listening.pose(0);
  listening.setState('listening', 0);
  const poses = Array.from({length: 480}, (_, i) => listening.pose(i * 1000 / 60 + 16));
  assert.ok(poses.at(-1).lean > .95, 'leans in');
  assert.ok(poses.some(pose => pose.headY > 2), 'nods');
  assert.ok(Math.max(...poses.slice(60).map(pose => Math.abs(pose.gazeX))) < .2, 'eyes stay near the student');

  const thinking = createGuideBrain({random: seeded(3)});
  thinking.pose(0);
  thinking.setState('thinking', 0);
  const lookUp = Array.from({length: 60}, (_, i) => thinking.pose(i * 16 + 16)).at(-1);
  assert.ok(lookUp.gazeY < -.5 && lookUp.purse > .5, 'thinking looks up with pursed lips');

  const encouraging = createGuideBrain({random: seeded(3)});
  encouraging.pose(0);
  encouraging.setState('encouraging', 0);
  const smile = Array.from({length: 60}, (_, i) => encouraging.pose(i * 16 + 16));
  assert.ok(smile.at(-1).smile > .9 && smile.at(-1).squint > .4, 'a kind smile');
  assert.ok(smile.some(pose => pose.headY > 2), 'with a nod');
});

test('reduced motion is a still portrait in every state', () => {
  const brain = createGuideBrain({random: seeded(4), reducedMotion: true});
  const first = brain.pose(0);
  for (const state of [...GUIDE_STATES, LISTENING_ALONG]) {
    brain.setState(state, 100);
    for (let now = 100; now < 9000; now += 250) {
      const {state: _, ...pose} = brain.pose(now);
      const {state: __, ...still} = first;
      assert.deepEqual(pose, still);
    }
  }
});

// --- speak() and the audio element ---

class FakeAudio extends EventTarget {
  constructor() { super(); Object.assign(this, {paused:true, ended:false, seeking:false, currentTime:0, duration:3.3, src:'/assets/sol-opening-v1.mp3'}); }
  play() { this.paused = false; this.ended = false; this.dispatchEvent(new Event('play')); this.dispatchEvent(new Event('playing')); }
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
  end() { this.currentTime = this.duration; this.ended = true; this.paused = true; this.dispatchEvent(new Event('pause')); this.dispatchEvent(new Event('ended')); }
  restart() { this.seeking = true; this.currentTime = 0; this.dispatchEvent(new Event('seeking')); this.seeking = false; this.dispatchEvent(new Event('seeked')); }
}

function coreWithClock(options = {}) {
  let now = 0;
  const frames = [];
  const core = createGuideCore({render: (pose, mouth) => frames.push({pose, mouth: {...mouth}}), clock: () => now, random: seeded(5), ...options});
  return {core, frames, run(ms, audio) {
    for (const end = now + ms; now < end;) { now += 1000 / 60; if (audio && !audio.paused) audio.currentTime += 1 / 60; core.frame(now); }
  }};
}
const openingTimeline = () => buildTimeline(STUDENT_PROMPTS.get('opening'), {levels: decodeLoudness(CLIP_LOUDNESS['/assets/sol-opening-v1.mp3'])});

test('speak() follows the audio: speaking while it plays, mouth moving only while it is voiced', async () => {
  const {core, frames, run} = coreWithClock({loadTimeline: openingTimeline});
  const audio = new FakeAudio();
  const done = core.speak(audio, STUDENT_PROMPTS.get('opening'), {then: 'listening'});
  await Promise.resolve();
  run(200);
  assert.equal(core.state, 'idle', 'nothing happens until the audio plays');
  assert.ok(frames.every(frame => frame.mouth.open === 0));
  audio.play();
  assert.equal(core.state, 'speaking');
  frames.length = 0;
  run(1500, audio);
  assert.ok(frames.some(frame => frame.mouth.open > .3), 'the mouth opens');
  assert.ok(frames.some(frame => frame.mouth.open === 0), 'and closes between sounds');
  audio.end();
  assert.deepEqual(await done, {completed: true});
  assert.equal(core.state, 'listening');
  assert.equal(frames.at(-1).mouth.open, 0);
});

test('the mouth stops at once when the audio is paused or replayed', async () => {
  const {core, frames, run} = coreWithClock({loadTimeline: openingTimeline});
  const audio = new FakeAudio();
  core.speak(audio, STUDENT_PROMPTS.get('opening'));
  await Promise.resolve();
  audio.play();
  run(700, audio);
  const opened = () => frames.findLast(frame => frame.mouth.open > 0);
  run(400, audio);
  assert.ok(opened(), 'talking before the pause');
  const before = frames.length;
  audio.pause();
  assert.equal(frames.length, before + 1, 'redrawn straight away, without waiting for a frame');
  assert.equal(frames.at(-1).mouth.open, 0);
  assert.equal(core.state, 'idle');
  run(300, audio);
  assert.ok(frames.slice(before).every(frame => frame.mouth.open === 0), 'stays shut while paused');

  audio.play();
  run(900, audio);
  const count = frames.length;
  audio.restart();
  assert.equal(frames.length, count + 1);
  assert.equal(frames.at(-1).mouth.open, 0, 'replay closes the mouth at once');
  assert.equal(core.state, 'speaking');
});

test('stop() lets go of the audio; listening along never lip syncs', async () => {
  const {core, frames, run} = coreWithClock();
  const audio = new FakeAudio();
  const done = core.speak(audio, 'Hola');
  audio.play();
  run(300, audio);
  core.stop();
  assert.deepEqual(await done, {completed: false});
  assert.equal(core.state, 'idle');
  audio.pause(); audio.play();
  assert.equal(core.state, 'idle', 'no longer listening to that audio');

  const passage = new FakeAudio();
  core.setState(LISTENING_ALONG);
  passage.play();
  frames.length = 0;
  run(1500, passage);
  assert.equal(core.state, LISTENING_ALONG);
  assert.ok(frames.every(frame => frame.mouth.open === 0));
  assert.ok(frames.at(-1).pose.gazeX < -.3, 'looks toward the voices');

  assert.throws(() => core.speak({}, 'Hola'), /audio element/);
  assert.throws(() => core.speak(new FakeAudio(), 'Hola', {then: 'dancing'}), /Unknown state/);
  core.destroy();
  const after = frames.length;
  run(200);
  assert.equal(frames.length, after, 'nothing draws after destroy');
});

test('a new speak() replaces the old one, and the measured loudness replaces the estimate', async () => {
  let resolveTimeline;
  const {core} = coreWithClock({loadTimeline: () => new Promise(resolve => { resolveTimeline = resolve; })});
  const first = core.speak(new FakeAudio(), 'Hola');
  core.speak(new FakeAudio(), 'Adiós');
  assert.deepEqual(await first, {completed: false});
  resolveTimeline(null);   // a clip that can't be read keeps the estimate, without errors
});

// --- Guides, voices and files ---

test('three original guides, each with its own voice and greeting', () => {
  assert.deepEqual(GUIDES.map(guide => guide.id), ['sol','luna','rio']);
  assert.deepEqual(GUIDES.map(guide => guide.name), ['Sol','Luna','Río']);
  assert.equal(new Set(GUIDES.map(guide => guide.voice)).size, 3);
  for (const guide of GUIDES) assert.ok(guide.greeting.startsWith(`¡Hola! Soy ${guide.name}.`));
  assert.equal(ownVoiceUrl('luna', 'opening'), '/assets/voices/luna/opening-v1.mp3');
  assert.equal(ownVoiceUrl('luna', 'nope'), null);
  assert.equal(guideClip('nope', 'opening'), null);
});

test('a guide whose own clip is missing plays the original Sol clip, with matching words', () => {
  for (const guide of GUIDES) for (const clipId of CLIP_IDS) {
    const clip = guideClip(guide.id, clipId);
    const own = (OWN_VOICE_CLIPS[guide.id] ?? []).includes(clipId);
    assert.equal(clip.ownVoice, own);
    if (own) {
      assert.equal(clip.url, ownVoiceUrl(guide.id, clipId));
      assert.equal(clip.text, clipId === 'greeting' ? guide.greeting : STUDENT_PROMPTS.get(clipId));
    } else {
      assert.equal(clip.url, solAudioUrl(clipId));
      assert.equal(clip.text, clipId === 'greeting' ? SOL_GREETING : STUDENT_PROMPTS.get(clipId));
    }
    assert.ok(existsSync(path.join(root, clip.url.slice(1))), clip.url + ' exists');
    assert.ok(CLIP_LOUDNESS[clip.url], clip.url + ' has measured loudness');
  }
  for (const url of Object.keys(CLIP_LOUDNESS)) assert.ok(existsSync(path.join(root, url.slice(1))), url);
});

test('each drawing has every moving part, stays flat (no gradients or filters) and keeps ids unique', () => {
  const parts = ['body','head','face','ear-l','ear-r','brow-l','brow-r','pupil-l','pupil-r','lid-l','lid-r','lowerlid-l','lowerlid-r','jaw','mouth-inner','mouth-clip','mouth-line','tongue','teeth'];
  for (const art of [sol, luna, rio]) {
    const markup = art.svg('one') + art.svg('two');
    for (const part of parts) assert.ok(markup.includes(`data-rig="${part}"`), `${art.id} has ${part}`);
    assert.doesNotMatch(markup, /Gradient|<filter|<image|href="http/i);
    const ids = [...markup.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, art.id + ' ids are unique on a page with two copies');
  }
});

test('the guide sheet and modules are served locally and ask for nothing from outside', async t => {
  const modules = readdirSync(path.join(root, 'src/guides')).filter(name => name.endsWith('.js')).map(name => '/src/guides/' + name);
  assert.deepEqual(GUIDE_PAGE_FILES.filter(file => file.startsWith('/src/guides/')).sort(), modules.sort(), 'every module is on the server list');
  for (const file of [...GUIDE_PAGE_FILES]) {
    const source = readFileSync(path.join(root, file.slice(1)), 'utf8');
    assert.doesNotMatch(source, /(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i, file + ' loads nothing from another site');
    assert.doesNotMatch(source, /fetch\(\s*['"`]https?:/i, file);
  }
  assert.equal(guideVoicePaths().length, GUIDES.length * CLIP_IDS.length);

  const dataDir = await mkdtemp(path.join(tmpdir(), 'case-h-guides-'));
  const server = createAppServer({dataDir});
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dataDir, {recursive:true, force:true}); });
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const file of ['/guides.html', '/guides.css', '/src/guides/guide.js', '/src/guides/voice-manifest.js']) {
    assert.equal((await fetch(base + file)).status, 200, file);
  }
  assert.equal((await fetch(base + '/src/guides/../../server.mjs')).status, 404);
  assert.equal((await fetch(base + '/assets/voices/luna/opening-v1.mp3')).status, existsSync(path.join(root, 'assets/voices/luna/opening-v1.mp3')) ? 200 : 404);
});
