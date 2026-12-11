# Case H agent guide

## Status (as of December 11, 2026)

- **Shipped:** first meeting held October 21, 2026, and the department's materials arrived. The Habla prototype was merged on December 8, 2026 (#4), with the updated rules (#5) and the IT brief rewritten as pilot decisions plus two requests (#6).
- **Open:** no open pull requests. The Phase 1 definition of done is not written yet.
- **Next:** write the Phase 1 definition of done after Pablo reviews the practice interviews, then prepare the student pilot.
- **Waiting on:** Pablo's review of the six practice interviews and his answers on Spanish 4 vs. 5 and honors; the IT office for Pomfret sign-in for the app and the Shared Drive for recordings.

## Purpose

This project supports spoken Spanish placement for incoming Pomfret students for Pablo Montoro Alonso in the World Languages Department. A Spanish teacher keeps the final placement decision after reviewing the recorded conversation.

## Project rules and open decisions

- Read `README.md`, `PRODUCT.md` and `.cursor/rules/case-h-language-placement.mdc` before working here.
- Use conversation only, with no written test. The planned tool records each conversation and suggests a level. A Spanish teacher reviews every recording and makes the placement decision; decisions stay with the department.
- Keep results in one place other Spanish teachers can open. Plan for about 30 to 40 incoming students each summer, covering Spanish 1 through Advanced Spanish Literature and Culture, including honors courses.
- The prototype uses plain HTML, CSS and browser ES modules with a zero-dependency Node 22 server on 127.0.0.1, and optional on-device `whisper-cli`. The pilot decisions are made and listed in `IT_PRIVACY_AND_AI_PROPOSAL.md`: Pomfret Google sign-in, recordings only in a Pomfret-owned Shared Drive and deleted after fall add/drop, and no student audio or video sent to an outside AI company. Only two things need the IT office: allowing Pomfret sign-in for the app, and the Shared Drive. Record any change to these decisions in that file, the README and the project rule.
- Any AI must use an account the school owns and approves, never a club member's personal key. The project rule excludes Gemini API because its terms rule out apps used by people under 18.
- This repo is public. Never record or store real students' voices or answers here, and never add real Pomfret placement test items. Build and test with made-up content only.
- Add `.env.example` as soon as a credential or ID is needed. Never commit API keys, tokens or `.env` files. Real values belong in a gitignored `.env`; every environment variable needs a placeholder in `.env.example`. If a developer pastes a real credential into a file, stop and tell them.
- Add code at the repo root, with no `projects/` folder. Keep the README's "Setup from a fresh clone" section current when setup changes. Run `npm test` and `npm run evaluate` before opening a pull request.
- Write the Phase 1 definition of done once Pablo has reviewed the practice interviews.

## Working with student developers

- Prefer clear code over clever code. If you generate code the developer cannot explain, say so and explain what it does in plain English.
- Paths in this guide are relative to this standalone repository. Each club project has its own repo. Do not edit the archived `Civic-AI-Github-Repository` monorepo.
- For Git, branches, pull requests or merge conflicts, use the Developer Onboarding Guide linked below instead of making up a workflow.
- Check with Cayden before changing `.github/` or `.cursor/rules/`. Keep the README accurate when setup changes.

## Git and pull requests

- Never push directly to `main`. Work on a branch and open a pull request. Merging needs at least one approving review.
- Name branches `feature/<short-description>`, `fix/<short-description>` or `chore/<short-description>`, using lowercase letters and hyphens, with no spaces.
- Make small, frequent commits with plain-English messages.
- Use `.github/pull_request_template.md` for pull requests.
- Never add `Co-authored-by`, `Generated with`, `Made-with`, `Claude-Session` or any other AI attribution line to a commit message or pull request description. When squash merging, delete any such lines GitHub adds to the merge message.

## Beginner quick start

Full guide: https://github.com/CivicAIClub/docs/blob/main/developer-onboarding.md

1. First time: check Git with `git --version`, set your Git name and GitHub email, accept the club invite, and sign in with GitHub Desktop or `gh auth login`. Clone only your project's repo, open its folder, and read its README setup steps.
2. Start each work session from the latest main, then make a branch:

```sh
git checkout main
git pull origin main
git checkout -b feature/short-description
# Make and check your changes before continuing.
git status
git add .
git commit -m "Describe your change"
git push --set-upstream origin feature/short-description
```

Use `feature/`, `fix/`, or `chore/` as appropriate, with lowercase names and hyphens. Commit small working pieces; do not edit or push main directly.
3. Open a PR on GitHub, fill in the template, and get someone else's approval and passing checks where CI exists. Push review fixes to the same branch. After it is merged, pull main again before starting another branch.
4. If stuck, ask in the case chat, then Keke, then Luke or Cayden. Ask before doing anything drastic.

## Sources

- `README.md`
- `.cursor/rules/civic-ai-workflow.mdc`
- `.cursor/rules/commit-messages.mdc`
- `.cursor/rules/case-h-language-placement.mdc`
- [Developer Onboarding Guide](https://github.com/CivicAIClub/docs/blob/main/developer-onboarding.md)
