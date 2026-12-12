// Round 2 fresh-eyes check: what the break pass found. Fake data only.
// The browser check (qa/upgrade/student-check.cjs, mouthInView) measures the same thing on a
// real page; this test keeps the CSS rule from quietly disappearing.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');

test('on the smallest phone with captions shown, the guide name plate is short enough to clear the mouth', async () => {
  const css = (await read('student.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  const start = css.indexOf('@media (max-width:360px){');
  assert.ok(start > css.indexOf('@media (max-width:600px){'), 'the 360 px rules come after the phone rules');
  const small = css.slice(start);
  const shown = '.call-main:has(.call-captions:not([hidden])) .call-guide-tile>.call-plate';
  // The status word ("Asking", "Listening") is hidden on screen but kept for screen readers.
  const hidden = small.indexOf(shown + ' .call-status>span:not(.sound-bars){');
  assert.ok(hidden > 0, 'the status word is hidden while captions are shown');
  assert.match(small.slice(hidden), /^[^}]*position:absolute;width:1px;height:1px;overflow:hidden;clip:rect\(0,0,0,0\)/, 'hidden the screen-reader-friendly way, not display:none');
  assert.ok(!small.slice(hidden).split('}')[0].includes('display:none'));
});

test('the status word that gets hidden is its own element, apart from the sound bars', async () => {
  const {studentConversation} = await import('../src/student-view.js');
  const html = studentConversation(false, 'rio');
  assert.match(html, /<figcaption class="call-plate"><span class="call-name">Río<\/span><span class="call-status" id="guide-status"><span class="sound-bars" aria-hidden="true">(?:<i><\/i>){3}<\/span><span>[^<]+<\/span><\/span><\/figcaption>/);
});
