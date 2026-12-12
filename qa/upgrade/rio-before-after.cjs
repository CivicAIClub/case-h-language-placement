// Río before and after the round 2 redraw, side by side. Needs two copies of the app running:
// the old one (for example a git worktree at the commit before the redraw, started with
// PORT=4381 npm start) and the new one.
//   node qa/upgrade/rio-before-after.cjs <before base URL> [<after base URL>]
// Saves qa/upgrade/review/rio-before-after.png: Río at rest and saying "a", before and after.
const {chromium} = require('playwright');
const path = require('node:path');
const [before, after = 'http://127.0.0.1:4371'] = process.argv.slice(2);
if (!before) { console.error('Give the base URL of the old version first.'); process.exit(1); }
const SIZE = 360;

async function pictures(browser, base) {
  const page = await (await browser.newContext({viewport: {width: 1000, height: 900}, deviceScaleFactor: 2})).newPage();
  await page.goto(base + '/guides.html', {waitUntil: 'networkidle'});
  await page.evaluate(async size => {
    const {createGuide, drawMouthShape} = await import('/src/guides/guide.js');
    document.body.innerHTML = `<div id="pair" style="display:inline-grid;grid-template-columns:repeat(2,${size}px);gap:8px;background:#fff"><div></div><div></div></div>`;
    const [still, talking] = document.querySelectorAll('#pair > div');
    for (const el of [still, talking]) el.style.cssText = `width:${size}px;height:${size}px`;
    createGuide(still, 'rio', {reducedMotion: true});
    drawMouthShape(talking, 'rio', 'a');
  }, SIZE);
  await page.waitForTimeout(300);
  const shot = await (await page.$('#pair')).screenshot();
  await page.context().close();
  return shot.toString('base64');
}

(async () => {
  const browser = await chromium.launch();
  const [old, now] = [await pictures(browser, before), await pictures(browser, after)];
  const page = await (await browser.newContext({viewport: {width: 1600, height: 1000}, deviceScaleFactor: 2})).newPage();
  await page.setContent(`<!doctype html><style>
    body{margin:0;font:14px/1.35 -apple-system,system-ui,sans-serif;color:#1a1a1a;background:#fff}
    #sheet{display:inline-grid;grid-template-columns:repeat(2,auto);gap:12px 28px;padding:20px}
    h2{margin:0;font-size:16px;font-weight:600} p{margin:2px 0 0;color:#555}
    img{display:block;width:${SIZE * 2 + 8}px;border:1px solid #ccc}
  </style><div id="sheet">
    <div><h2>Before (round 1)</h2><p>Read as a bear or a beaver: round ears on top, ringed eyes, a light round muzzle.</p></div>
    <div><h2>After (round 2)</h2><p>A tall box head, a long blunt snout with a broad flat nose, small ears set far back, small calm eyes set high and wide.</p></div>
    <img src="data:image/png;base64,${old}" alt=""><img src="data:image/png;base64,${now}" alt="">
    <p>At rest · saying “a”</p><p>At rest · saying “a”</p>
  </div>`);
  await (await page.$('#sheet')).screenshot({path: path.join(__dirname, 'review', 'rio-before-after.png')});
  await browser.close();
  console.log('Saved qa/upgrade/review/rio-before-after.png');
})().catch(error => { console.error(error); process.exit(1); });
