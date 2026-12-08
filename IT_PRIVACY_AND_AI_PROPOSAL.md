# Pomfret Spanish Placement (Case H) — IT Privacy, Storage & AI Review Brief

**Prepared by:** Civic AI Club (World Languages Placement Team) · **Date:** December 7, 2026  
**Faculty Client:** Dr. Pablo Montoro Alonso (Chair, World Languages Department)  
**Purpose:** Obtain Pomfret School IT and Administration guidance before building any hosted student recording, storage, or AI analysis components for incoming under-18 students.

---

## 1. Operational Scope

- **Who:** Approximately **30–40 incoming students per summer** (students who report no prior Spanish go directly into Spanish 1 without taking the interview).
- **Identity & Trigger:** Confirmed by Ms. Nongera-Nickerson (Nov 5, 2026): incoming students already have **Pomfret Google accounts** and receive the placement link only after completing Sundial registration forms.
- **Activity:** One browser-based, **3–4 minute spoken Spanish conversation** (audio + video) with an on-screen guide (*Sol*), including short listening passages and neutral *"I don't know / haven't learned this yet"* choices. No eye tracking or lockdown software is planned.
- **Human-in-the-Loop Guarantee:** Every final course placement is made by a World Languages teacher after watching the recording alongside the student's prior coursework/transcript. The tool never assigns a course automatically.

## 2. Current Prototype Boundary (What Exists Today)

- All development and demos use **100% invented prompts, fictional learners, and consenting adult speakers**. No real student records, voices, or real placement test items exist in any public repository or demo deployment.
- A public review demo (`https://pomfret-spanish-placement-demo.vercel.app/`) uses **zero server uploads** (`connect-src 'none'`); any practice clip stays solely inside the visitor's own browser.
- Local testing on a single Mac uses an on-device Whisper speech model (`ggml-base.bin`) with zero external API traffic.

## 3. Architectural Decisions Requiring IT & Admin Sign-Off

| Area | Recommended School-Owned Approach | Decision Needed from IT / Admin |
|---|---|---|
| **1. Authentication & Access** | Pomfret Google Workspace SSO (`@pomfret.org`). Students can open and submit only their own attempt; only allowlisted World Languages faculty can view recordings and placement records. | Confirm Google Workspace OAuth client setup and whether the Sundial form can link to a Pomfret-authenticated URL. |
| **2. Under-18 Video/Audio Recording** | Explicit recording disclosure & consent step at start of interview; clear notice to families in the summer Sundial email; no biometric gaze/eye tracking. | Confirm required family/student consent language and whether audio-only fallback is required for students without a working camera. |
| **3. Media Storage & Retention** | Store completed recordings (~15–40 MB per 4-minute session; ~1.5 GB total per summer cohort) inside a **Pomfret-owned Google Workspace Shared Drive** or school-owned encrypted cloud bucket—never a student club member's personal account. | Approve storage location and retention schedule (e.g., auto-delete raw recordings after fall add/drop closes, keeping only faculty placement records). |
| **4. Speech-to-Text & Adaptive AI** | Club policy excludes consumer Gemini API due to under-18 terms. Proposed options (in order of privacy): **(A) Self-hosted/school-hosted open-weight Whisper** for STT + scripted or school-hosted LLM; **(B) School-owned enterprise AI/STT agreement** with zero-data-retention (ZDR) and no training on student audio; **(C) No live AI in Phase 1** (recorded conversation + faculty review first, AI added later). | Approve Option A, B, or C, and identify the school-owned account/vendor permitted for under-18 educational audio if AI is used. |
| **5. Public Code Boundary** | Application source code stays open in `CivicAIClub/case-h-language-placement` using **invented placeholder prompts only**. Real Pomfret prompts, recordings, credentials, and student submissions remain strictly inside Pomfret-controlled configuration/storage. | Confirm this separation meets Pomfret information-security standards. |

## 4. Proposed Phased Rollout

1. **Now (Zero Student Data):** Faculty calibration with Pablo using the 6 fictional review cases; finalize Spanish 4 vs. 5 and honors placement criteria.
2. **Phase 1 (IT-Approved Summer Pilot):** Pomfret SSO + Sundial link + recorded spoken interview saved to school-owned storage + shared faculty review queue (with or without approved STT/AI per Decision #4 above).
3. **Validation Gate:** Faculty review 100% of recordings and compare any software suggestion against teacher placements before relying on automated suggestions.
