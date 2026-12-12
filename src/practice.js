import {PROMPTS} from './examples.js';
import {listeningActivity} from './listening.js';
import {createListeningPlayer} from './listening-player.js';
import {createVoiceRouting} from './student-audio.js';

// Use the authored conversation branches directly. No attempt or student record is created.
const topics = {
  opening: ['After school', 'Listen to Sol or read the question in Spanish.'],
  'routine-detail': ['With friends', 'Sol asks Maya who she is with and where they spend time.'],
  'past-event': ['The last game', 'Sol asks Maya to tell the story of a recent game.']
};

export function mountPractice(doc, player = createListeningPlayer()) {
  const find = selector => doc.querySelector(selector);
  const voice = createVoiceRouting(doc);
  const play = find('#play'), read = find('#read'), script = find('#script');
  const choices = find('#choices'), guidance = find('#guidance'), topic = find('#topic');
  let step = 0, prompt, passage, ready, played, failed;

  function update() {
    find('.sol-on-call').classList.toggle('sol-speaking', player.active);
    find('#play path').setAttribute('d', player.active ? 'M5 5h14v14H5Z' : 'M6 3v18l15-9Z');
    find('#play span').textContent = player.active ? 'Stop audio' : played ? 'Listen again' :
      passage ? 'Play passage and question' : 'Play question';
    read.textContent = (script.hidden ? 'Read ' : 'Hide ') + (passage ? 'passage and question' : 'question');
    read.setAttribute('aria-expanded', String(!script.hidden));
    choices.hidden = !ready;
    guidance.textContent = failed ? 'The audio couldn’t play. Read the Spanish text and choose a reply below.' :
      ready ? (step === 3 ? 'Choose a sample reply to finish practice.' : 'Choose a sample reply to see what Sol asks next.') :
      player.active ? 'Listen to the end or open the Spanish text to see Maya’s replies.' :
      'Play the full audio or open the Spanish text to see Maya’s replies.';
  }

  function showQuestion(id) {
    prompt = PROMPTS.find(item => item.id === id);
    passage = listeningActivity(prompt.activityId);
    ready = played = failed = false;
    step++;
    find('#step').textContent = 'Question ' + step + ' of 3';
    topic.lang = passage ? 'es' : 'en';
    topic.textContent = passage ? passage.title : topics[id][0];
    find('#cue').textContent = passage ? passage.cue : topics[id][1];
    script.hidden = true;
    script.replaceChildren();
    for (const line of passage?.lines || []) {
      const p = doc.createElement('p');
      const speaker = doc.createElement('strong');
      speaker.textContent = line.speaker + ' ';
      p.append(speaker, line.text);
      script.append(p);
    }
    const question = doc.createElement('p');
    question.textContent = prompt.es;
    script.append(question);
    choices.replaceChildren();
    for (const reply of prompt.responses) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.lang = 'es';
      button.textContent = reply.text;
      button.addEventListener('click', () => {
        if (!ready || !choices.contains(button)) return;
        player.stop();
        if (step === 1) {
          find('#recap').textContent = reply.next === 'past-event'
            ? 'Maya explained why she likes soccer. Sol followed up by asking about her last game.'
            : 'Maya mentioned her friends. Sol followed up by asking who she was with and where they spent time.';
          showQuestion(reply.next);
        } else if (step === 2) {
          showQuestion('listen-garden');
        } else {
          find('#walkthrough').hidden = true;
          find('#finish').hidden = false;
          find('#finish h1').focus();
        }
      });
      choices.append(button);
    }
    update();
    if (step > 1) topic.focus();
  }

  read.addEventListener('click', () => {
    script.hidden = !script.hidden;
    ready = true;
    failed = false;
    update();
  });
  play.addEventListener('click', () => {
    if (player.active) {
      player.stop();
    } else {
      failed = false;
      const url = voice.url(passage?.id ?? prompt.id);
      player.play(url, event => {
        if (event === 'start') played = true;
        if (event === 'complete') ready = true;
        if (event === 'error') {
          failed = ready = true;
          script.hidden = false;
        }
        update();
      });
    }
    update();
  });
  doc.defaultView.addEventListener('pagehide', () => { player.stop(); update(); });
  showQuestion('opening');
}

if (typeof document !== 'undefined') mountPractice(document);
