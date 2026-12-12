// Checks for the student site (Case H tasks 3 and 4). Run with the app started (npm start):
//   node qa/upgrade/student-check.cjs [http://127.0.0.1:4371]
// Uses the Playwright and Chromium installed on the machine (not a project dependency), with a
// fake camera and microphone. Goes from welcome to the finish screen with each guide at
// 1440×900 and 390×844, saves a screenshot of every screen to qa/upgrade/, then checks a
// blocked-sound start, reduced motion, and 320 px wide. Task 4 adds the About you step (with
// its Spanish 1 note) and the kind early finish after two unfamiliar answers in a row, and the
// teacher review that shows both. Round 2 adds the phone call: at 390×844 and 320×568, at every
// question, the answer button and both "unfamiliar" choices must be fully on screen without
// scrolling; and the teacher review's "Reported by the student" labels and the lower-course
// reason rule. Exits 1 if a check fails.
const {chromium} = require('playwright');
const path = require('node:path');
const base = process.argv[2] || 'http://127.0.0.1:4371';
const origin = new URL(base).origin;
const out = name => path.join(__dirname, name);
const failures = [];
const check = (ok, message) => { console.log((ok ? 'PASS ' : 'FAIL ') + message); if (!ok) failures.push(message); };
const GUIDES = [['sol', 'Sol'], ['luna', 'Luna'], ['rio', 'Río']];
const SIZES = [[1440, 900], [390, 844]];

async function openPage(browser, width, height, extra = {}) {
  const context = await browser.newContext({viewport: {width, height}, deviceScaleFactor: 1, permissions: ['camera', 'microphone'], ...extra});
  const page = await context.newPage();
  const problems = [], outside = [];
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('pageerror', error => problems.push(error.message));
  page.on('request', request => { const url = request.url(); if (/^https?:/.test(url) && new URL(url).origin !== origin) outside.push(url); });
  return {context, page, problems, outside};
}

const guideState = page => page.$eval('.call-guide', el => el.dataset.guideState);
const questionKey = page => page.$eval('.student-interview', el => el.dataset.question || '');
const PHONE_WIDTH = 600;

// On a phone the answer button and both "unfamiliar" choices are fully inside the screen and
// not covered, at the top of the page, at the bottom and where the page was, so a student never
// scrolls to answer. Runs only at 600 px wide and under.
async function controlsOnScreen(page, label) {
  if (page.viewportSize().width > PHONE_WIDTH) return;
  const problems = await page.evaluate(async () => {
    const found = [], was = window.scrollY;
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
    for (const y of [0, document.documentElement.scrollHeight, was]) {
      window.scrollTo(0, y);
      await frame();
      for (const selector of ['#send-reply', '[data-action="unknown"]', '[data-action="not-learned"]']) {
        const el = document.querySelector(selector), box = el?.getBoundingClientRect();
        if (!box || !box.width || !box.height) { found.push(`${selector} is not shown`); continue; }
        if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) {
          found.push(`${selector} is outside the screen at scroll ${Math.round(scrollY)} (${Math.round(box.top)} to ${Math.round(box.bottom)} of ${innerHeight})`);
          continue;
        }
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        if (!el.contains(hit)) found.push(`${selector} is covered by ${hit?.className || hit?.tagName}`);
      }
    }
    return found;
  });
  const size = page.viewportSize();
  check(problems.length === 0, `${label}: at ${size.width}×${size.height} the answer button and both "unfamiliar" choices are fully on screen without scrolling${problems.length ? ': ' + problems.join('; ') : ''}`);
}

// Phone only: right after the student taps Read, the captions are on screen above the docked
// answer block, even if they had scrolled down to reach the Read link. A passage taller than the
// room above the block must at least start at the top of the screen.
async function captionsOnScreen(page, label) {
  const size = page.viewportSize();
  if (size.width > PHONE_WIDTH) return;
  await page.waitForTimeout(150);
  const where = await page.evaluate(() => {
    const caption = document.getElementById('student-question-text').getBoundingClientRect();
    const dock = document.querySelector('.student-answer').getBoundingClientRect();
    return {top: Math.round(caption.top), bottom: Math.round(caption.bottom), dock: Math.round(dock.top)};
  });
  const fits = where.bottom <= where.dock, tooTall = where.bottom - where.top > where.dock - 16;
  check(where.top >= 0 && (fits || (tooTall && where.top <= 16)), `${label}: at ${size.width}×${size.height} the captions are on screen above the answer block after tapping Read (${where.top} to ${where.bottom}, answer block at ${where.dock}${fits ? '' : ', too tall to fit, so it starts at the top'})`);
}

// Phone only: the guide's mouth and chin are inside the guide tile, above the docked answer
// block, and not covered by the guide's name plate or the student's camera inset. On the
// smallest phone with captions shown, the name plate used to cover the mouth (break pass, round 2).
async function mouthInView(page, label) {
  const size = page.viewportSize();
  if (size.width > PHONE_WIDTH) return;
  const found = await page.evaluate(() => {
    const box = el => el && el.getBoundingClientRect();
    const parts = ['jaw', 'mouth-line', 'mouth-inner'].map(name => box(document.querySelector(`.call-guide [data-rig="${name}"]`))).filter(b => b && b.width && b.height);
    if (!parts.length) return ['no mouth drawn'];
    const mouth = {top: Math.min(...parts.map(b => b.top)), bottom: Math.max(...parts.map(b => b.bottom)), left: Math.min(...parts.map(b => b.left)), right: Math.max(...parts.map(b => b.right))};
    const tile = box(document.querySelector('.call-guide-tile')), dock = box(document.querySelector('.student-answer'));
    const covers = b => b && b.left < mouth.right && b.right > mouth.left && b.top < mouth.bottom && b.bottom > mouth.top;
    const problems = [];
    if (mouth.top < tile.top || mouth.bottom > tile.bottom || mouth.left < tile.left || mouth.right > tile.right) problems.push('mouth outside the guide tile');
    if (getComputedStyle(document.querySelector('.student-answer')).position === 'fixed' && mouth.bottom > dock.top) problems.push('mouth under the answer block');
    if (covers(box(document.querySelector('.call-guide-tile > .call-plate')))) problems.push('name plate covers the mouth');
    if (covers(box(document.querySelector('.call-you-tile')))) problems.push('camera inset covers the mouth');
    return problems;
  });
  check(found.length === 0, `${label}: at ${size.width}×${size.height} the guide's mouth is in view${found.length ? ': ' + found.join('; ') : ''}`);
}

async function toConversation(page, guideId) {
  await page.goto(base + '/', {waitUntil: 'networkidle'});
  await page.waitForSelector('.guide-option');
  await page.click(`.guide-option:has(input[value="${guideId}"])`);
  await page.waitForTimeout(600);
  return page;
}

// About you, with a typical student's answers unless others are given. Fake data only.
const TYPICAL = {years: '2', lastCourse: 'Spanish 2', lastSchool: 'Invented Middle School', homeSpanish: 'sometimes'};
async function aboutYou(page, answers = TYPICAL, shot) {
  await page.waitForSelector('.about-form');
  await page.selectOption('#about-years', answers.years);
  await page.selectOption('#about-course', answers.lastCourse);
  await page.fill('#about-school', answers.lastSchool);
  await page.check(`input[name="homeSpanish"][value="${answers.homeSpanish}"]`);
  if (shot) await page.screenshot({path: out(shot), fullPage: true});
  await page.click('[data-action="about-continue"]');
}

async function deviceCheck(page, {about = TYPICAL, shot} = {}) {
  await page.click('[data-action="start-intake"]');
  await aboutYou(page, about, shot);
  await page.click('[data-action="enable-media"]');
  await page.waitForSelector('#record-consent');
  await page.check('#record-consent');
  await page.waitForTimeout(700);
}

async function startCall(page) {
  await page.click('[data-action="begin-session"]');
  await page.waitForSelector('.student-interview #student-play');
  await page.evaluate(() => {
    window.__guideStates = [];
    const slot = document.querySelector('.call-guide');
    const note = () => { const s = slot.dataset.guideState; if (window.__guideStates.at(-1) !== s) window.__guideStates.push(s); };
    note();
    new MutationObserver(note).observe(slot, {attributes: true, attributeFilter: ['data-guide-state']});
  });
}

// One question: the guide asks it by itself; the student stops or hears it out, then answers.
async function answer(page, {shot, listenFully = false, unfamiliar = false, label}) {
  const key = await questionKey(page);
  const passage = await page.$eval('#student-play', button => button.dataset.action === 'play-listening');
  await page.waitForFunction(() => document.querySelector('#student-play')?.dataset.symbol === 'stop', null, {timeout: 9000});
  await page.waitForTimeout(passage ? 700 : 900);
  const asking = await guideState(page);
  check(passage ? asking === 'listening-along' : asking === 'speaking', `${label}: the guide ${passage ? 'listens along to the passage' : 'asks the question out loud'} by itself (${asking})`);
  await controlsOnScreen(page, `${label} while the guide ${passage ? 'plays the passage' : 'asks'}`);
  await mouthInView(page, `${label} while the guide ${passage ? 'plays the passage' : 'asks'}`);
  if (shot) await page.screenshot({path: out(shot(passage ? 'passage' : 'asking'))});
  if (listenFully && !passage) {
    await page.waitForFunction(() => document.querySelector('#student-play')?.dataset.symbol === 'play', null, {timeout: 20000});
    await page.waitForTimeout(400);
    check(await guideState(page) === 'listening', `${label}: after the question the guide listens (${await guideState(page)})`);
  } else {
    await page.click('#student-play');   // Stop audio
    await page.waitForTimeout(250);
  }
  if (passage || listenFully) {
    await page.click('#student-read');
    await page.waitForSelector('#student-question-text:not([hidden])');
    await captionsOnScreen(page, label);
    await controlsOnScreen(page, `${label} with captions shown`);
    await mouthInView(page, `${label} with captions shown`);
    if (shot) await page.screenshot({path: out(shot('captions'))});
  }
  if (unfamiliar) {
    await page.click('[data-action="unknown"]');
    await page.waitForTimeout(350);
    const kind = await guideState(page);
    check(kind === 'encouraging', `${label}: "I don’t understand" gets a kind smile (${kind})`);
    if (shot) await page.screenshot({path: out(shot('encouraging'))});
  } else {
    if (!passage && !listenFully) await page.click('#student-read');
    await page.waitForFunction(() => { const b = document.querySelector('#send-reply'); return b && !b.disabled; }, null, {timeout: 9000});
    await controlsOnScreen(page, `${label} when the answer button is ready`);
    await page.click('#send-reply');
  }
  return key;
}

async function fullRun(browser, width, height, guideId, name) {
  const {context, page, problems, outside} = await openPage(browser, width, height);
  const shotName = screen => `student-${guideId}-${screen}-${width}.png`;
  await toConversation(page, guideId);
  check(await page.$eval('[data-action="play-greeting"] span:last-child', el => el.textContent) === 'Hear ' + name, `${width} ${name}: the greeting button says Hear ${name}`);
  await page.click('[data-action="play-greeting"]');
  await page.waitForTimeout(1200);
  const greeter = await page.$eval(`.guide-option:has(input[value="${guideId}"]) [data-guide-slot]`, el => el.dataset.guideState);
  check(greeter === 'speaking', `${width} ${name}: the chosen guide lip syncs its greeting on the welcome screen (${greeter})`);
  await page.screenshot({path: out(shotName('1-welcome')), fullPage: width < 800});
  await page.click('[data-action="play-greeting"]');
  await deviceCheck(page, {shot: shotName('1b-about-you')});
  await page.screenshot({path: out(shotName('2-device-check')), fullPage: width < 800});
  await startCall(page);
  check(await page.$eval('.student-interview h1', el => el.textContent) === 'Conversation with ' + name, `${width} ${name}: the call is with ${name}`);
  let turn = 0, keys = new Set();
  while (await page.$('.student-interview #student-play') && turn < 12) {
    turn++;
    const label = `${width} ${name} question ${turn}`;
    const shot = turn <= 3 || turn === 5 ? screen => shotName(`3-conversation-q${turn}-${screen}`) : null;
    const key = await answer(page, {shot, label, listenFully: turn === 1, unfamiliar: turn === 3});
    keys.add(key);
    // The thinking beat between an answer and the next question.
    const next = await Promise.race([
      page.waitForSelector('.student-result', {timeout: 12000}).then(() => 'finished'),
      page.waitForFunction(previous => { const root = document.querySelector('.student-interview'); return root && root.dataset.question !== previous; }, key, {timeout: 12000}).then(() => 'next')
    ]);
    if (next === 'next' && turn === 2) {
      const beat = await guideState(page);
      check(beat === 'thinking', `${label}: a thinking beat before the next question (${beat})`);
      await page.screenshot({path: out(shotName('3-conversation-thinking'))});
    }
    if (next === 'finished') break;
  }
  check(keys.size === turn, `${width} ${name}: each question was asked once (${turn} questions)`);
  await page.waitForSelector('.student-result h1');
  await page.waitForFunction(() => !/Saving/.test(document.querySelector('.student-result h1').textContent), null, {timeout: 20000});
  await page.waitForTimeout(900);
  const finish = await page.$eval('.student-result h1', el => el.textContent);
  check(/submitted|ended|saved/i.test(finish), `${width} ${name}: reached the finish screen ("${finish}")`);
  const goodbye = await page.$eval('.result-guide-art', el => el.dataset.guideState).catch(() => 'none');
  check(goodbye === 'goodbye', `${width} ${name}: the guide says goodbye on the finish screen (${goodbye})`);
  await page.screenshot({path: out(shotName('4-finish')), fullPage: width < 800});
  const states = await page.evaluate(() => window.__guideStates || []);
  const saved = await page.evaluate(async () => {
    const id = sessionStorage.getItem('pomfret-spanish-placement.attempt.v1');
    if (!document.querySelector('meta[name="placement-storage"][content="browser"]')) {
      const response = await fetch('/api/student-attempts/' + id);
      return response.ok ? (await response.json()).session : null;
    }
    // The public build saves in this browser's IndexedDB: look through every store for the attempt.
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('pomfret-placement-public-v1'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    for (const name of db.objectStoreNames) {
      const all = await new Promise(resolve => { const r = db.transaction(name).objectStore(name).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => resolve([]); });
      const found = all.map(item => item?.session ?? item).find(item => item?.id === id && item?.conditions);
      if (found) return found;
    }
    return null;
  });
  check(saved?.conditions?.guide === guideId, `${width} ${name}: the attempt saved the guide (${saved?.conditions?.guide})`);
  check(saved?.learner?.studentReport?.lastCourse === 'Spanish 2' && saved.learner.studentReport.homeSpanish === 'sometimes', `${width} ${name}: the attempt saved About you (${JSON.stringify(saved?.learner?.studentReport)})`);
  check(!saved?.earlyFinish, `${width} ${name}: one unfamiliar answer does not end the call early`);
  check(['speaking', 'listening', 'thinking', 'encouraging'].every(s => states.includes(s)), `${width} ${name}: guide states seen on the call: ${states.filter((s, i) => states.indexOf(s) === i).join(', ')}`);
  check(problems.length === 0, `${width} ${name}: no console errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
  check(outside.length === 0, `${width} ${name}: no request outside ${origin}${outside.length ? ': ' + outside.join(' ') : ''}`);
  await context.close();
}

// The browser keeps the sound off: the Play button stays, and the question text stays hidden.
async function blockedRun(browser) {
  const {context, page, problems} = await openPage(browser, 1440, 900);
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    window.__blockSound = true;
    HTMLMediaElement.prototype.play = function () {
      if (window.__blockSound && !this.muted) return Promise.reject(new DOMException('Sound is off until you tap', 'NotAllowedError'));
      return play.call(this);
    };
  });
  await toConversation(page, 'luna');
  await deviceCheck(page);
  await startCall(page);
  await page.waitForTimeout(2200);
  const label = await page.$eval('#student-play span:last-child', el => el.textContent);
  const hidden = await page.$eval('#student-question-text', el => el.hidden);
  const guidance = await page.$eval('#answer-guidance', el => el.textContent);
  check(/^Play (question|passage)/.test(label), `blocked sound: the Play button is shown ("${label}")`);
  check(hidden, 'blocked sound: the Spanish text stays hidden until the student asks for it');
  check(/kept the sound off/.test(guidance), `blocked sound: the student is told ("${guidance}")`);
  await page.screenshot({path: out('student-blocked-sound-1440.png')});
  await page.evaluate(() => { window.__blockSound = false; });
  await page.click('#student-play');
  await page.waitForFunction(() => document.querySelector('#student-play')?.dataset.symbol === 'stop', null, {timeout: 5000}).catch(() => {});
  check(await page.$eval('#student-play', b => b.dataset.symbol) === 'stop', 'blocked sound: Play question then plays it');
  check(problems.length === 0, `blocked sound: no console errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
  await context.close();
}

// Reduced motion: still portraits whose mouths only open and close; the call still works.
async function reducedRun(browser) {
  const {context, page, problems} = await openPage(browser, 1440, 900, {reducedMotion: 'reduce'});
  await toConversation(page, 'rio');
  await deviceCheck(page);
  await startCall(page);
  await page.waitForFunction(() => document.querySelector('#student-play')?.dataset.symbol === 'stop', null, {timeout: 9000});
  const moved = await page.evaluate(async () => {
    const head = document.querySelector('.call-guide [data-rig="head"]');
    const before = head.getAttribute('transform');
    await new Promise(resolve => setTimeout(resolve, 1500));
    return before !== head.getAttribute('transform');
  });
  check(!moved, 'reduced motion: the guide’s head stays still while it speaks');
  await page.screenshot({path: out('student-reduced-motion-1440.png')});
  check(problems.length === 0, `reduced motion: no console errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
  await context.close();
}

// 320 px wide: nothing scrolls sideways, and every tap target is at least 44 px tall.
async function narrowRun(browser) {
  const {context, page, problems} = await openPage(browser, 320, 640);
  const measure = async screen => {
    const result = await page.evaluate(() => {
      const wide = document.documentElement.scrollWidth;
      const small = [];
      for (const el of document.querySelectorAll('button, summary, select, input.pf-input, .about-choice, .guide-option, .record-permission label, a.sample-link, .student-result a')) {
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height || el.closest('dialog:not([open])') || el.closest('[hidden]')) continue;
        if (box.height < 44) small.push(`${el.className || el.tagName} "${el.textContent.trim().slice(0, 30)}" ${Math.round(box.height)}px`);
      }
      return {wide, small};
    });
    check(result.wide <= 320, `320 px ${screen}: fits without sideways scrolling (${result.wide} px)`);
    check(result.small.length === 0, `320 px ${screen}: tap targets at least 44 px tall${result.small.length ? ': ' + result.small.join('; ') : ''}`);
    // Scroll to the top first: a full-page capture of a scrolled page draws the hidden,
    // fixed skip link inside the picture although no one can see it in the browser.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({path: out(`student-320-${screen}.png`), fullPage: true});
  };
  await toConversation(page, 'luna');
  await measure('welcome');
  await page.click('[data-action="student-help"]');
  await measure('help');
  await page.click('.student-close');
  await page.click('[data-action="start-intake"]');
  await page.waitForSelector('.about-form');
  await page.click('[data-action="about-continue"]');
  await measure('about-you-missing');
  await page.selectOption('#about-years', '0');
  await page.selectOption('#about-course', 'none');
  await page.check('input[name="homeSpanish"][value="no"]');
  await page.click('[data-action="about-continue"]');
  await page.waitForSelector('.about-note');
  await measure('about-spanish-1');
  await page.click('[data-action="about-change"]');
  await page.waitForSelector('.about-form');
  await measure('about-you');
  await page.check('input[name="homeSpanish"][value="yes"]');
  await page.click('[data-action="about-continue"]');
  await page.click('[data-action="enable-media"]');
  await page.waitForSelector('#record-consent');
  await page.check('#record-consent');
  await page.waitForTimeout(700);
  await measure('device-check');
  await startCall(page);
  await page.waitForFunction(() => document.querySelector('#student-play')?.dataset.symbol === 'stop', null, {timeout: 9000});
  await page.click('#student-play');
  await page.click('#student-read');
  await measure('conversation');
  await page.click('[data-action="student-finish"]');
  await measure('finish-dialog');
  await page.click('[data-action="student-submit"]');
  await page.waitForFunction(() => /submitted|ended|saved/i.test(document.querySelector('.student-result h1')?.textContent || ''), null, {timeout: 20000});
  await page.waitForTimeout(600);
  await measure('finish');
  check(problems.length === 0, `320 px: no console errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
  await context.close();
}

// About you: missing answers are named, and a student with no classes and no Spanish at home
// sees a kind Spanish 1 note with a link to have the conversation anyway.
async function aboutRun(browser, width, height) {
  const {context, page, problems, outside} = await openPage(browser, width, height);
  await toConversation(page, 'sol');
  await page.click('[data-action="start-intake"]');
  await page.waitForSelector('.about-form');
  const step = await page.$eval('.placement-progress [aria-current="step"] .step-name', el => el.textContent);
  check(step === 'About you', `${width} about: About you is its own step before the device check (${step})`);
  await page.click('[data-action="about-continue"]');
  const invalid = await page.$$eval('[aria-invalid="true"]', els => els.map(el => el.id || el.tagName));
  const focused = await page.evaluate(() => document.activeElement?.id);
  check(invalid.length === 3, `${width} about: Continue with no answers marks three questions (${invalid.join(', ')})`);
  check(focused === 'about-years', `${width} about: focus moves to the first missing answer (${focused})`);
  check(await page.$('.device-grid') === null, `${width} about: the device check waits for the answers`);
  await page.screenshot({path: out(`student-about-missing-${width}.png`), fullPage: true});
  await page.fill('#about-school', 'Invented School');
  await page.press('#about-school', 'Enter');
  await page.waitForTimeout(300);
  check(!new URL(page.url()).search, `${width} about: Enter in the school box doesn't put answers in the address (${page.url()})`);
  await page.selectOption('#about-years', '0');
  await page.selectOption('#about-course', 'none');
  await page.check('input[name="homeSpanish"][value="no"]');
  await page.reload({waitUntil: 'networkidle'});
  await page.click('[data-action="start-intake"]');
  await page.waitForSelector('.about-form');
  const kept = await page.evaluate(() => [document.querySelector('#about-years').value, document.querySelector('#about-school').value, document.querySelector('input[name="homeSpanish"]:checked')?.value]);
  check(kept.join('|') === '0|Invented School|no', `${width} about: a reload keeps the answers in this tab (${kept.join('|')})`);
  await page.click('[data-action="about-continue"]');
  await page.waitForSelector('.about-note');
  const note = await page.$eval('.about-note h1', el => el.textContent);
  check(note === 'You’ll start in Spanish 1', `${width} about: a student with no classes and no Spanish at home sees the Spanish 1 note ("${note}")`);
  await page.screenshot({path: out(`student-about-spanish-1-${width}.png`), fullPage: true});
  await page.click('[data-action="about-anyway"]');
  await page.waitForSelector('.device-grid');
  check(true, `${width} about: Have the conversation anyway opens the device check`);
  await page.click('[data-action="nav"][data-route="about"]');
  await page.waitForSelector('.about-note, .about-form');
  check(problems.length === 0, `${width} about: no console errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
  check(outside.length === 0, `${width} about: no request outside ${origin}${outside.length ? ': ' + outside.join(' ') : ''}`);
  await context.close();
}

// The kind early finish: after two unfamiliar answers in a row the guide thanks the student and
// the call goes to the finish screen. The teacher review says where it ended and shows About you.
async function earlyRun(browser, width, height) {
  const {context, page, problems, outside} = await openPage(browser, width, height);
  await toConversation(page, 'luna');
  await deviceCheck(page, {about: {years: '1', lastCourse: 'Spanish 1', lastSchool: 'Invented Day School', homeSpanish: 'no'}});
  await startCall(page);
  const label = `${width} early finish`;
  const first = await answer(page, {label: label + ' question 1'});
  await page.waitForFunction(previous => document.querySelector('.student-interview')?.dataset.question !== previous, first, {timeout: 12000});
  const second = await answer(page, {label: label + ' question 2', unfamiliar: true});
  await page.waitForFunction(previous => document.querySelector('.student-interview')?.dataset.question !== previous, second, {timeout: 12000});
  check(await page.$('.student-interview #student-play') !== null, `${label}: one unfamiliar answer keeps the call going`);
  await page.waitForFunction(() => document.querySelector('#student-play')?.dataset.symbol === 'stop', null, {timeout: 9000});
  await page.click('#student-play');
  await page.waitForTimeout(250);
  await page.click('[data-action="not-learned"]');
  await page.waitForFunction(() => /Saying thanks/.test(document.querySelector('#guide-status')?.textContent || ''), null, {timeout: 5000});
  const thanks = await page.evaluate(() => ({caption: document.querySelector('#student-question-text')?.textContent || '', state: document.querySelector('.call-guide')?.dataset.guideState, hidden: document.querySelector('#student-question-text')?.hidden}));
  check(/Muchas gracias/.test(thanks.caption) && !thanks.hidden, `${label}: the guide thanks the student ("${thanks.caption.trim()}")`);
  check(thanks.state === 'encouraging', `${label}: with a kind smile (${thanks.state})`);
  const leftover = await page.$$eval('.student-interview #send-reply, .student-interview .skip-answer button', els => els.filter(el => el.getClientRects().length).length);
  check(leftover === 0, `${label}: no answer buttons stay on screen while the guide says thanks (${leftover})`);
  await page.screenshot({path: out(`student-early-finish-thanks-${width}.png`)});
  await page.waitForSelector('.student-result h1', {timeout: 12000});
  await page.waitForFunction(() => !/Saving/.test(document.querySelector('.student-result h1').textContent), null, {timeout: 20000});
  await page.waitForTimeout(700);
  const early = await page.$eval('.early-note', el => el.textContent).catch(() => '');
  check(/two questions in a row/.test(early), `${label}: the finish screen explains kindly ("${early.slice(0, 60)}…")`);
  await page.screenshot({path: out(`student-early-finish-${width}.png`), fullPage: width < 800});
  const id = await page.evaluate(() => sessionStorage.getItem('pomfret-spanish-placement.attempt.v1'));
  // The teacher review in the studio, on the same browser.
  await page.goto(base + '/studio', {waitUntil: 'networkidle'});
  await page.click('.sidebar [data-route="review"]');
  await page.click(`[data-action="open-review"][data-id="${id}"]`);
  await page.waitForSelector('.review-detail');
  const record = await page.$eval('.early-finish', el => el.textContent).catch(() => '');
  check(/ended early/.test(record) && /questions 2 and 3/.test(record), `${label}: the teacher record says where it ended ("${record.slice(0, 90)}…")`);
  const reported = await page.$eval('.student-report', el => el.textContent).catch(() => '');
  check(/Reported by the student/.test(reported) && /Invented Day School/.test(reported), `${label}: teacher review shows About you labeled Reported by the student`);
  const highest = await page.$eval('[data-review-coursework="highestCourse"]', el => el.value);
  check(highest === 'Spanish 1', `${label}: the coursework form starts from the student's answer (${highest})`);
  // Round 2: every field filled from About you says so beside the field, until a teacher edits it.
  const marked = () => page.$$eval('#coursework-review .reported-tag', els => els.map(el => el.closest('label').firstChild.textContent.trim()).join(' | '));
  const marks = await marked();
  check(marks === 'Years studying Spanish | Highest prior course | Previous Spanish courses | Learning setting', `${label}: each field filled from About you is marked Reported by the student (${marks})`);
  const issues = () => page.$eval('#decision-issues', el => el.textContent);
  await page.selectOption('#placement', 'Spanish 1');
  await page.waitForTimeout(600);
  check(!/Record a reason/.test(await issues()), `${label}: repeating a course only the student reported needs no reason`);
  await page.selectOption('[data-review-coursework="highestCourse"]', 'Spanish 2');
  await page.waitForTimeout(800);
  const after = await marked();
  check(after === 'Years studying Spanish | Previous Spanish courses | Learning setting', `${label}: editing the highest course takes its mark off (${after})`);
  check(/Record a reason/.test(await issues()), `${label}: once the teacher sets the highest course, placing lower needs a reason`);
  await page.$eval('#coursework-review', el => el.scrollIntoView({block: 'start', behavior: 'instant'}));
  await page.waitForTimeout(900);
  await page.screenshot({path: out(`teacher-review-reported-edited-${width}.png`)});
  await page.reload({waitUntil: 'networkidle'});
  await page.click('.sidebar [data-route="review"]');
  await page.click(`[data-action="open-review"][data-id="${id}"]`);
  await page.waitForSelector('.review-detail');
  const edited = await page.$eval('[data-review-coursework="highestCourse"]', el => el.value);
  check(edited === 'Spanish 2', `${label}: the teacher can still edit it (${edited})`);
  // The page scrolls smoothly: wait for it to settle before each picture.
  await page.$eval('#recording-review', el => el.scrollIntoView({block: 'start', behavior: 'instant'}));
  await page.waitForTimeout(900);
  await page.screenshot({path: out(`teacher-review-early-finish-${width}.png`)});
  await page.$eval('#coursework-review', el => el.scrollIntoView({block: 'start', behavior: 'instant'}));
  await page.waitForTimeout(900);
  await page.screenshot({path: out(`teacher-review-about-you-${width}.png`)});
  check(problems.length === 0, `${label}: no console errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
  check(outside.length === 0, `${label}: no request outside ${origin}${outside.length ? ': ' + outside.join(' ') : ''}`);
  await context.close();
}

// The phone call on the smallest screen, 320×568: every question, with the answer button and
// both "unfamiliar" choices on screen the whole time (checked inside answer()), and pictures of
// the first two questions as the student sees them.
async function phoneRun(browser, width = 320, height = 568) {
  const {context, page, problems, outside} = await openPage(browser, width, height);
  await toConversation(page, 'rio');
  await deviceCheck(page);
  await startCall(page);
  const inset = await page.evaluate(() => {
    const guide = document.querySelector('.call-guide-tile').getBoundingClientRect(), you = document.querySelector('.call-you-tile').getBoundingClientRect();
    return {inside: you.top >= guide.top && you.right <= guide.right + 1 && you.bottom <= guide.bottom && you.left >= guide.left, share: you.width / guide.width};
  });
  check(inset.inside && inset.share < 0.35, `${width}×${height}: the student's camera is a small inset in the guide tile (${Math.round(inset.share * 100)}% of its width)`);
  let turn = 0;
  const keys = new Set();
  while (await page.$('.student-interview #student-play') && turn < 12) {
    turn++;
    const label = `${width}×${height} question ${turn}`;
    const shot = turn <= 2 ? screen => `student-phone-${width}x${height}-q${turn}-${screen}.png` : null;
    const key = await answer(page, {shot, label, listenFully: turn === 1});
    keys.add(key);
    const next = await Promise.race([
      page.waitForSelector('.student-result', {timeout: 12000}).then(() => 'finished'),
      page.waitForFunction(previous => { const root = document.querySelector('.student-interview'); return root && root.dataset.question !== previous; }, key, {timeout: 12000}).then(() => 'next')
    ]);
    if (next === 'finished') break;
  }
  check(keys.size === turn && turn >= 3, `${width}×${height}: went through every question once (${turn} questions)`);
  await page.waitForSelector('.student-result h1');
  check(problems.length === 0, `${width}×${height}: no console errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
  check(outside.length === 0, `${width}×${height}: no request outside ${origin}${outside.length ? ': ' + outside.join(' ') : ''}`);
  await context.close();
}

// The studio overview's guide slot now holds a live Sol, at both sizes.
async function studioRun(browser) {
  for (const [width, height] of SIZES) {
    const {context, page, problems, outside} = await openPage(browser, width, height);
    await page.goto(base + '/studio', {waitUntil: 'networkidle'});
    await page.waitForSelector('.avatar-scene .guide-slot svg.guide-art', {timeout: 8000});
    const slot = await page.$eval('.avatar-scene .guide-slot', el => ({guide: el.dataset.guide, state: el.dataset.guideState, label: el.querySelector('svg')?.getAttribute('aria-label') || ''}));
    check(slot.guide === 'sol' && /Sol/.test(slot.label), `studio ${width}: the overview shows a live Sol (${slot.guide}, ${slot.state})`);
    await page.waitForTimeout(400);
    await page.screenshot({path: out(`studio-guide-overview-${width}.png`)});
    await page.screenshot({path: out(`studio-overview-${width}.png`), fullPage: true});
    check(problems.length === 0, `studio ${width}: no console errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
    check(outside.length === 0, `studio ${width}: no request outside ${origin}${outside.length ? ': ' + outside.join(', ') : ''}`);
    await context.close();
  }
}

(async () => {
  const only = process.env.ONLY;
  const browser = await chromium.launch({args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=document-user-activation-required']});
  try {
    for (const [width, height] of SIZES) {
      for (const [id, name] of GUIDES) {
        if (only && only !== id) continue;   // ONLY=sol|luna|rio runs one guide; ONLY=extras skips these
        try { await fullRun(browser, width, height, id, name); } catch (error) { check(false, `${width} ${name}: run stopped: ${error.message.split('\n')[0]}`); }
      }
    }
    if (!only || only === 'extras') {
      for (const run of [blockedRun, reducedRun, narrowRun, phoneRun, studioRun]) {
        try { await run(browser); } catch (error) { check(false, `${run.name} stopped: ${error.message.split('\n')[0]}`); }
      }
    }
    // ONLY=phone runs just the 320×568 call.
    if (only === 'phone') {
      try { await phoneRun(browser); } catch (error) { check(false, `phoneRun stopped: ${error.message.split('\n')[0]}`); }
    }
    // ONLY=task4 runs just the About you and early finish paths.
    if (!only || only === 'extras' || only === 'task4') {
      for (const [width, height] of SIZES) {
        for (const run of [aboutRun, earlyRun]) {
          try { await run(browser, width, height); } catch (error) { check(false, `${run.name} ${width} stopped: ${error.message.split('\n')[0]}`); }
        }
      }
    }
  } finally { await browser.close(); }
  console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll student checks passed.');
  process.exit(failures.length ? 1 : 0);
})();
