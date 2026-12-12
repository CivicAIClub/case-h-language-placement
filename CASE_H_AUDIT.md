# Case H | Spanish placement audit

December 12, 2026. Reviewed against club main `00bebae` and the separately hosted demo.

**Use the new build for a faculty walkthrough with fictional answers. Keep incoming students off both demos.** A teacher can review a saved conversation on the demonstration device. A student at home still cannot deliver a recording to a teacher at school. The next product milestone is a private handoff between those two devices.

## What Pablo needs to see

1. Open the [student site](http://127.0.0.1:4371/) after starting the service. For a quiet preview, choose [Try an example without recording](http://127.0.0.1:4371/practice.html). Read the first prompt, choose a fictional response and try the other branch on a second run. The conversation changes and ends with a listening passage. This walkthrough does not create an attempt.
2. For recording practice, use a consenting adult and fictional answers. Start with a camera and microphone or choose microphone only. Students speak in Spanish, replay or read questions and can say they do not understand or have not covered a topic. They receive a reference and a saved answer count. No course is shown to them.
3. Open [Teacher review in the studio](http://127.0.0.1:4371/studio) on that computer. Find the reference, check the clips, inspect which listening supports were used and review prior classes. Mark an unclear clip and verify that placement requires follow-up. Return to the evidence before choosing a course.
4. Open [the six fictional interviews](http://127.0.0.1:4371/faculty-review.html). Ask Pablo to make an independent judgment on each before revealing the comparison. Record a reason, whether he listened or read, what was missing, and any changes after the reveal. Use **Review summary** to compare cases, print the result or open a second review file. An offline copy is in [the faculty packet](exports/pablo-placement-review.html).

## Evidence and scope

The live Case H summary, discovery preparation, materials register with correspondence, and October 21 transcript were checked against the earlier project conversations, the December 7 audit, the December 8 pilot brief, and the implementation. The club merged the original demo in change #4. Changes #5 and #6 updated the rules and pilot plan. The hosted student script matched the starting checkout by SHA-256. This audit has not published the revised site.

The October meeting establishes an oral interview, listening evidence, a recording and a proposed level with a teacher responsible for every decision. The October 29 guidance adds course history and the risk of asking a learner to repeat completed work. November correspondence places the invitation after Sundial registration. The December 8 [pilot plan](IT_PRIVACY_AND_AI_PROPOSAL.md) selects Pomfret Google sign-in and school storage, excludes eye tracking and outside processing of student media, and allows audio only when a camera is unavailable. These choices supersede the earlier wish list. They describe the intended pilot.

The curriculum review used the current materials inventory, recorded correspondence and prior syllabus and listening review. The linked private documents were not all re-opened. No completed student sample was opened or copied during this audit. The app contains invented material. The original form, final invitation schedule and separate Spanish 5 outcomes remain unverified here.

## What changed and why

| Before | After | Why |
|---|---|---|
| An example link took visitors to faculty tools. Device setup assumed a camera. | A separate three-question rehearsal has two paths. A microphone-only option works on start and resume. Switching modes clears consent. | A student can learn the controls privately and can continue with a missing camera. |
| The default recorded path used a story response for past language and asked everyone an advanced hypothetical. | New interviews include a personal past event, all three listening tasks and a final future prompt in seven turns. The hypothetical remains available as an adaptive follow-up. Earlier interviews retain their path. | A student can supply independent past language without repeating the passage. The sequence is a proposal for faculty review. |
| The clock refunded recognition time only after it returned. Clip offsets stopped at four minutes. | The clock counts pending processing consistently across reloads. Up to 24 seconds per request and 60 seconds overall are excluded from four minutes of conversation. Media offsets include those waits. | A timely answer survives the deadline and later chapters stay aligned. |
| A failed first save could leave a later receipt pending. A slow final checkpoint could keep recording active. | Failed empty starts are removed from pending edits. The receipt checks the current attempt. Finishing releases the tracks before waiting for storage. Save warnings are visible. | A student can tell whether the attempt is saved and when recording stops. |
| WebKit rejected recording objects in the tested browser storage context. | The journal and browser archive store raw bytes and the media type. They can still read earlier Blob records. Size, clip identity and archive checks protect recovery cleanup. | Losing the browser copy before the archive is usable can lose the interview. |
| A first recording with no submitted answer could look like an unused invitation. | Reset checks the active draft and archive, including in the storage transaction. Student writes cannot supply a teacher’s manual transcript. | A restart must preserve existing clips and the source of faculty observations. |
| Repeated or supported answers could contribute misleading phrase evidence. | Duplicate transcripts, passage echoes and unsupported listening evidence are excluded. Incomplete, unclear, conflicting or partial media withholds the automatic spoken comparison. Contradictory experience and evidence require review. | Teachers can distinguish language evidence, listening support and missing information. |
| An empty search could leave a different interview editable. Long reviews repeatedly reloaded the player. | The queue supports references, prior courses, unused invitations, coursework and decision checks. An empty result removes the editor. Observation edits preserve playback and keyboard focus. | The teacher can work through a summer cohort without editing the preceding record. |
| An older file could overwrite newer feedback and unfinished reviews could be lost. | Faculty can preview a returned file, compare completed judgments, restore compatible drafts and print a summary. The proposed family notice explains recording, access, the camera fallback and deletion. | Faculty can review independently and keep the reason behind disagreements. |

## How to interpret a placement

- The public build uses authored prompts. It cannot hear or interpret a response. On a properly configured Mac the local service can transcribe separately marked answers with Whisper. Fixed Spanish phrase rules choose some follow-ups. They miss valid language and can misread noise, accents or repeated words.
- Spanish 1 needs confirmation of no experience. Silence and a broken microphone provide no level evidence. For Spanish 2 and higher the teacher considers the transcript and prior courses. The form asks for an explanation when context is unavailable or the proposed course repeats or moves below a prior course.
- Compare evidence of present, past, future and subjunctive across answers. Distinguish an independently heard passage from one read on screen. Do not infer pronunciation or global fluency from a transcript. A teacher reviews every clip, even if a suggestion appears.
- The upper range remains a faculty review. Years of study cannot choose Spanish 4 versus 5 or honors. Confirm the actual intake year's course offerings before considering Advanced Spanish Literature and Culture.

## Verification and limits

| Check | Evidence on December 12 |
|---|---|
| Software behavior | 330 automated tests and all 22 synthetic benchmarks passed in each checkout. The benchmark set is separate from the six faculty interviews. The default evaluation contains zero human decisions. No accuracy rate can be estimated from it. |
| Student recording and interruption | Muted Chrome with generated camera and microphone streams completed seven answers. After reload it resumed at question three, produced two playable clips, stopped the tracks and restored the receipt. A microphone-only run also resumed. The faculty view blocked unreviewed and unclear audio and kept teacher notes out of the student response. |
| Browser-only bundle | Chrome, Firefox and WebKit completed both rehearsal paths, switched from video to audio with fresh consent, completed all seven answers, opened the receipt's matching recording and cleared the selected record on an empty search. Checked representative widths from 320 to 1280 pixels. External requests were blocked. Firefox and WebKit used the text path for listening. WebKit checks cover the browser engine. Physical iPhone testing remains open. |
| Local speech and audio | The local recognizer processed three authored clips without speaker output. One transcription changed wording. This is an integration check only. No physical microphone, human Spanish fluency or accent fairness was evaluated. |
| Faculty review | Exercised backup import, conflict handling, hidden judgments, print output, and the invitation feedback field in the website and offline packet. A review file cannot establish who made a judgment. |
| Release | Both local builds produced a static bundle with 41 browser modules and 23 audio files. The hosted copy was checked read-only. No school accounts, third-party model calls or live student data were used for the interviews. |

## What blocks an actual summer pilot

1. **Identity and role separation.** IT needs to allow Pomfret sign-in for the app. Implement server-checked student ownership, a teacher allowlist provided by the department, sign-out and access revocation. Test with two fictional students, a named teacher and an unrelated signed-in account. No student should see another attempt, faculty notes, course suggestions or staff actions. Today the studio is open to anyone with access to the same local service or browser profile.
2. **Private submission.** IT needs to provide the department Shared Drive. Write recordings only to school-controlled storage, confirm complete clips before issuing a school receipt and test interrupted transfers and duplicate retries from a second device. A teacher on a different computer must be able to open every clip. The public build stores recordings in that browser alone. The local server shares a queue only on that computer.
3. **Notice, support and retention.** Pablo and registration staff should approve the draft and dates, an alternative for students who cannot record and a contact for help. Record the notice version and agreement. Demonstrate that the school can remove recordings after fall add/drop, retire temporary copies and keep approved decisions and notes. Neither demo automates this lifecycle.
4. **Faculty calibration.** Resolve what separates Spanish 4 and 5, what counts for honors at levels 2 through 4 and whether to ask students for coursework at intake. Have a second teacher independently review the same examples. Count disagreements and abstentions separately. Revise the prompts and rubric before relying on any recommendation. Six examples can expose problems but cannot validate placement accuracy.
5. **Operational trial.** Use consenting adults with fictional responses on actual school devices and home networks. Check headphones, a missing camera, denied microphone, assistive technology, noisy rooms, interrupted uploads and a queue of 30 to 40 attempts. Confirm that no real question bank, personal record or credential ships in the public bundle.
