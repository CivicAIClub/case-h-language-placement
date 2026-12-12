# Case H conversation studio

Habla demonstrates Pablo’s October 21 decision about incoming Spanish placement. The learner’s entire activity is a conversation. The faculty deliverables are a recording to review and a proposed course level where sufficient observations exist.

## Behavior and evidence

- The student website and its individual local invitation links model the placement step after registration. Faculty can associate a fictional learner and prior courses with an invitation. The planned Pomfret Google sign-in and Sundial distribution are still disconnected. Invitation timing and wording remain open.
- The welcome page links to three practice questions using fictional answers. This walkthrough asks for no device permissions and saves nothing.
- New local student interviews give four minutes for thinking and answering. The clock credits up to 150 seconds of actual prompt playback, including replays. Earlier attempts and the browser-only demo retain their original timing. Local speech processing may pause that clock for up to 24 seconds per answer and 60 seconds overall. Clip timestamps include that wait. A learner without a camera can choose microphone only. Changing device modes requires fresh consent. Local MP3 playback, repeat, optional Spanish text and two neutral no-answer choices support beginners. A device check and an explicit recording agreement come first. The student receives a local submission receipt. The separate staff studio includes the guided samples and configurable practice sessions.
- New recorded interviews ask for a personal past event separately from the story passage. Without speech recognition the seven prompts cover a familiar routine, a short listening task, a personal narrative, a second listening task, advice, contrasting viewpoints and future plans. A previously started interview keeps its original sequence.
- Hands-free is optional. Each prompt plays before its recognition sample starts. After at least half a second of detected speech, about 1.7 seconds of quiet starts a 2.5-second countdown. Speaking again, choosing Keep talking or switching modes cancels the countdown. Opening help or leaving the tab returns control to the learner. The continuous recorder runs while the interview is open.
- For a new local interview, reliable transcripts can lead to one or two additional prerecorded questions. A hobby without a location can prompt a question about companions and setting. A personal event can prompt a question about its background. The planner reserves 23 seconds per remaining reply and 10 seconds in reserve before adding a question. Teacher review shows timing estimates and reasons. These rules guide conversation only. They do not determine a course.
- The guided example branches on authored replies. During adult recording practice a learner can mark an answer for on-device Spanish transcription. The recognized words guide Sol toward a simpler or more demanding follow-up. Uncertain or unmarked answers keep the recording and follow the ordinary practice sequence.
- Three original bundled MP3s use the department’s listening goals. Learners identify a main idea and details, use context to understand a change of plan, and infer intent from two viewpoints. The faculty guide includes the Spanish scripts and a listening cue for each. Each submitted turn retains its passage, question and access history. Faculty review the recorded response to assess comprehension.
- The local server can offer an alternate set of prerecorded Spanish voices for fictional prompts. New interviews remember the available clips. Older interviews retain their original audio. Teacher review identifies a missing local passage and still shows its script. The static website keeps its bundled voices.
- Learners can replay or reveal passage text. Showing the written question alone keeps the passage hidden. Recovery preserves the listening conditions and resumes with audio stopped. Earlier sessions continue on their original question path.
- The learner finishes after the conversation. Faculty can still inspect a written exercise saved under an earlier version. In the current workflow earlier coursework and the transcript are reviewed by the teacher for Spanish 2 or higher.
- Teachers watch each clip and confirm the response can be heard. An unclear clip sends the learner to follow-up. A missing recording, text rehearsal or entirely skipped recorded conversation cannot produce a new spoken placement.
- Speaking, listening, grammar, vocabulary and content can receive optional four-point observations. Reading and writing are outside this assessment. The classroom grading weights are unsuitable for assigning incoming course levels.
- The qualitative criteria comparison uses explicit observations of present, past, future and subjunctive. It preserves uncertainty about the Spanish 4–5 boundary and honors. It cannot assign a final course. A teacher makes that decision separately.
- Faculty can inspect a second, independent provisional comparison for a completed, available recording. It cites recognized words across different questions. A portable packet presents six fictional excerpts and keeps the software comparison hidden until a reviewer saves a first decision and rationale.
- A completed adult practice interview can also be downloaded as an offline review folder with its original recording clips, report and a blank faculty response.
- Advanced Spanish Literature and Culture was unavailable in 2026–27. A later year requires its own confirmation. Prior coursework and a reason for repeating a course or choosing a lower course remain part of faculty review.

## Recovery boundary

Keep the exact question, submitted turns, unsent draft, conditions, source revision, and active elapsed time in a browser-local checkpoint. Show the last durable media point without promising a fixed maximum tail loss. A same-browser lease excludes a second tab from capture. No automatic recording restart is allowed; resume requires explicit device activation and acknowledgment.

Resume only a current, unfinished parent with an unfinished question. Completed, deleted, recreated, or newer server records block checkpoint restoration. Preserve current answers and teacher work when attaching recovered clips; never promote an old draft into a submitted answer. Honor the original time cap and start a new independently playable clip at the restored active-time offset. Do not concatenate separate recorder containers.

Keep browser chunks until service clips and final session metadata are confirmed. Service outages remain retryable. A local durability failure stops capture and retains already committed bytes; a same-tab temporary tail can be downloaded but is not counted as durable. Unsupported IndexedDB prevents recoverable capture without preventing text practice. Explicit discard is separate from deleting a session.

## Evaluation boundary

Suite 1.2.0 contains 22 independently authored synthetic fixtures with literal expected behavior kept separate from the evaluator. It checks course comparisons, evidence provenance, coursework context, faculty decision requirements and how the app records completed playback, text support or unavailable audio. The local Evaluation lab and offline `npm run evaluate` / `npm run evaluate -- --json` CLI report versions, denominators, coverage, limitations, and inspectable mismatches.

Copying benchmark cases into teacher review is an explicit action. Expectations are never inserted as actual final decisions. Report human agreement separately, using only saved current-version decisions on eligible copies with unchanged scenario inputs. Missing decisions are unreviewed; edited, stale, duplicated, or invalid copies are excluded rather than counted as failures. An authored expectation is not a Pablo-approved placement, and neither software passes nor human agreement with these fixtures demonstrates student placement accuracy. The local app does not authenticate the reviewer.

## Local service boundary

A Node loopback service stores validated sessions, older whole recordings, and progressive recording manifests/chunks under the git-ignored `local-data` directory. Browsers on this computer share the queue and service clips across reloads and restarts. The recovery journal remains in the original browser. Refresh retrieves another browser's changes; conflicting edits are rejected. Run one server process per data directory.

Older browser-only records are retained. An explicit copy action migrates sessions and available recordings to the service while leaving the originals in place. Malformed saved session data is preserved, a backup is attempted, and replacement writes are blocked pending repair or restoration.

The service has no school authentication or separate student/teacher access control. Use invented profiles and demonstration content. It is not reachable from another computer through its loopback address and is not a school records system or guaranteed backup.

## Outstanding inputs

Pablo’s three open questions cover Spanish 4 versus 5, honors at levels 2–4 and whether learners should be asked about previous Spanish classes at the start. The actual invitation and summer timing, the JotForm itself and access to the separate Spanish 5 outcomes link also remain open. The Spanish 4 syllabus supplied the department’s 2026–27 language outcomes, including higher-level listening and a separate Advanced Literature section. The proposal, revised specification, rubric scales and upper-course syllabus copies are now available privately to the case team.

The [pilot plan](IT_PRIVACY_AND_AI_PROPOSAL.md) calls for Pomfret Google sign-in, a school Shared Drive for recordings, removal after fall add/drop, and no outside AI processing of student media. Authentication, shared storage, deletion and a school-approved recording notice remain pilot work. The prototype uses fictional examples. The demo studio is accessible to anyone with access to that browser or local server.

The [walkthrough](DEMO_SCRIPT.md), [run instructions](README.md) and [verification record](VERIFICATION.md) describe the current local build.
