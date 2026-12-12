import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';
import {PROMPTS} from '../src/examples.js';
import {listeningActivity} from '../src/listening.js';
import {createListeningPlayer} from '../src/listening-player.js';
import {mountPractice} from '../src/practice.js';

const prompt = id => PROMPTS.find(item => item.id === id);

// Exercise the actual event handlers without opening devices or playing sound.
function walkthrough(meta = {}) {
  let focused;
  function element() {
    const listeners = {};
    return {
      children: [], classList: {toggle() {}},
      setAttribute(key, value) { this[key] = value; },
      addEventListener(type, handler) { listeners[type] = handler; },
      click() { listeners.click(); },
      focus() { focused = this; },
      append(...children) { this.children.push(...children); },
      replaceChildren() { this.children = []; },
      contains(child) { return this.children.includes(child); }
    };
  }
  const elements = new Map();
  function get(selector) {
    if (!elements.has(selector)) elements.set(selector, element());
    return elements.get(selector);
  }
  const events = {}, audio = [];
  for (const [name, content] of Object.entries(meta)) get('meta[name="' + name + '"]').content = content;
  const player = createListeningPlayer(url => {
    const clip = {url, play() { audio.push(this); }, pause() { this.paused = true; }};
    return clip;
  });
  get('#finish').hidden = true;
  mountPractice({querySelector:get, createElement:element,
    defaultView:{addEventListener(type, handler) { events[type] = handler; }}}, player);
  return {get, audio, events, focused:()=>focused, choose:index=>get('#choices').children[index].click()};
}

test('practice opens without camera, microphone, student app, form fields or storage', async () => {
  const html = await readFile(new URL('../practice.html', import.meta.url), 'utf8');
  const js = await readFile(new URL('../src/practice.js', import.meta.url), 'utf8');
  assert.match(html, /src="\/src\/practice.js"/);
  assert.doesNotMatch(html, /app\.js|<input|<textarea|<video|<audio|autoplay/i);
  assert.doesNotMatch(js, /getUserMedia|MediaRecorder|Storage|indexedDB|fetch\(|newSession|saveSession|assessSession/);
  assert.match(html, /href="\/practice.html"[^>]*>Start over/);
  assert.match(html, /id="finish"[^>]*hidden[\s\S]*href="\/faculty-review.html"/);
  assert.match(html, /href="\/"[^>]*>Back to placement/);
  const {get, audio, choose} = walkthrough();
  assert.equal(audio.length, 0);
  assert.equal(get('#choices').hidden, true);
  choose(0);
  assert.equal(get('#step').textContent, 'Question 1 of 3');
});

test('both authored branches work silently and converge on the El huerto passage', () => {
  for (const [index, next] of ['past-event', 'routine-detail'].entries()) {
    const {get, audio, focused, choose} = walkthrough();
    get('#read').click();
    assert.equal(get('#read')['aria-expanded'], 'true');
    assert.equal(get('#script').children[0].textContent, prompt('opening').es);
    assert.equal(get('#choices').children[index].textContent, prompt('opening').responses[index].text);
    choose(index);
    assert.equal(get('#step').textContent, 'Question 2 of 3');
    assert.equal(focused(), get('#topic'));
    assert.equal(get('#choices').hidden, true);
    assert.equal(get('#script').hidden, true);
    get('#read').click();
    assert.equal(get('#script').children[0].textContent, prompt(next).es);
    get('#read').click();
    assert.equal(get('#script').hidden, true);
    assert.equal(get('#choices').hidden, false);
    choose(0);
    const garden = listeningActivity('garden-v1');
    assert.equal(get('#topic').textContent, garden.title);
    get('#read').click();
    assert.equal(get('#script').children.length, garden.lines.length + 1);
    assert.equal(get('#script').children.at(-1).textContent, garden.question);
    choose(1);
    assert.equal(get('#walkthrough').hidden, true);
    assert.equal(get('#finish').hidden, false);
    assert.equal(focused(), get('#finish h1'));
    assert.equal(audio.length, 0);
  }
});

test('audio requires an explicit click on each question and replays stop on navigation', async () => {
  const {get, audio, events, choose} = walkthrough();
  for (const [index, file] of ['sol-opening-v1', 'sol-past-event-v1', 'listening-garden-v1'].entries()) {
    assert.equal(audio.length, index * 2);
    get('#play').click();
    const clip = audio.at(-1);
    assert.equal(clip.url, '/assets/' + file + '.mp3');
    assert.ok((await stat(new URL('..' + clip.url, import.meta.url))).size > 0);
    clip.onplaying();
    assert.equal(get('#choices').hidden, true);
    clip.onended();
    assert.equal(get('#play span').textContent, 'Listen again');
    assert.equal(get('#choices').hidden, false);
    get('#play').click();
    const replay = audio.at(-1);
    replay.onplaying();
    if (index === 2) events.pagehide();
    choose(0);
    assert.equal(replay.paused, true);
    assert.equal(replay.onended, null);
  }
  assert.equal(get('#finish').hidden, false);
  assert.equal(audio.length, 6);
});

test('stopping early keeps choices closed and playback errors open a usable transcript', () => {
  const {get, audio} = walkthrough();
  get('#play').click();
  audio[0].onplaying();
  get('#play').click();
  assert.equal(audio[0].paused, true);
  assert.equal(get('#choices').hidden, true);
  get('#play').click();
  audio[1].onerror();
  assert.equal(get('#script').hidden, false);
  assert.equal(get('#choices').hidden, false);
  assert.equal(get('#read')['aria-expanded'], 'true');
  assert.match(get('#guidance').textContent, /couldn’t play/);
});

test('practice uses only advertised local files, including the original fallback for missing prompts', () => {
  const {get, audio, choose} = walkthrough({'habla-voice':'elevenlabs-v1', 'habla-voice-clips':'opening, garden-v1'});
  assert.equal(audio.length, 0);
  for (const expected of ['/assets/local-voice/sol-opening.mp3', '/assets/sol-past-event-v1.mp3',
    '/assets/local-voice/listening-garden-v1.mp3']) {
    get('#play').click();
    const clip = audio.at(-1);
    assert.equal(clip.url, expected);
    clip.onplaying();clip.onended();
    choose(0);
  }
});
