// Mouth-shape check for the guides (Case H round 2). Run with the app started (npm start):
//   node qa/upgrade/mouth-check.cjs [http://127.0.0.1:4371]
// Uses the Playwright and Chromium that are installed on the machine (not a project dependency).
//
// 1. Finds the phone call size: the guide's drawing on the conversation screen at 390×844.
// 2. For each guide, draws all eight mouth drawings (closed plus the seven speaking shapes)
//    at that size, one CSS pixel per screen pixel, and compares every pair. Two drawings
//    "differ" at a pixel when any colour channel changes by more than PIXEL_STEP. It fails
//    if any pair differs over less than MIN_SHARE of the open "a" mouth's area.
// 3. Checks that the open "a" mouth is at least MIN_HEIGHT of the head's height there.
// 4. Saves, for each guide, a strip of eight frames taken 90 ms apart while the guide says
//    one question clip in a tile of that size, and the mouth chart, to qa/upgrade/review/.
//
// The frames come from the real guide code playing the clip's real loudness. Time is run by
// Playwright's clock and the audio element is a stand-in that reports the clip's playing
// time, so each frame lands exactly where it should instead of whenever a screenshot finishes.
// Exits 1 if a check fails.
const {chromium} = require('playwright');
const path = require('node:path');
const fs = require('node:fs');

const base = process.argv[2] || 'http://127.0.0.1:4371';
const GUIDES = ['sol', 'luna', 'rio'];
const SHAPES = ['closed', 'a', 'e', 'i', 'o', 'u', 'consonant', 'f'];
const MIN_SHARE = 0.25;      // every pair must differ over at least 25% of the open "a" mouth's area
const PIXEL_STEP = 40;       // a channel change over 40 (of 255) counts as a visible difference
const MIN_HEIGHT = 0.12;     // the open "a" mouth is at least 12% of the head's height
const FALLBACK_TILE = {width: 346, height: 216};   // the 390 px call tile before round 2, if the page can't be reached
const CLIP = 'opening';
const STRIP = {frames: 8, stepMs: 90, leadMs: 120};
const review = name => path.join(__dirname, 'review', name);
const failures = [];
const check = (ok, message) => { console.log((ok ? 'PASS ' : 'FAIL ') + message); if (!ok) failures.push(message); };

// The guide tile on the student's conversation screen, at a phone size.
async function phoneTile(browser) {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 1, permissions: ['camera', 'microphone']});
  const page = await context.newPage();
  try {
    await page.goto(base + '/', {waitUntil: 'networkidle'});
    await page.click('.guide-option:has(input[value="sol"])');
    await page.click('[data-action="start-intake"]');
    await page.waitForSelector('.about-form');
    await page.selectOption('#about-years', '2');
    await page.selectOption('#about-course', 'Spanish 2');
    await page.fill('#about-school', 'Invented Middle School');
    await page.check('input[name="homeSpanish"][value="sometimes"]');
    await page.click('[data-action="about-continue"]');
    await page.click('[data-action="enable-media"]');
    await page.waitForSelector('#record-consent');
    await page.check('#record-consent');
    await page.click('[data-action="begin-session"]');
    await page.waitForSelector('.call-guide .guide-art', {timeout: 8000});
    // The guide's drawing itself, in case the layout ever makes it smaller than its tile.
    const box = await page.$eval('.call-guide .guide-art', el => { const r = el.getBoundingClientRect(); return {width: Math.round(r.width), height: Math.round(r.height)}; });
    return {...box, measured: true};
  } catch (error) {
    console.log(`NOTE could not reach the conversation screen (${error.message.split('\n')[0]}); using the round 1 tile size.`);
    return {...FALLBACK_TILE, measured: false};
  } finally {
    await context.close();
  }
}

// Runs in the page: draws each mouth shape, rasterizes it and compares every pair.
async function measureShapes({guide, tile, shapes, step}) {
  const {drawMouthShape} = await import('/src/guides/guide.js');
  const {SHAPES} = await import('/src/guides/mouth.js');
  const {mouthPaths} = await import('/src/guides/mouth.js');
  const {STILL_POSE} = await import('/src/guides/states.js');
  const art = (await import(`/src/guides/${guide}.js`))[guide];
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:0;top:0;width:${tile.width}px;height:${tile.height}px`;
  document.body.append(host);

  // Where the 400×400 artwork lands in the tile (preserveAspectRatio xMidYMax meet).
  const scale = Math.min(tile.width, tile.height) / 400;
  const offsetX = (tile.width - 400 * scale) / 2, offsetY = tile.height - 400 * scale;
  const toPx = (x, y) => [offsetX + x * scale, offsetY + y * scale];
  const {x, y, width, depth} = art.geometry.mouth;
  const [left, top] = toPx(x - width * 1.1, y - depth * .4);
  const [right, bottom] = toPx(x + width * 1.1, y + depth * 2.2);
  const box = {left: Math.floor(left), top: Math.floor(top), right: Math.ceil(right), bottom: Math.ceil(bottom)};

  async function raster(shape) {
    drawMouthShape(host, guide, shape);
    const svg = host.querySelector('svg').cloneNode(true);
    svg.setAttribute('width', tile.width);
    svg.setAttribute('height', tile.height);
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = tile.width; canvas.height = tile.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, tile.width, tile.height);
    return context.getImageData(0, 0, tile.width, tile.height).data;
  }
  const pictures = {};
  for (const shape of shapes) pictures[shape] = await raster(shape);

  // The open "a" mouth: its area from the drawn outline, and its height against the head.
  const mouthA = mouthPaths(art.geometry.mouth, SHAPES.a, STILL_POSE.smile);
  const svgNS = 'http://www.w3.org/2000/svg';
  const probe = document.createElementNS(svgNS, 'svg');
  const outline = document.createElementNS(svgNS, 'path');
  outline.setAttribute('d', mouthA.inner);
  probe.append(outline);
  document.body.append(probe);
  const length = outline.getTotalLength();
  let area = 0, previous = outline.getPointAtLength(0);
  for (let i = 1; i <= 400; i++) {
    const point = outline.getPointAtLength(length * i / 400);
    area += previous.x * point.y - point.x * previous.y;
    previous = point;
  }
  const areaPx = Math.abs(area) / 2 * scale * scale;
  const openHeightPx = outline.getBBox().height * scale;
  const headHeightPx = (art.geometry.face.bottom - art.geometry.face.top) * scale;
  probe.remove();
  host.remove();

  const pairs = [];
  for (let a = 0; a < shapes.length; a++) for (let b = a + 1; b < shapes.length; b++) {
    const one = pictures[shapes[a]], two = pictures[shapes[b]];
    let changed = 0;
    for (let py = box.top; py < box.bottom; py++) for (let px = box.left; px < box.right; px++) {
      const i = (py * tile.width + px) * 4;
      if (Math.abs(one[i] - two[i]) > step || Math.abs(one[i + 1] - two[i + 1]) > step || Math.abs(one[i + 2] - two[i + 2]) > step) changed++;
    }
    pairs.push({pair: shapes[a] + '/' + shapes[b], changed, share: changed / areaPx});
  }
  return {pairs, areaPx, openHeightPx, headHeightPx, scale};
}

// Runs in the page: puts the guide in a tile and starts it saying one clip on a stand-in
// audio element whose playing time follows the page's (Playwright-controlled) clock.
async function startClip({guide, tile, clipId}) {
  const {createGuide, guideClip} = await import('/src/guides/guide.js');
  const {buildTimeline, decodeLoudness} = await import('/src/guides/timing.js');
  const {CLIP_LOUDNESS} = await import('/src/guides/voice-manifest.js');
  document.body.innerHTML = '';
  document.body.style.cssText = 'margin:0;background:#000';
  const el = document.createElement('div');
  el.id = 'tile';
  el.style.cssText = `width:${tile.width}px;height:${tile.height}px`;
  document.body.append(el);
  const clip = guideClip(guide, clipId);
  const levels = decodeLoudness(CLIP_LOUDNESS[clip.url]);
  const timeline = buildTimeline(clip.text, {levels});
  class StandInAudio extends EventTarget {
    constructor(src) { super(); this.src = this.currentSrc = new URL(src, location.href).href; this.paused = true; this.ended = false; this.seeking = false; this.duration = levels.length / 100; this.started = 0; }
    get currentTime() { return this.paused ? 0 : Math.min(this.duration, (performance.now() - this.started) / 1000); }
    play() { this.started = performance.now(); this.paused = false; this.dispatchEvent(new Event('play')); this.dispatchEvent(new Event('playing')); }
  }
  const audio = new StandInAudio(clip.url);
  const live = createGuide(el, guide, {reducedMotion: false});
  live.speak(audio, clip.text, {then: 'listening'});
  for (let i = 0; i < 5; i++) await Promise.resolve();   // the measured loudness replaces the estimate
  audio.play();
  window.stripClip = {audio, timeline, live};
  return {speechStartMs: timeline.segments[0].start, url: clip.url, text: clip.text};
}

const frameInfo = () => {
  const {audio, timeline} = window.stripClip;
  const ms = audio.currentTime * 1000;
  const frame = Math.floor(ms / timeline.frameMs);
  let shape = 'closed';
  for (const cue of timeline.cues) { if (cue.at <= ms) shape = cue.shape; else break; }
  const voiced = (timeline.levels[frame] ?? 0) > timeline.threshold;
  const d = document.querySelector('#tile [data-rig="mouth-inner"]');
  return {ms: Math.round(ms), shape: voiced ? shape : 'between sounds', open: d.getAttribute('visibility') === 'visible', state: window.stripClip.live.state};
};

async function strip(browser, guide, tile) {
  const context = await browser.newContext({viewport: {width: tile.width + 40, height: tile.height + 40}, deviceScaleFactor: 2});
  const page = await context.newPage();
  await page.clock.install({time: new Date('2026-12-11T12:00:00Z')});
  await page.goto(base + '/guides.html', {waitUntil: 'networkidle'});
  await page.clock.pauseAt(new Date('2026-12-11T12:01:00Z'));   // time stands still between frames
  const info = await page.evaluate(startClip, {guide, tile, clipId: CLIP});
  await page.clock.runFor(info.speechStartMs + STRIP.leadMs);
  const frames = [];
  for (let i = 0; i < STRIP.frames; i++) {
    if (i) await page.clock.runFor(STRIP.stepMs);
    const meta = await page.evaluate(frameInfo);
    const picture = await (await page.$('#tile')).screenshot();
    frames.push({...meta, picture: picture.toString('base64')});
  }
  await context.close();
  return {info, frames};
}

async function saveStrip(browser, guide, tile, {info, frames}) {
  const context = await browser.newContext({viewport: {width: 1600, height: 600}, deviceScaleFactor: 2});
  const page = await context.newPage();
  const cells = frames.map(f => `<figure><img src="data:image/png;base64,${f.picture}" width="${tile.width}" height="${tile.height}"><figcaption>${(f.ms / 1000).toFixed(2)} s · ${f.shape}</figcaption></figure>`).join('');
  await page.setContent(`<!doctype html><style>
    body{margin:0;font:13px/1.3 -apple-system,system-ui,sans-serif;color:#1a1a1a;background:#fff}
    .strip{display:inline-block;padding:16px}
    h1{font-size:15px;font-weight:600;margin:0 0 4px} p{margin:0 0 12px;color:#555;max-width:${tile.width * 4}px}
    .row{display:grid;grid-template-columns:repeat(4,${tile.width}px);gap:8px}
    figure{margin:0} img{display:block;border:1px solid #ccc} figcaption{padding-top:4px;color:#333}
  </style><div class="strip"><h1>${guide === 'rio' ? 'Río' : guide[0].toUpperCase() + guide.slice(1)} · ${frames.length} frames, ${STRIP.stepMs} ms apart, ${tile.width}×${tile.height} call tile (390 px wide phone)</h1>
  <p lang="es">Clip: ${info.url} · “${info.text}”</p><div class="row">${cells}</div></div>`);
  await (await page.$('.strip')).screenshot({path: review(`strip-${guide}.png`)});
  await context.close();
}

async function mouthChart(browser, tile) {
  const context = await browser.newContext({viewport: {width: 1600, height: 900}, deviceScaleFactor: 2});
  const page = await context.newPage();
  await page.goto(base + '/guides.html', {waitUntil: 'networkidle'});
  await page.evaluate(async ({tile, guides, shapes}) => {
    const {drawMouthShape} = await import('/src/guides/guide.js');
    document.body.innerHTML = `<div id="chart" style="display:inline-grid;grid-template-columns:repeat(${shapes.length},${tile.width}px);gap:6px;padding:12px;background:#fff;font:12px system-ui"></div>`;
    const chart = document.querySelector('#chart');
    for (const guide of guides) for (const shape of shapes) {
      const cell = document.createElement('figure');
      cell.style.margin = '0';
      cell.innerHTML = `<div style="width:${tile.width}px;height:${tile.height}px"></div><figcaption>${guide} · ${shape}</figcaption>`;
      chart.append(cell);
      drawMouthShape(cell.firstElementChild, guide, shape);
    }
  }, {tile, guides: GUIDES, shapes: SHAPES});
  await (await page.$('#chart')).screenshot({path: review('mouth-shapes-phone.png')});
  await context.close();
}

(async () => {
  fs.mkdirSync(path.join(__dirname, 'review'), {recursive: true});
  const browser = await chromium.launch({args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']});
  const tile = await phoneTile(browser);
  console.log(`Phone call tile: ${tile.width}×${tile.height} CSS px${tile.measured ? ' (measured on the conversation screen at 390×844)' : ' (fallback)'}`);
  console.log(`Threshold: every pair of mouth drawings differs over at least ${MIN_SHARE * 100}% of the open "a" mouth's area (a pixel counts when a colour channel changes by more than ${PIXEL_STEP}).`);

  const page = await (await browser.newContext({viewport: {width: 1200, height: 900}, deviceScaleFactor: 1})).newPage();
  await page.goto(base + '/guides.html', {waitUntil: 'networkidle'});
  for (const guide of GUIDES) {
    const result = await page.evaluate(measureShapes, {guide, tile, shapes: SHAPES, step: PIXEL_STEP});
    const weakest = result.pairs.reduce((low, pair) => pair.share < low.share ? pair : low);
    const below = result.pairs.filter(pair => pair.share < MIN_SHARE);
    console.log(`${guide}: open "a" mouth ${result.areaPx.toFixed(0)} px²; closest pair ${weakest.pair} at ${(weakest.share * 100).toFixed(0)}%`);
    console.log('  ' + result.pairs.map(pair => `${pair.pair} ${(pair.share * 100).toFixed(0)}%`).join(', '));
    check(below.length === 0, `${guide}: all ${result.pairs.length} pairs of the 8 mouth drawings differ by at least ${MIN_SHARE * 100}% of the "a" mouth${below.length ? ' (too close: ' + below.map(pair => `${pair.pair} ${(pair.share * 100).toFixed(0)}%`).join(', ') + ')' : ''}`);
    const ratio = result.openHeightPx / result.headHeightPx;
    check(ratio >= MIN_HEIGHT, `${guide}: open "a" mouth is ${result.openHeightPx.toFixed(1)} px of a ${result.headHeightPx.toFixed(1)} px head (${(ratio * 100).toFixed(1)}%, needs ${MIN_HEIGHT * 100}%)`);
  }

  for (const guide of GUIDES) {
    const taken = await strip(browser, guide, tile);
    await saveStrip(browser, guide, tile, taken);
    const opened = taken.frames.filter(frame => frame.open).length;
    const shapes = new Set(taken.frames.filter(frame => frame.open).map(frame => frame.shape));
    console.log(`${guide} strip: ${taken.frames.map(frame => `${frame.ms}ms ${frame.shape}${frame.open ? '' : ' (shut)'}`).join(' | ')}`);
    check(taken.frames.every(frame => frame.state === 'speaking') && opened >= 5 && shapes.size >= 3,
      `${guide}: strip of ${taken.frames.length} frames while speaking, mouth open in ${opened}, ${shapes.size} different shapes (qa/upgrade/review/strip-${guide}.png)`);
  }
  await mouthChart(browser, tile);
  await browser.close();
  console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll mouth checks passed.');
  process.exit(failures.length ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
