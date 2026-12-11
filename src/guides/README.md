# The conversation guides

Sol (a griffin), Luna (an Iberian lynx) and Río (a capybara) are drawn in plain SVG and
animated with plain JavaScript. No library. Open `/guides.html` with `npm start` to see
every guide in every state and to watch the lip sync.

## Using a guide

```js
import {createGuide, guideClip} from './src/guides/guide.js';

const guide = createGuide(document.querySelector('.stage'), 'luna');
const clip = guideClip('luna', 'opening');      // {url, text, ownVoice}
audio.src = clip.url;
guide.speak(audio, clip.text, {then: 'listening'});   // follows the audio element
audio.play();
guide.setState('thinking');                      // or any state below
guide.stop();
guide.destroy();
```

Link `guides.css` on any page that shows a guide. The element you pass in should have a
size (for example `aspect-ratio: 16/10`); the guide fills it, anchored to the bottom.

- **States:** `greeting`, `idle`, `speaking`, `listening`, `thinking`, `encouraging`,
  `goodbye`, plus `listening-along` for the two-voice passages (no lip sync).
  Greeting and encouraging play once and settle; thinking falls back to idle after 5 s.
- **speak()** never starts or stops the audio. The page does that. The guide is in
  `speaking` while the audio plays, closes its mouth the moment it is paused, restarted or
  ends, and then moves to the `then` state (default `idle`). It returns a promise that
  says `{completed: true}` when the clip ends.
- **Reduced motion:** with the device setting, each guide is a still portrait whose mouth
  only opens and closes. Pass `{reducedMotion: true}` as a third argument to force it.

## How the lip sync works

1. `visemes.js` reads the Spanish text letter by letter and turns it into mouth shapes:
   closed (m, b, p, v), a, e, i, o, u, consonant and f. Spanish spelling follows its
   sounds, so silent letters (h, the u in que) and pairs (ch, ll, rr) are handled by rule.
2. `timing.js` spreads those shapes over the recording's loudness (one value every 10 ms),
   so each comma or full stop lands in a silence of the real clip.
3. `mouth.js` eases the mouth toward each shape and opens it as far as the audio is loud.
   Silence closes it within 120 ms.

The loudness of each clip is measured by `scripts/make-sol-prompts.mjs` and stored in
`voice-manifest.js`. A clip that isn't listed there is measured in the browser the first
time it plays, so a new clip works without any hand timing.

## Files

| File | What it does |
|---|---|
| `guide.js` | `createGuide()`: drawing, audio events and the animation loop |
| `states.js` | The state machine, poses, blinks, glances, nods and breathing |
| `visemes.js`, `timing.js`, `mouth.js` | The lip sync, described above |
| `sol.js`, `luna.js`, `rio.js`, `art-parts.js` | The artwork. Moving parts carry `data-rig` names |
| `voices.js`, `voice-manifest.js` | Each guide's voice and which clips exist |
| `ticker.js` | One shared animation loop; it stops while the tab is hidden |
| `files.js` | The files the local server may send for the guides |
| `showcase.js` | The `/guides.html` sheet |

## Voices

Each guide has its own macOS voice (see `voices.js`). On a Mac, run
`node scripts/make-sol-prompts.mjs`: it lists the Spanish voices installed, stops and
names any voice that needs downloading, then records every line to
`assets/voices/<guide>/`. Until a guide's own clip exists, it plays the original Sol clip.
