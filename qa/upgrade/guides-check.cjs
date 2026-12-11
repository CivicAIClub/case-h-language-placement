// Checks for guides.html (Case H task 1). Run with the app started (npm start):
//   node qa/upgrade/guides-check.cjs [http://127.0.0.1:4371]
// Uses the Playwright and Chromium that are installed on the machine (not a project dependency).
// Saves screenshots to qa/upgrade/ and prints a summary. Exits 1 if a check fails.
const {chromium} = require('playwright');
const path = require('node:path');
const base = process.argv[2] || 'http://127.0.0.1:4371';
const out = name => path.join(__dirname, name);
const failures = [];
const check = (ok, message) => { console.log((ok ? 'PASS ' : 'FAIL ') + message); if (!ok) failures.push(message); };

(async () => {
  const browser = await chromium.launch({args: ['--autoplay-policy=no-user-gesture-required']});
  const origin = new URL(base).origin;

  // 1. The sheet at both sizes: no console errors, no requests to other sites, screenshots.
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const context = await browser.newContext({viewport: {width, height}, deviceScaleFactor: 2});
    const page = await context.newPage();
    const problems = [], outside = [];
    page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
    page.on('pageerror', error => problems.push(error.message));
    page.on('request', request => { if (new URL(request.url()).origin !== origin) outside.push(request.url()); });
    await page.goto(base + '/guides.html', {waitUntil: 'networkidle'});
    await page.waitForTimeout(1500);
    const tiles = await page.$$eval('.guides-row .guides-tile-art', nodes => nodes.map(node => node.dataset.guideState));
    check(tiles.length === 24, `${width}×${height}: 3 guides × 7 states + listening along drawn (${tiles.length} tiles)`);
    await page.screenshot({path: out(`guides-${width}.png`)});
    await page.screenshot({path: out(`guides-full-${width}.png`), fullPage: true, scale: 'css'});
    // Play a question so the player is caught mid-sentence.
    await page.click('#player-play');
    await page.waitForTimeout(900);
    await (await page.$('.guides-player')).screenshot({path: out(`guides-player-${width}.png`)});
    await page.click('#player-stop');
    check(problems.length === 0, `${width}×${height}: no console errors${problems.length ? ': ' + problems.join(' | ') : ''}`);
    check(outside.length === 0, `${width}×${height}: no request outside ${origin}${outside.length ? ': ' + outside.join(' ') : ''}`);
    await context.close();
  }

  // 2. Frame rate with the CPU slowed 4×, while the big guide speaks, and lip sync accuracy.
  const context = await browser.newContext({viewport: {width: 1440, height: 900}, deviceScaleFactor: 1});
  const page = await context.newPage();
  await page.goto(base + '/guides.html', {waitUntil: 'networkidle'});
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', {rate: 4});
  await page.waitForTimeout(800);
  const result = await page.evaluate(async () => {
    const {audio, player} = window.guideSheet;
    document.querySelector('#player-clip').value = 'interpretation';   // the longest question
    document.querySelector('#player-play').click();
    await new Promise(resolve => audio.addEventListener('playing', resolve, {once: true}));
    const inner = document.querySelector('#player-guide [data-rig="mouth-inner"]');
    const frames = [], samples = [];
    let changes = 0, last = inner.getAttribute('d');
    await new Promise(resolve => {
      const start = performance.now();
      function tick(now) {
        frames.push(now);
        const d = inner.getAttribute('d');
        if (d !== last) { changes++; last = d; }
        samples.push([audio.currentTime, inner.getAttribute('visibility') === 'visible']);
        if (now - start < 5000 && !audio.ended) requestAnimationFrame(tick); else resolve();
      }
      requestAnimationFrame(tick);
    });
    const gaps = frames.slice(1).map((time, i) => time - frames[i]);
    const seconds = (frames.at(-1) - frames[0]) / 1000;
    return {fps: (frames.length - 1) / seconds, slow: gaps.filter(gap => gap > 25).length, total: gaps.length,
      state: player.state, changes, samples, src: new URL(audio.currentSrc).pathname};
  });
  check(result.fps >= 50, `4× slower CPU: speaking guide runs at ${result.fps.toFixed(1)} frames a second (${result.slow} of ${result.total} frames over 25 ms)`);
  check(result.state === 'speaking' || result.state === 'listening', `player guide state during the clip: ${result.state}`);
  check(result.changes > 40, `mouth redrawn ${result.changes} times while speaking`);

  // Does the mouth follow the recording? Compare open/closed against the clip's measured loudness.
  const {CLIP_LOUDNESS} = await import(path.join(__dirname, '../../src/guides/voice-manifest.js'));
  const {decodeLoudness, speechSegments} = await import(path.join(__dirname, '../../src/guides/timing.js'));
  const levels = decodeLoudness(CLIP_LOUDNESS[result.src]);
  const {threshold} = speechSegments(levels);
  let agree = 0, counted = 0;
  for (const [time, open] of result.samples) {
    const frame = Math.round(time * 100);
    if (frame <= 2 || frame >= levels.length - 2) continue;
    // Skip the edges of each sound, where a frame of delay is expected.
    const near = [frame - 3, frame, frame + 3].map(index => levels[index] > threshold);
    if (near[0] !== near[1] || near[1] !== near[2]) continue;
    counted++;
    if (near[1] === open) agree++;
  }
  check(counted > 50 && agree / counted >= .85, `mouth open while the voice sounds and shut in silences: ${(100 * agree / Math.max(1, counted)).toFixed(0)}% of ${counted} frames`);
  await cdp.send('Emulation.setCPUThrottlingRate', {rate: 1});

  // 3. Nothing animates while the tab is hidden. A headless browser can't put a tab in the
  // background, so the page is told it is hidden the way a browser tells it (visibilitychange
  // with document.hidden true). Browsers also stop requestAnimationFrame in hidden tabs; this
  // checks that the guides stop on their own and that no timer keeps drawing.
  await page.click('#player-stop');
  await page.click('#player-play');
  await page.waitForTimeout(300);
  const hidden = await page.evaluate(async () => {
    const say = state => {
      if (state === 'hidden') {
        Object.defineProperty(document, 'hidden', {configurable: true, get: () => true});
        Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => 'hidden'});
      } else { delete document.hidden; delete document.visibilityState; }
      document.dispatchEvent(new Event('visibilitychange'));
    };
    say('hidden');
    await new Promise(resolve => setTimeout(resolve, 100));
    const before = window.guideSheet.frames;
    let mutations = 0;
    const observer = new MutationObserver(list => { mutations += list.length; });
    observer.observe(document.querySelector('#main'), {attributes: true, subtree: true});
    await new Promise(resolve => setTimeout(resolve, 4000));
    observer.disconnect();
    const result = {frames: window.guideSheet.frames - before, mutations};
    say('visible');
    await new Promise(resolve => setTimeout(resolve, 500));
    result.resumed = window.guideSheet.frames - before - result.frames;
    window.guideSheet.audio.pause();
    return result;
  });
  check(hidden.frames === 0 && hidden.mutations === 0, `while hidden (guide mid-sentence, sheet looping its states): ${hidden.frames} animation frames, ${hidden.mutations} drawing changes in 4 s`);
  check(hidden.resumed > 0, `animation resumes when the tab is shown again (${hidden.resumed} frames in 0.5 s)`);

  // 4. Reduced motion: the still portraits do not move.
  const still = await browser.newContext({viewport: {width: 1440, height: 900}, reducedMotion: 'reduce'});
  const stillPage = await still.newPage();
  await stillPage.goto(base + '/guides.html', {waitUntil: 'networkidle'});
  await stillPage.waitForTimeout(500);
  const moved = await stillPage.evaluate(async () => {
    let mutations = 0;
    const observer = new MutationObserver(list => { mutations += list.length; });
    observer.observe(document.querySelector('#sheet'), {attributes: true, subtree: true});
    await new Promise(resolve => setTimeout(resolve, 1500));
    observer.disconnect();
    return mutations;
  });
  check(moved === 0, `reduced motion: the sheet's guides make ${moved} drawing changes in 1.5 s`);

  await browser.close();
  console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll guide checks passed.');
  process.exit(failures.length ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
