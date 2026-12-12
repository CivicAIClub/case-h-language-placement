# Case H: Language Placement

## What this is

Pablo Montoro Alonso in the World Languages Department at Pomfret School is the client for this case. The project will support spoken Spanish placement for incoming students.

| | |
|---|---|
| **Client** | Pablo Montoro Alonso, World Languages Department, Pomfret School |
| **Case Lead** | Keke Li |
| **Developers** | Angie Huang, Martin Ma, Ryker Reissner, Keke Li, Luke Ryan (vice president) |
| **Club lead** | Cayden Auyang |
| **Status** | Prototype built for faculty and IT review (December 7, 2026). Before a student pilot: department calibration (Spanish 4 vs. 5, honors), and two setup steps from the IT office (Pomfret sign-in for the app and a Shared Drive for recordings). |

## The problem

Incoming students take an at-home placement test. Some use translators or AI. Mr. Montoro Alonso wants placement to happen as a spoken conversation.

## Goal

Support spoken Spanish placement while keeping the final placement decision with a Spanish teacher.

## First-meeting decisions

- Placement will use conversation only, with no written test.
- The planned tool will record each conversation and suggest a level.
- A Spanish teacher will review every recording and make the placement decision.
- Results will be kept in one place that other Spanish teachers can open.
- About 30 to 40 incoming students will use the process each year, over the summer.
- Placement covers Spanish 1 through Advanced Spanish Literature and Culture, including honors courses.

## Stack

_Pilot decisions are made._ Students sign in with Pomfret Google accounts, recordings go only to a Pomfret-owned Shared Drive and are deleted after fall add/drop, and no student audio or video goes to an outside AI company. The full list, and the two things the IT office has to set up, are in [`IT_PRIVACY_AND_AI_PROPOSAL.md`](IT_PRIVACY_AND_AI_PROPOSAL.md). Record any change to these decisions there and in `.cursor/rules/case-h-language-placement.mdc`.

The **Habla prototype** in this repository uses plain HTML, CSS, browser ES modules, and a zero-dependency Node.js (`>= 22`) loopback server with optional on-device `whisper-cli` transcription. It uses **invented prompts and fictional learners only** and makes zero external AI API requests.

## Student data and AI

This repository is public, and the students taking this test are under 18.

- Any AI must run through an account the school owns and approves, never a club member's personal key.
- The Gemini API's own terms rule out apps used by people under 18, so it isn't an option.
- Never record or store real students' voices, real student submissions, or real Pomfret placement test items in this repo. Build and test with invented content only.
- Placement decisions stay with the World Languages Department.

## Setup from a fresh clone

### Prerequisites

- **Node.js 22 or newer** (`node --version`). There are no third-party npm packages to install.
- *(Optional, local speech transcription only)* `whisper-cli` (from `whisper.cpp`) and a local Whisper model file (such as `ggml-base.bin`) stored in gitignored `local-data/models/`. Without them, the student interview still records audio/video and runs the authored sequence.

### Environment variables

No API keys are needed. Optional local settings are listed in [`.env.example`](.env.example):

- `PORT` — loopback server port (default `4371`)
- `HABLA_WHISPER_MODEL` — path to an optional local Whisper model (default `local-data/models/ggml-base.bin`)
- `HABLA_WHISPER_BIN` — path or command name for `whisper-cli` (default `whisper-cli`)

### Run locally

```sh
npm start
```

Open:

- [Student placement interview](http://127.0.0.1:4371/) with a camera and microphone or a microphone alone
- [Practice with Sol](http://127.0.0.1:4371/practice.html) with three fictional replies, two follow-up paths, no recording and no saved attempt
- `http://127.0.0.1:4371/studio` — Faculty review studio, invitations, placement guide, and evaluation lab
- `http://127.0.0.1:4371/faculty-review.html` — Six fictional faculty calibration cases (also available offline in `exports/pablo-placement-review.html`)

Local recordings and demonstration sessions are written to gitignored `local-data/` and stay on your computer. Only consenting adults should record fictional answers. Anyone with access to the local service can open the studio. The static build saves practice recordings only in that browser. Neither version submits a recording to school.

Use the placement reference on the receipt to find the matching interview in Teacher review. The [December 12 audit](CASE_H_AUDIT.md) covers the device and recovery checks, evaluation limits and remaining pilot decisions.

### Hands-free interview on this computer

Use a consenting adult and fictional answers. Open the student page and choose **Check my devices**. Connect the microphone, select **Use hands-free mode**, agree to recording and start. Leave the box clear to use buttons throughout. Headphones help keep Sol’s voice out of the microphone.

- Wait for **Your turn**. After sustained sound followed by about 1.7 seconds of quiet, a 2.5-second countdown appears. Speak again or select **Keep talking** to cancel. Silence alone never sends a reply. Background voices can sound like an answer, so switch to manual controls in a noisy room.
- Sol can ask up to two additional recorded questions across the seven core prompts. Local Whisper and Spanish phrase checks guide the choice. An uncertain transcript or a missing model keeps the core sequence. The recording remains available to the teacher.
- Students have four minutes to think and answer. Playback can pause that clock for up to 150 seconds across the interview, including replays. Local transcription can pause it for up to 24 seconds per reply and 60 seconds overall. Recording stops by 7 minutes 30 seconds. The 45-second limit on a single recognition sample does not end the continuous recording.
- After an interruption, resume on the same device and choose hands-free again if desired. The timer and saved replies carry over. The browser-only demo and earlier interviews retain their original flow.

The pause lengths and follow-up rules are local trial settings. Check both with faculty and adult volunteers before a pilot.

### Optional local Spanish voices

The local server looks in `local-data/voices/elevenlabs-v1/` for a greeting and twelve questions named `sol-<prompt-id>.mp3` (use `greeting` for the welcome), plus `listening-garden-v1.mp3`, `listening-bread-v1.mp3` and `listening-voices-v1.mp3`. Each passage includes its final question. Use only the original fictional scripts and keep the files private. No student answers go to a voice service. The site works with its bundled recordings when the optional files are absent.

A new interview saves which version it uses. Keep these files unchanged for review. Give a revised set a new version. The student site, practice and faculty listening guide use local files. The static build and offline faculty packet exclude this set. No account or key is needed to play them.

### Test and evaluate

```sh
npm test
npm run evaluate
```

`npm test` runs the full Node test suite (including temporary loopback server tests). `npm run evaluate` runs the 22 invented synthetic placement benchmarks (`suite 1.2.0`).

### Build browser-only demo or offline faculty packet

```sh
# Build a static browser-only bundle (zero server uploads, connect-src 'none') into an empty folder
node scripts/build-public.mjs /tmp/case-h-public-demo

# Rebuild the self-contained offline faculty review HTML packet
node scripts/build-faculty-packet.mjs
```

## Repository layout

```
case-h-language-placement/
├── README.md                      ← setup, scope, and privacy boundaries
├── CASE_H_AUDIT.md                ← review findings, fixes and pilot checks
├── PRODUCT.md                     ← prototype behavior, recovery, and evaluation boundaries
├── DESIGN.md                      ← visual design system
├── DEMO_SCRIPT.md                 ← walkthrough script for faculty demos
├── VERIFICATION.md                ← dated test and verification log
├── IT_PRIVACY_AND_AI_PROPOSAL.md  ← pilot decisions and the two requests for the IT office
├── .env.example                   ← optional local server / offline Whisper variables
├── package.json                   ← npm scripts (Node >= 22, zero dependencies)
├── index.html, styles.css, student.css, practice.html, practice.css
├── faculty-review.html, faculty-review.css
├── server.mjs, local-store.mjs, recording-store.mjs, offline-speech.mjs
├── src/                           ← browser ES modules (interview, audio, recovery, review, criteria)
├── assets/                        ← original invented Spanish prompt and sample MP3s
├── exports/                       ← generated offline faculty calibration packet (synthetic cases)
├── scripts/                       ← benchmark CLI, static public builder, audio/packet generators
├── tests/                         ← Node automated test suite
├── .cursor/rules/                 ← committed Cursor rules (workflow + project context)
├── .github/                       ← pull request template, CODEOWNERS
└── .gitignore
```

Add code at the repo root (no `projects/` folder). Keep `README.md` accurate when setup changes.

## Working on this repo

- Branch from `main` as `feature/<short-description>`, `fix/<short-description>`, or `chore/<short-description>` (lowercase, hyphens).
- Every change goes through a pull request with at least one approval. `main` cannot be pushed to directly.
- Never commit secrets. Put real values in a gitignored `.env`; list variable names with placeholders in `.env.example`.
- Cursor rules for this project are committed in `.cursor/rules/`. You do not need to paste anything into your IDE settings.
- The full Git walkthrough for beginners is the club's **[Developer Onboarding Guide](https://github.com/CivicAIClub/docs/blob/main/developer-onboarding.md)**.

## Definition of done (Phase 1)

Pending department calibration (Spanish 4 vs. 5, honors at levels 2–4, intake coursework wording) and the two IT setup steps in `IT_PRIVACY_AND_AI_PROPOSAL.md` (Pomfret sign-in for the app and a Shared Drive for recordings).

## Contributors

- **Cayden Auyang:** club lead; set up this repository
- **Angie Huang:** developer
- **Martin Ma:** developer
- **Ryker Reissner:** developer
- **Keke Li:** lead developer
- **Luke Ryan:** vice president
