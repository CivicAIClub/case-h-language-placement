# Case H: Spanish placement pilot plan and what we need from IT

**Prepared by:** Civic AI Club (Case H team) · **Updated:** December 8, 2026
**Faculty client:** Dr. Pablo Montoro Alonso (Chair, World Languages Department)
**Purpose:** Tell the IT office how the summer pilot will work, and list the two things only IT can set up. Everything else below is already decided. If any of it is a problem, tell us and we will change it.

---

## 1. What the pilot is

- **Who:** About 30 to 40 incoming students each summer. Students who report no Spanish go straight into Spanish 1 and do not take it.
- **How they get it:** Incoming students already have Pomfret Google accounts and receive the placement link only after finishing their Sundial registration forms (Ms. Nongera-Nickerson, November 5, 2026).
- **What they do:** One 3 to 4 minute spoken Spanish conversation in the browser with an on-screen guide (*Sol*), including short listening passages. A student can always answer "I don't know" or "I haven't learned this yet".
- **Who decides:** A Spanish teacher watches every recording, weighs it against the student's earlier courses, and makes the placement. The tool only suggests a level.

## 2. What exists today

- A working prototype that uses only invented questions and fictional learners. No real student records, voices or real placement test questions are in the public repository or the demo.
- A public demo (`https://civicaiclub.github.io/case-h-language-placement/`) that uploads nothing. A practice recording stays inside the visitor's own browser.

## 3. What we have decided

| Area | Decision |
|---|---|
| **Sign-in** | Students and teachers sign in with their Pomfret Google accounts. A student can open and submit only their own attempt. Only the Spanish teachers Pablo names can open recordings and placements. |
| **Recording** | Audio and video. Before recording starts, the student reads a plain notice saying the conversation is recorded and that Pomfret Spanish teachers will watch it, and agrees to it. A student without a working camera can record audio only. |
| **No eye tracking, no lockdown software** | Neither is used. |
| **Storage** | Recordings are saved only to a Pomfret-owned Google Shared Drive that the World Languages Department manages. Nothing is saved to a club member's account, the public repository or the demo site. A summer's recordings come to roughly 1.5 GB. |
| **Deletion** | Recordings are deleted once the fall add/drop period ends. The department keeps the teacher's placement decision and notes. |
| **AI** | The pilot sends no student audio or video to any outside AI company. If speech recognition is used, it runs on the student's own computer, and the level suggestion comes from fixed rules based on Pablo's placement guidance. The Gemini API is excluded because its terms do not allow apps used by people under 18. |
| **Public code** | The code stays public with invented questions only. The real questions, the recordings and any credentials stay inside Pomfret's Google Workspace. |
| **Notice to families** | The email that sends the test will say the conversation is recorded. We will draft that wording, and Pablo and Ms. Nongera-Nickerson approve it before it goes out. |

## 4. What we need from IT

1. **Allow Pomfret Google sign-in for the app.** Google blocks school accounts marked as under 18 from signing in to an app the Workspace administrator has not configured. When the app is ready we will send its client ID so it can be marked as trusted in the Admin console.
2. **A Shared Drive for the recordings.** Either create a Shared Drive for the World Languages Department with Pablo as manager, or confirm that Pablo can create it himself. We will send the exact setup the app uses to save into it along with the sign-in request.

A later request, outside the pilot: if the department wants an AI model to read the transcripts, that needs an AI account the school owns. We will raise it separately if it comes to that.

## 5. Rollout

1. **Now, with no student data:** Pablo reviews six fictional practice interviews so the suggested levels can be checked against his judgment.
2. **Summer pilot:** Pomfret sign-in, the Sundial link, the recorded conversation saved to the Shared Drive, and a review list the Spanish teachers share.
3. **Check before trusting the suggestion:** teachers review every recording, and the suggested levels are compared against their placements before anyone relies on them.
