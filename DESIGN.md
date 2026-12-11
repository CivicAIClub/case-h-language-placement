# Visual design

Every Case H page uses the Pomfret look in `pomfret.css`: paper `#F3F2EE`, ink `#373737`, black headings, white work surfaces, hairlines `#E5E5E5` and `#DDD9D0`, and crimson `#AA182C` for actions (`#881323` on hover). Playfair Display is used only for page titles, big numbers and the guide's name, never under 20 px. Poppins is used for everything else. Both fonts are bundled, so nothing loads from another site. Labels are uppercase, 11 to 12 px, with wide letter spacing. Corners are square, with no shadows or gradients. The only round things are the guide art, the focus ring and the record dot. Each page opens with a crimson band, then POMFRET in the serif over a short crimson bar, then "World Languages · Spanish Placement". There is no crest or logo. The footer reads "Built by the Civic AI Club". All statuses, saving and practice-versus-demo modes can be read without color.

## Student site

The student site is at the main address. A five-step progress bar (Welcome, About you, Device check, Conversation, Finish) stays visible from start to finish. On a phone only the current step's name is shown. Each screen asks for one task at a time.

- **Welcome.** The title and a short description sit on white. Beside them, under "Choose your guide", are three live guides: Sol (a griffin), Luna (an Iberian lynx) and Río (a capybara). The chosen guide says hello and is marked with a crimson top bar and "Your guide". "Hear" plus the guide's name plays its greeting with lip sync. On a phone the guides come before the Start button.
- **About you.** One white sheet split by rules asks four short questions: years of Spanish classes, the last Spanish course finished (none, Spanish 1 to 5, other), the last school (optional) and whether the student speaks Spanish at home (no, sometimes, yes). Missing answers are named beside each question. It is not a `<form>`, so Enter in the school box never sends the answers anywhere. A student with no classes who doesn't speak Spanish at home sees "You’ll start in Spanish 1", a kind note with a link to have the conversation anyway.
- **Device check.** Camera preview, microphone meter, a speaker check with the chosen guide, and the recording agreement.
- **Conversation, laid out as a video call.** A black stage holds the guide, which takes about two thirds of the width. The student's own camera is a full tile beside it, stacked below on a phone. Black name plates show the guide's name in the serif and what it is doing: Asking, Listening, Listening along or Thinking. When the student selects Read question, the Spanish text appears as captions under the guide. Below the call are the question, Play again and Read question, the answer panel, the two "unfamiliar" choices and Finish early.
- **Finish.** The guide says goodbye beside the receipt.

**Kind early finish.** After two "unfamiliar" answers in a row the guide doesn't ask the next, harder question. It smiles, "Saying thanks" shows on its name plate, the caption reads "¡Muchas gracias por tu tiempo! Hasta pronto.", and the answer controls step aside. About two and a half seconds later the finish screen explains in one kind line that the conversation stopped there on purpose.

**Playback.** The guide asks each question out loud by itself. It does so right after Start conversation, following a short hello, and after each answer, following a thinking beat of about a second. After "I don't understand" or "I haven't learned this yet", the guide gives a kind smile first. Listening passages start the same way, with the guide listening along. The guide is in its speaking state while a clip plays and listens while the student answers.

The Start tap unlocks one reused audio element for the guide's lines and one for passages, so Safari can play later clips without another tap. If the browser still keeps the sound off, the call shows the Play button and tells the student the sound was kept off, and nothing else changes. A restored attempt resumes with the audio stopped and waits for Play. Reduced motion keeps the guide's head still and stops the speaking bars.

## Faculty studio

The studio is at `/studio`. It has a black left navigation, white work surfaces on paper and small uppercase Poppins section headings. A live Sol fills the overview's guide slot. On a desktop, review uses two columns. On a phone it collapses to one column.

Prior coursework appears in setup and as an editable teacher review section, and a placement guide supplies the dated qualitative reference. Review uses section jumps and separate sections for conversation, written work, context, criteria and decision. Proposed and saved decisions look different. The queue has search, a filter and an explicit refresh. Reading and writing use a passage-and-response layout that stacks on phones. Shared local saving and the lack of school sign-in are stated near the queue and setup.
