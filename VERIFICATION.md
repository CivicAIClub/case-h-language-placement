# December 11, 2026 | Pomfret upgrade round 2: guides, phone call and About you labels, fresh-eyes check

A thread that did none of the round 2 build looked at the new guide strips and phone screenshots as a 14-year-old on a phone, reran every check from rounds 1 and 2, then tried to break the round 2 changes and ran a security review of them.

| Check | Observed result |
|---|---|
| Fresh-eyes look | The stare is gone: no rings, each guide has its own eye shape and the upper lid rests over the iris. The mouths now visibly open and shut with the words at the 390 px call size (open "a" is 18 to 22% of the head). Río reads as a capybara, but the mandarin on his head does a lot of that work; head-on, his long snout is hard to see. Luna's mouth closes less often than Sol's and Río's, so she reads more as smiling while talking. On a 320 px phone with captions shown, the guide is small (about 70 px of head), so the lip sync is hard to follow there. |
| Break pass | One bug, with a failing check first: on a 320×568 phone with captions shown, the guide's name plate ("Río · Asking") covered the guide's mouth. The status word is now hidden on screen there (kept for screen readers). `qa/upgrade/student-check.cjs` now checks at every question on a phone that the mouth is inside the guide tile, above the answer block and not under the name plate or camera inset; `tests/round2-fresh-eyes.test.js` keeps the CSS rule. Also tried: 360×640, 375×667, 568×320 landscape and 600×900; Read while the guide is still talking; reaching Finish early at the bottom of the page; the Reported by the student list through new attempts, invited attempts, re-saves, faculty saves that leave the list out, send an empty, forged or wrong-type list, or change a value; the reason rule after a teacher edit. |
| Security pass | `/security-review` on the round 2 changes found no high-confidence issue. Checked: only the save rules write `learner.reportedCoursework` (a student's new attempt is rebuilt from an allow-list; a re-save keeps the stored learner; a faculty save can only remove fields); the lower-course reason rule runs on the server after the list is recomputed; `studentSnapshot` returns no coursework or list to the student page; the new teacher-review markup adds fixed text only and still escapes every stored value; the guide SVG is built from constants; the export is plain text. `server.mjs`, `local-store.mjs`, `device-repository.js` and `student-attempt.js` did not change in round 2. |
| Automated checks | `npm test`: 377 passed, 0 failed, 2 skipped (need a non-root user). `npm run evaluate`: 22 / 22 synthetic benchmarks passed. `node scripts/check-contrast.mjs`: all 35 pairs at least 4.5:1. `node scripts/build-public.mjs`: built 52 modules and 62 clips. |
| Browser checks | `qa/upgrade/guides-check.cjs`: all passed. `qa/upgrade/mouth-check.cjs`: all passed (every pair of the 8 mouth drawings differs by at least 25% of the open "a" mouth; open "a" 21.7% / 20.4% / 18.5% of the head for Sol / Luna / Río). `qa/upgrade/student-check.cjs`: 360 checks passed, including the answer button and both unfamiliar choices on screen at every question at 390×844 and 320×568, and the new mouth-in-view check. Fake camera and microphone only. |

Not checked: a real camera and microphone in Safari and Chrome, a real phone (only Chromium at phone sizes), screen readers, and the public build against a live deploy. Still open: 601 to 680 px wide still uses the older stacked call; on a 320 px wide phone held sideways (568×320) the docked answer block covers the guide when the call starts.

# December 11, 2026 | Pomfret upgrade: fresh-eyes review, break and security passes

A reviewer that did none of the build looked at every screenshot in `qa/upgrade/` as a 14-year-old on a phone and as a teacher comparing it with pomfret.org, then tried to break the new code and ran a security review of the branch.

| Check | Observed result |
|---|---|
| Design review | The three sites now share one look: crimson band, POMFRET header, black studio navigation, square white sheets, Playfair Display titles and Poppins text. Fixed: Luna's ear tufts touched the top of the call frame; Sol's and Río's nostrils were drawn as small arcs that read as a second pair of closed eyes; the hidden skip link showed up mid-page in full-page phone screenshots. Pictures: `qa/upgrade/review/`. |
| Guides | Sol, Luna and Río talk, listen and react; the mouth follows the clip (96% of frames open while the voice sounds and shut in silences). They pass as tidy flat illustrations for a prototype, not yet as characters from a professional language app: the three share one staring ringed-eye style and Río reads more like a bear than a capybara. That needs a redraw, which is more than an hour. |
| Break pass | Three bugs, each with a failing test first in `tests/fresh-eyes-review.test.js`: two unfamiliar answers on the last two questions were recorded as an early finish and the teacher was told harder questions were skipped; a saved attempt accepted any value as its guide; a clip reporting a huge length made the guide build a loudness estimate of up to gigabytes. All three fixed. |
| Security pass | `/security-review` on the branch found no high-confidence issue. Checked: escaping of the student's school name and every new value in teacher review, the student page and exports; the guide SVG built from constants only; the server's new file rules (fixed lists and a no-dots pattern behind the existing real-path check); that a student save still cannot change faculty fields; the voice script (argument arrays, no shell); and the public build's CSP and outside requests. Two low notes: the About you answers fill empty coursework fields, and only "Previous Spanish courses" says "reported by the student" in the field itself; an early-finish record is checked for shape, not against the turn kinds (the student already controls those). |
| Automated checks | `npm test`: 355 passed, 0 failed, 2 skipped (need a non-root user). `npm run evaluate`: 22 / 22 synthetic benchmarks passed. `node scripts/check-contrast.mjs`: all 35 pairs at least 4.5:1. `node scripts/build-public.mjs`: built 52 modules and 23 clips. |
| Browser checks | `qa/upgrade/guides-check.cjs`: all passed (60 fps with the CPU slowed 4x, nothing animates while hidden, no outside request). `qa/upgrade/student-check.cjs`: 212 checks passed with all three guides at 1440 and 390, 320 px, blocked sound, reduced motion, About you and the early finish. Fake camera and microphone only. |

Not checked: a real camera and microphone in Safari and Chrome, the guides' own voices (not recorded yet, so every guide plays Sol's clips), the public build against a live Vercel deploy, and screen readers.

# December 7, 2026 | Full-scale audit fixes and verification

A full-scale code, UX, security, deployment, and source audit reconciled Habla against the live Running Document and all non-PII resources provided by Pablo (including visual inspection of the previously unextracted *Senderos 4* and *Senderos 5* syllabus outline images; the 16 real student `JotForm Samples` stayed unopened).

| Fix / Check | Verified result |
|---|---|
| Expanded offline spoken cues | Broadened `src/spoken-evidence.js` verb/context coverage, fixed incidental `no` in *El huerto*, stripped leading echoed prompts instead of discarding answers, and required valid subjunctive triggers/present syntax. All 9 natural-Spanish and false-positive probes passed (up from 0/9); all 6 faculty cases retained their expected comparison outcomes. |
| Invitation lockout & faculty reset | Persisted same-browser invitation resumption for 0-turn unused attempts and added a **Reset unused invitation** control in Teacher review. Reset Alma Ejemplo’s stuck local invitation so the walkthrough link opens cleanly. |
| Transcription clock refund | Refunded completed local Whisper CPU wait time (capped at 60 s total) from the 4-minute countdown without shifting MediaRecorder video chapter timestamps, while preserving hard deadline cutoff if inference hangs. |
| UI, export & storage hardening | Closed all open modal dialogs (including `#student-help`) on route change, guarded null `document.activeElement`, added `PUBLISHED_RECORDING` guard to browser `device-repository.discard()`, and enabled `wav`/`x-wav`/`mpeg` export in `src/interview-export.js`. |
| Curriculum guide & faculty packet | Added verified *Senderos 4* (ACTFL Intermediate-High/Advanced-Low), Spanish 5 (ACTFL Advanced-Mid PBL), and *Senderos 5* (past/perfect subjunctive, *si* clauses) context to `src/criteria.js` and the Placement guide; added optional post-reveal reaction notes to `src/faculty-review.js` and rebuilt `exports/pablo-placement-review.html`. |
| Automated checks & leak scan | **290 / 290 Node tests** passed (0 failed, 0 skipped) and **22 / 22 synthetic benchmarks** passed. Sensitive-content scan confirmed zero real placement items or student PII in `case-h-studio`. Drafted `IT_PRIVACY_AND_AI_PROPOSAL.md`. |

# December 2, 2026 | Public Vercel review link

The student website, studio and six fictional faculty cases are public on Vercel. The deployable folder contains 38 browser modules and 23 authored audio files. Each visitor’s browser holds its own attempts, recordings and faculty judgments. The Mac version retains local speech transcription. [Student website](https://pomfret-spanish-placement-demo.vercel.app/) · [Faculty cases](https://pomfret-spanish-placement-demo.vercel.app/faculty-review).

A signed-out Chrome walkthrough with generated camera and microphone streams finished seven answers, reloaded mid-interview, resumed the second question and reopened the receipt. The studio reopened both saved clips in the same browser. A second clean browser could take a guided example without enabling devices and saw none of the first browser’s practice attempts. Across 222 static requests, the walkthrough observed zero uploads or application API calls. Browser audio output was disabled. Physical hardware and department placement calibration remain pending.

Anonymous HTTP checks returned 200 for the student screen, studio, faculty cases and offline packet. The Spanish audio served byte ranges. Private local storage, the session API and project notes returned 404. The full Node suite passed 288 tests, including public build isolation and recovery after a browser archive write failure. All 22 synthetic placement benchmarks passed. Vercel reported production deployment `dpl_CRf7cXxgYRPPuDiKoUzXVknQZj2k` ready.

# December 2, 2026 | Student interview interaction checks

The student can replay a question, show or hide its Spanish text, or open Help while the camera preview continues. Reading support stays in the faculty record after the student closes the text. The device check confirms when it measures microphone input. At the 45-second limit, the answer panel tells the student the marked answer is ready to submit.

| Check | Observed result |
|---|---|
| Keyboard and playback | The same video, stream and controls stayed mounted through playback and into the next prompt. Help kept focus on its current button when the clip ended. Escape returned focus to Help or Finish early. Advancing a question focused its heading. |
| Mouse, touch and reduced motion | Play, stop and replay occupied the same width. In Chrome the pointer press scaled to 97.5%. Keyboard activation and reduced-motion mode opened Help immediately. The student screens fit at 320 and 390 CSS pixels. The tested phone action targets were at least 44 pixels tall. |
| Device and answer feedback | Silence and a brief peak did not confirm the mic. Sustained synthetic input did. The real-time 45-second test showed a ready-to-submit answer after 45.5 seconds. The keyboard focus, submit button width and live interview recording persisted, and the answer reached a confirmed receipt. |
| End-to-end and placement evidence | A muted, seven-answer interview included offline speech recognition, *El huerto*, two collapsed transcripts and a reload. Faculty received all seven answers, two recording segments and both reading-support flags. A separate final-save failure withheld the receipt until retry succeeded. |
| Local verification | All 286 Node tests and all 22 synthetic placement benchmarks passed. The browser used generated media, blocked external requests and disabled audio output. The running service served the six updated assets byte-for-byte. A read-only check of the earlier fictional Alma invitation showed an active attempt with zero saved answers at 16:19. |

Pablo’s review, physical devices and school rollout are still pending. [Student placement](http://127.0.0.1:4371/).

# December 2, 2026 | Student placement website

The main address opens the student placement test. The faculty studio is at `/studio`. An unused local invitation for Alma Ejemplo, a fictional learner with Spanish 2 on file, was checked at the personalized welcome page. Her devices stayed off.

| Check | Observed result |
|---|---|
| Student interview | A muted Chromium browser using synthetic camera and microphone inputs completed seven answers. The installed Spanish recognizer heard the opening about drawing and soccer, and Sol selected *El huerto*. The learner read a passage, chose an unfamiliar-answer option, reloaded the tab and resumed at the saved third question. Both clips and the seven answers reached faculty review. |
| Invitation and receipt | The individual link showed the learner’s first name. A second browser opening the same active invitation could not start another interview. After completion, both browsers could open the same receipt. The original faculty record retained the fictional name and earlier Spanish course. The student client never requested the faculty queue. |
| Devices, media and interrupted saves | A declined device request and an unchecked recording agreement kept recording disabled. All thirteen new Sol MP3s decoded locally. A separate recording-only run deliberately failed the final metadata write. The page withheld the receipt, retried successfully and reopened the confirmed receipt after a reload. |
| Layout and local operation | The welcome, device and conversation screens were inspected on desktop and phone layouts. The student page fit widths of 320 and 390 CSS pixels. The main address and the original invitation alias worked. Audio output was disabled for all browser checks. The live port 4371 reached the student device check without starting any devices. |
| Automated checks | All 282 Node tests and all 22 synthetic placement benchmarks passed. School sign-in, Sundial distribution, real microphones and dialects, departmental calibration and school approval remain separate from this local verification. |

# December 2, 2026 | Offline spoken follow-ups and faculty review packet

All **278 Node tests** passed. The existing offline evaluation suite passed **22 of 22 invented cases**. The six new faculty interviews form a separate review packet. Pablo’s decisions and placement agreement are pending.

| Check | Observed result |
|---|---|
| Spoken interview | A virtual microphone fed seven original Spanish answers into the ordinary recording controls. The installed Whisper model transcribed each answer locally. The opening about drawing led to the garden dialogue. A separate spoken “No sé cómo explicarlo” led to a supported question about the learner’s routine. The seven-turn run saved its clips and transcripts and produced a provisional Spanish 3 comparison. The final faculty decision stayed blank. |
| Interruptions | A regression test advanced the clock while recognition was pending. Capture stopped at the deadline, the submitted turn survived, and a late transcript could not overwrite the finished interview. Silence, uncertain transcripts, incomplete interviews, missing clips and audio flagged as unclear are covered by separate checks. |
| Faculty packet | Six synthetic interviews run from 20 to 91 seconds, totaling 4 minutes 35 seconds. All six MP3s decoded. Cases cover a beginner, honors and upper-course boundaries, home Spanish, a prior-course mismatch and missing audio. The separate local comparison proposed two individual courses and one range, and withheld a proposal on three. |
| Independent judgments | Before saving, the reviewer saw coursework, a paused player and an optional script. After saving a course, evidence source and rationale, the comparison became visible. Reloading preserved the first judgment. A JSON export loaded in a separate offline browser context. Unreviewed cases stayed blind. The 390-pixel layout fit without page overflow. |
| Offline handoff | The single-file HTML opened without network access. All six embedded recordings loaded their metadata while paused. A completed synthetic practice interview exported as a ZIP. Its stored video opened offline while paused, and its text report contained the recognized answer. Tests also checked exact clip bytes, separate resumed clips, a missing clip and a changing session revision. |

All device testing used generated audio and video in an isolated local data folder and a browser launched with audio output disabled. The real loopback service reported that the Spanish model was available. Physical microphones, accents and dialects, school sign-in, summer distribution and placement accuracy require separate testing or school decisions. [Faculty review](http://127.0.0.1:4371/faculty-review.html) · [Portable packet](exports/pablo-placement-review.html).

# December 2, 2026 | El huerto voice comparison

The faculty [comparison page](http://127.0.0.1:4371/?view=huerto) serves two bundled MP3s. The original runs 14.49 seconds. The 13.23-second alternative uses three lines generated through the ElevenLabs Spanish voice demo, with Sara Martin as Luz and Jhenny as Mar. ElevenLabs declined the separate request for Sol’s question. The alternative ends with that question taken from the original recording.

A local, unprompted Spanish transcription of the finished alternative recovered the full exchange, including the library door, the water bottle for the plants, and both parts of Sol’s question. Integrated loudness measured −18.3 LUFS for the original and −18.8 LUFS for the alternative. Faculty can use the players to judge the voices and pace.

In a browser with audio output disabled, the guide link opened both labeled players, paused at zero, at 1280 and 390 pixels. The comparison made zero external requests. The student invitation still opened intake. All **265 Node tests** and **22 of 22 invented evaluation cases** passed.

# December 2, 2026 | Listening activities and department outcomes

The full local test suite passed all **264 tests** with zero failures, skips or cancellations. Both the Evaluation lab and the offline CLI passed **22 of 22** invented software cases in suite **1.2.0**. The offline benchmark contained zero faculty decisions. Placement accuracy remains unmeasured.

| Check | Observed result |
|---|---|
| Audio on the usual local server | Ego Browser decoded all three bundled MP3s on port 4371. *El huerto* runs 14.5 seconds, *El desayuno del sábado* 15.9 seconds and *Las voces del barrio* 25.6 seconds. Each includes its question. The adult and guided workflows played all three to completion across the two runs. |
| Guided conversation | The beginner dialogue recorded one complete play and one stopped replay. A text-only story and a simulated audio failure on the two-viewpoint task appeared separately in faculty review. The no-answer choice contributed no language observation. A partial retelling led to a follow-up about the expression *se fue la luz*. |
| Student access | Showing the written question alone kept the passage hidden. Revealing passage text in listen-first mode also made the question readable. Opening a new student invitation kept the faculty guide out of setup. |
| Interrupted recording | A generated video and audio stream was interrupted after a partial play and text reveal. Reopening the invitation and explicitly resuming restored the same activity, text and counts with playback stopped. The learner completed seven turns. Faculty saw two saved recording clips and all three original listening passages. |
| Faculty evidence | The recorded session initially had an empty listening observation and empty course. An intentionally entered test mark and listening observation survived a fresh page load, with the course still blank. Ending a listening activity early preserved the passage and its text use outside the submitted answers. |
| Narrow screens | At a 390-pixel viewport the listening activity, guide, faculty review and Evaluation lab fit without horizontal page overflow. |
| Software rules | Checks cover immutable audio and script pairs, full and partial media requests, replay, denied playback, text support, neutral answers, timeout, recovery, older sessions and human-only placement decisions. |

All browser responses, reviews and recording fixtures used an isolated local data directory. The reference exercises and the department's outcomes informed the original scripts. The Spanish 5 syllabus's separate outcomes link still requires access. Faculty language review, physical-device trials and placement validation remain open.

# December 2, 2026 | Spoken placement and faculty review

The local Node suite passed all **250 tests**, with zero failures, skips or cancellations. The offline evaluation CLI and browser lab both reported **19 of 19** software cases passing in suite **1.1.0**. The CLI had zero saved faculty benchmark decisions. Placement accuracy has yet to be measured.

| Ego Browser check | Observed result |
|---|---|
| Simulated Sundial entry | Incomplete registration disabled the invitation. Completed registration opened setup with listen-first selected. The standalone student route had no link to the faculty studio. |
| Guided student conversation | The stronger fictional path submitted seven replies, reached the original mural and song comparison, and ended with a thank-you. No written task, answer textarea or placement result appeared. |
| Recording interruption | Generated canvas video and synthesized audio produced a recorded turn. Interrupting the device showed recovery for that learner. Explicitly resuming created a second clip and restored the pending question. Both clips played from the local service in a separate faculty tab. |
| Faculty decision | Missing clip review and pending coursework both blocked a Spanish 2 decision. An unclear second clip placed the case in follow-up. After both clips were reviewed, an invented coursework note, a content observation and the chosen course survived a fresh page load. |
| Advanced Literature | The 2026–27 choice was blocked. A proposed later intake remained blocked until the reviewer confirmed the offering. Merely proposing the change preserved the earlier saved decision. |
| Narrow screens | The student invitation and faculty review each fit a 390-pixel viewport without horizontal page overflow. |

Automated checks also covered a changed or omitted recording segment, legacy single-file media identity, a concurrent draft edit during a final save, neutral turns, old written submissions, and rules for unavailable or unconfirmed courses. The browser exercise used an isolated data directory. Its invented decisions do not enter the studio queue.

Generated media exercised recording, recovery and playback. Physical devices, school identity and distribution, assessment of real learners and live AI require separate checks or school decisions. The earlier dated records below describe previous builds.

# Recording recovery and evaluation — October 30, 2026

Status: local-only implementation, with API access still deferred. No new dependencies, credentials, external AI requests, real student records or deployment.

## Automated checks

Final merged command `node --test tests/*.test.js`: **241 passed, 0 failed, 0 skipped, 0 cancelled** on Node v22.22.3, with permission for temporary loopback servers. The preview service uses the bundled Node v24.22.1. Offline CLI `node scripts/evaluate.mjs --json`: **14/14 benchmarks passed**, zero human reviews and null human agreement. Evidence: `qa/recovery-evaluation-test-summary.txt` and `qa/evaluation-cli.json`.

New checks cover IndexedDB transaction completion/abort and quota failure, conservative durable timestamps, serialized media callbacks/final chunks, leases and stale checkpoints, exact drafts, partial clips, temporary-tail downloads, chunk hashes/gaps/idempotent retries, service outages/restarts, final-parent/manifest confirmation, deletion rollback and late uploads. Evaluation regressions include deliberately wrong evaluator output, changed inputs, missing/stale/duplicate decisions and CLI failure exit status. The retained earlier domain/media/storage checks remain in the full run.

## Scope and evidence

The new recording path journals media chunks and exact conversation checkpoints in IndexedDB, then replicates chunks to the loopback service with SHA-256 acknowledgments and idempotent retries. Each recorder instance remains a separate clip. Final cleanup rechecks the persisted complete parent and sealed clip manifests before removing browser recovery data.

The Evaluation lab and offline CLI use suite `case-h-local-benchmarks` version `1.0.0`, with **14 independently authored synthetic scenarios**. Software agreement and saved human-review agreement have separate denominators. These expectations were not supplied or approved by Pablo and do not measure placement accuracy or AI performance.

## New browser checks

Ego Lite/Chromium, generated canvas video and oscillator audio only. No physical camera or microphone was used.

| Check | Observed result |
|---|---|
| Interrupted recording | Reloaded after ten committed chunks. Recovery retained the exact Spanish question, zero submitted turns, the separate unsent draft, active elapsed time and durable media point. |
| Explicit resume | Devices remained off until explicitly enabled and acknowledged. Resume restored the draft and began at the saved active-time offset; time spent away did not consume the budget. |
| Separate clips | First clip remained partial; resumed clip closed normally. Both decoded at 640px wide and were independently selectable/playable. Submitting the restored draft created exactly one turn. |
| Confirmed cleanup | Final service metadata referenced both sealed clips. The browser journal was removed only after confirmation. |
| Local-service outage and failed metadata | Scoped fetch failures left three media chunks in the browser, one submitted answer and a separate unsent draft. After reload, the completed checkpoint correctly blocked capture resume. Finish uploaded/sealed the chunks, saved exactly one submitted answer plus the separate draft, played the clip and only then cleared the journal. |
| Evaluation baseline | 14/14 software checks, zero human decisions and a null human agreement rate. No benchmark was copied automatically. |
| Saved human decision | Explicitly copied invented cases, saved one valid final decision, and observed one reviewed case. Changing that case's coursework excluded it from the human denominator. |
| Exports/layout | Downloaded evaluation JSON and text reports. Recovery and evaluation desktop/390px layouts inspected; document width remained 390px on the phone viewport. Tables scroll within their containers. |
| Cleanup | Removed exactly 17 disposable records: fourteen benchmark copies and three generated-media test sessions. The original three local examples and older browser examples remain; no recovery journals remain. |

Screenshots: `qa/recovery-two-clips-desktop.png`, `qa/recovery-mobile.png`, `qa/evaluation-desktop.png`, `qa/evaluation-mobile.png`. Browser exports are saved under `qa/`; the edited-case report intentionally records a synthetic exclusion.

## Review and limits

Independent reviews covered the persistence service, capture/journal boundary, evaluation denominators and complete app integration. Integration review reproduced and prompted regressions for finished checkpoints restarting capture, submitted checkpoint answers lost during recovery finalization, a canceled checkpoint timer blocking future draft saves, and preview devices remaining open after leaving resume setup.

The last durable media point is explicit; a recorder callback can be delayed and an interruption can lose later media. This does not guarantee a one-second loss window, recover a cleared browser profile, repair a damaged disk, or synchronize recovery across devices. Browser leases may take up to fifteen seconds to expire after an abrupt exit. Retry and download preserve partial media when resume is blocked by changed/completed/deleted server work. Local storage limits remain bounded.

Physical devices, Safari, installed Spanish voice playback and mobile hardware remain untested. Synthetic media and controlled failures do not establish those capabilities. No school authentication, actual teacher identity, calibrated rubric or real-student validation is claimed. The earlier records below preserve their dates and build boundaries.

---

# Verification — October 30, 2026

Status: expanded local prototype; live AI/API access remains deferred. Node v24.22.1. No package installation, credentials, real student records or deployment were used.

## Automated checks

Final complete run: `node --test tests/*.test.js` — **149 passed, 0 failed, 0 skipped, 0 cancelled**. The HTTP checks ran with permission to bind loopback sockets. This is the merged result after all review fixes.

Checks cover explicit criteria/provenance, legacy course aliases, no placement from years alone, context/repeat rationale requirements, all six teacher observations, historical written-task snapshots and exports, source-preserving browser migration/retry, media lifecycle, schema validation, revision conflicts, filesystem persistence/restart, recording limits, same-origin/host restrictions, traversal rejection, corruption preservation and recoverable deletion.

Application regression checks execute the actual save/navigation/deadline functions. They reproduced a dropped failed draft and delayed recording stop before the fixes, then passed. A refresh guard also protects edits made while a queue refresh is loading. Written material and simple-future sample checks use invented content; they do not establish assessment validity.

## Browser checks

Ego Lite/Chromium against `http://127.0.0.1:4371`:

| Check | Result |
|---|---|
| Complete local workflow | Invented coursework → six written conversation replies → separate reading/writing submission → teacher review → final decision and downloaded report. |
| Context requirements | Spanish 2 final save was blocked while prior-course context was pending and repeat rationale was missing. After review and a rationale, the decision saved. |
| Explicit criteria | Teacher-entered present/past/future/subjunctive observations produced a Spanish 3 comparison. The teacher separately selected Spanish 2 with a repeat-course explanation. |
| Six skills and export | All six skill inputs appeared; exported report retained coursework, context, written responses, criterion sources, observations and final rationale. Saved written task snapshots are covered by regression tests. |
| Shared local queue | A separate browser page loaded the same saved decision, notes and written evidence from the service. |
| Conflict/draft retention | A second page changed the session. The first page received a revision conflict; navigation retained its unsaved note and warning. The draft was exported before an explicit discard/refresh restored the stored copy. |
| Recording | Generated canvas video and oscillator audio recorded and saved to the local service. No person, camera or microphone was recorded. Playback and manual transcript notes survived a reload. |
| Legacy migration | Four invented browser sessions and one generated recording were explicitly copied. Spanish 5 Honors became Advanced Spanish Language and Culture in the copy; the original alias and note remained in browser storage. Repeating the copy created zero duplicates. Retry/conflict and path-alias behavior have separate regressions. |
| Device/audio fallback | Injected device denial allowed text-only practice. Injected unavailable Spanish voice revealed the written question and recorded listen-first/text-support conditions. Session-level condition aggregation was subsequently corrected and regression-tested. |
| Layout | Teacher review and the placement guide were inspected at 390px with document scrollWidth 390px. The guide contains ten course rows in a horizontally scrollable table. Desktop layout was visually inspected. |
| Cleanup | Temporary QA sessions/copies/videos were removed through the repositories, retaining the three fresh examples. Original browser examples remain. |

Screenshots: `qa/oct30-teacher-review-desktop.png`, `qa/oct30-teacher-review-mobile.png`. The presenter walkthrough is in `DEMO_SCRIPT.md`.

## Independent review and fixes

A fresh whole-feature reviewer identified failed-save draft loss during navigation, non-resumable video migration, criterion provenance being incorrectly tied to sample conversation evidence, and recording deadlines being delayed by pending saves. Each was reproduced by a regression and fixed. A separate service review found case-insensitive filename collisions and a video deletion rollback gap; both were fixed with filesystem regressions. No unresolved important finding remains from those reviews.

## Limits

- No genuine answer-aware AI, speech transcription, automatic written grading, school authentication, external-computer submission, cloud storage or school pilot.
- Pablo's qualitative guidance is a comparison aid. Honors distinctions, Spanish 4 versus 5, actual rubric anchors/weights and upper-course curriculum readiness still need departmental review. Referenced syllabi shared with Cayden have not been read here.
- The service is bound to loopback and has no school identity system. Other browsers using this address on this computer can see its demonstration records. Use one server process per data directory.
- Real camera/microphone hardware, actual local Spanish voice playback, Safari and physical mobile devices were not tested. Generated media and mocked failures do not establish that coverage.
- The conversation has a three- or four-minute cap, not a guaranteed duration. Written work is separate. Text/audio event flags do not prove listening comprehension or prevent cheating.
- Browser originals are not automatically moved. Local service records persist in git-ignored `local-data`; deleting this folder outside the app would lose them. Export/download anything needed and use the app's deletion controls.

The October 26 record below preserves its original date and earlier browser-only implementation boundaries. It is historical evidence, superseded for current behavior by this section.

---

# Verification — October 26, 2026

Status: independent local prototype, tested on this computer. No API credentials, package installation, external publication, or real student records were used.

## Automated checks

`node --test tests/*.test.js` passed **60 / 60 tests**, with zero failures, skips, or cancellations after the review fixes.

- 23 domain tests: branching, neutral no-answer choices, source attribution, edited/forged samples, unassessed practice, conservative illustrative suggestions, teacher decisions and report export.
- 18 media tests: explicit device opening, permission/encoder/disconnection errors, empty recordings, timeouts and cleanup, local-only Spanish voice selection and cancellation.
- 18 storage tests: complete-envelope validation, path isolation, corruption preservation, quota failures, IndexedDB transaction completion, failed deletion/retry, and temporary retention of oversized recordings.
- 1 HTTP test covering local status, private/traversal path rejection, malformed paths and unsupported methods.

The media and IndexedDB unit tests use controlled doubles. They are not physical-device or cross-browser certification.

## Browser checks

Performed in Ego Lite/Chromium against `http://127.0.0.1:4371`:

| Check | Observed result |
|---|---|
| Complete guided conversation | Six authored answers reached teacher review with an explicitly simulated suggestion and no final decision. |
| Alternative answer | The short opening reply led to a narrower who/where question; the connected reply led to past narration. |
| No learned material | Five neutral replies yielded no course suggestion; all fifteen associated evidence-mark buttons were disabled. |
| Teacher review | A mark produced mixed evidence rather than relabeling the remaining examples. Course, speaking observation and notes survived reload. |
| Report download | Downloaded report included the teacher's Spanish 3 decision, speaking 3/4 observation, notes, evidence source and unresolved skills. |
| Storage failure | Injected quota failure displayed “Review is temporary. Export it before leaving.” Restoring storage allowed a successful save. |
| Permission denial | Injected device denial showed a useful error, retained the entered name, and allowed text-only completion. |
| Recording | Generated canvas video and oscillator audio recorded, saved to IndexedDB, loaded after reload and played from a question timestamp. No person, microphone or camera was recorded. |
| Review during playback | Marking evidence preserved the playing state and playhead (approximately 176.48 → 176.51 seconds). |
| Recording deletion | Deleting the generated recording through the UI removed both the session and IndexedDB video. Synthetic QA sessions were then cleared from this app only, leaving three clean examples. |
| Responsive layout | Studio and teacher review inspected at desktop and 390-pixel phone width. Final review measurement: client width 390, scroll width 390, no unclipped overflow. |
| Resource requests | Observed application resources came from the local origin; no external application resources were requested. |

An initial synthetic recording was empty because the test's AudioContext was suspended. The app reported the failure rather than claiming it saved video. After starting the generated audio from a click, recording and reload checks passed.

## Review fixes

Independent static review identified four issues: marking evidence reset video playback, failed video deletion could remove its retry target, oversized recordings lacked a download path, and save failure could still produce a success toast. All four were fixed and rechecked. The three new storage regressions were observed failing before their fixes and passing afterward. The final phone check also caught and fixed a long-course selector overflow.

## Limits

- Real camera/microphone permissions, hardware, installed Spanish voice playback, Safari and mobile hardware have not been tested.
- No live AI, speech transcription, school identity, shared storage, rubric validation or student placement trial is implemented or verified.
- Suggestions are authored/teacher-mark illustrations with unvalidated thresholds. They cannot establish reading, writing, honors or advanced-course readiness.
- Browser storage can be temporary or lost. Finish a recording before leaving and heed persistence warnings.
- Source notes summarize Pablo's proposal, expanded specification, tests and syllabi; their complete originals were unavailable. The build demonstrates the documented workflow, not a verified final assessment specification.

The requested vault status update could not be completed: the Case H note and `_Claude/log.md` were iCloud placeholders whose bounded reads stalled. They were not overwritten or force-synchronized. The current implementation status and evidence are recorded in this folder.
