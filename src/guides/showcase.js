// guides.html: every guide in every state, and a player for watching the lip sync.
import {GUIDES, GUIDE_STATES, LISTENING_ALONG, createGuide, drawMouthShape, guideClip} from './guide.js';
import {MOUTH_SHAPES} from './visemes.js';
import {CLIP_IDS} from './voices.js';
import {tickerStats} from './ticker.js';
import {STUDENT_PROMPTS} from '../student-audio.js';
import {listeningAudioUrl} from '../listening.js';

const STATE_NAMES = {greeting:'Greeting', idle:'Idle', speaking:'Speaking', listening:'Listening', thinking:'Thinking',
  encouraging:'Encouraging', goodbye:'Goodbye', [LISTENING_ALONG]:'Listening along'};
const PASSAGE = {url: listeningAudioUrl('voices-v1'), title: 'Las voces del barrio'};
const $ = id => document.getElementById(id);

// --- The sheet: 3 guides × 7 states, plus the listening-along pose used during passages.
const sheet = $('sheet');
const looping = [];
for (const guide of GUIDES) {
  const row = document.createElement('section');
  row.className = 'guides-row';
  row.setAttribute('aria-label', guide.name);
  const own = guideClip(guide.id, 'greeting').ownVoice;
  row.innerHTML = `<header class="guides-row-head"><h3 class="pf-name">${guide.name}</h3><span class="pf-label">${guide.animal}</span>
    <span class="pf-status ${own ? 'pf-status--ok' : 'pf-status--open'}">${own ? 'Own voice: ' + guide.voice : 'Voice: ' + guide.voice + ' not recorded yet. Plays the Sol clips.'}</span></header>
    <div class="guides-row-tiles"></div>`;
  const tiles = row.querySelector('.guides-row-tiles');
  for (const state of [...GUIDE_STATES, LISTENING_ALONG]) {
    const figure = document.createElement('figure');
    figure.className = 'guides-tile' + (state === LISTENING_ALONG ? ' guides-tile--extra' : '');
    figure.innerHTML = `<div class="guides-tile-art"></div><figcaption class="pf-label">${STATE_NAMES[state]}</figcaption>`;
    tiles.append(figure);
    const animated = createGuide(figure.firstElementChild, guide.id);
    animated.setState(state);
    looping.push({guide: animated, state});
  }
  sheet.append(row);
}
// Greeting, encouraging and thinking play once and then settle, so replay them here.
setInterval(() => {
  if (document.hidden) return;
  for (const {guide, state} of looping) if (guide.state !== state) guide.setState(state);
}, 3200);

// --- The mouth drawings, one row per guide.
const SHAPE_NAMES = {closed:'Closed · m b p', a:'a', e:'e', i:'i · y', o:'o', u:'u', consonant:'Consonant · t d s n l r', f:'f'};
const mouths = $('mouths');
for (const guide of GUIDES) {
  const row = document.createElement('div');
  row.className = 'guides-row-tiles guides-mouth-row';
  row.setAttribute('aria-label', guide.name + ' mouth shapes');
  for (const shape of MOUTH_SHAPES) {
    const figure = document.createElement('figure');
    figure.className = 'guides-tile guides-tile--mouth';
    figure.innerHTML = `<div class="guides-tile-art"></div><figcaption class="pf-label">${guide.name} · ${SHAPE_NAMES[shape]}</figcaption>`;
    row.append(figure);
    drawMouthShape(figure.firstElementChild, guide.id, shape);
  }
  mouths.append(row);
}

// --- Reduced motion: still portraits.
const still = $('still');
for (const guide of GUIDES) {
  const figure = document.createElement('figure');
  figure.className = 'guides-tile';
  figure.innerHTML = `<div class="guides-tile-art"></div><figcaption class="pf-label">${guide.name} · still</figcaption>`;
  still.append(figure);
  createGuide(figure.firstElementChild, guide.id, {reducedMotion: true});
}

// --- The lip sync player.
const audio = $('player-audio'), caption = $('player-caption'), select = $('player-clip');
const play = $('player-play'), stopButton = $('player-stop'), passage = $('player-passage');
let current = GUIDES[0].id;
let playerGuide = createGuide($('player-guide'), current);

for (const id of CLIP_IDS) {
  const option = document.createElement('option');
  option.value = id;
  option.textContent = id === 'greeting' ? 'Greeting' : STUDENT_PROMPTS.get(id);
  select.append(option);
}
select.value = 'opening';

const options = $('player-guides');
for (const guide of GUIDES) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'guides-choice-option';
  button.dataset.guide = guide.id;
  button.textContent = guide.name;
  button.setAttribute('aria-pressed', String(guide.id === current));
  button.addEventListener('click', () => choose(guide.id));
  options.append(button);
}

function showClip() {
  const clip = guideClip(current, select.value);
  caption.textContent = clip.text;
  $('player-voice').textContent = clip.ownVoice ? 'In ' + GUIDES.find(g => g.id === current).name + '’s own voice.' :
    'This guide’s own voice isn’t recorded yet, so it plays the original Sol clip.';
  return clip;
}

function stopAll() {
  audio.onended = null;
  audio.pause();
  playerGuide.stop();
}

function choose(id) {
  if (id === current) return;
  stopAll();
  playerGuide.destroy();
  current = id;
  playerGuide = createGuide($('player-guide'), id);
  for (const button of options.children) button.setAttribute('aria-pressed', String(button.dataset.guide === id));
  showClip();
}

play.addEventListener('click', () => {
  const clip = showClip();
  if (!audio.src.endsWith(clip.url)) audio.src = clip.url;
  audio.currentTime = 0;
  playerGuide.speak(audio, clip.text, {then: 'listening'});
  audio.play().catch(() => playerGuide.stop());
});
stopButton.addEventListener('click', () => { stopAll(); playerGuide.setState('idle'); });
passage.addEventListener('click', () => {
  stopAll();
  caption.textContent = PASSAGE.title + ' (two voices)';
  audio.src = PASSAGE.url;
  playerGuide.setState(LISTENING_ALONG);
  audio.onended = () => { audio.onended = null; playerGuide.setState('idle'); showClip(); };
  audio.play().catch(() => playerGuide.setState('idle'));
});
select.addEventListener('change', () => { stopAll(); showClip(); });
showClip();

// For the automated checks in qa/: lets a script reach the player guide.
window.guideSheet = {get player() { return playerGuide; }, audio, get frames() { return tickerStats.frames; }};
