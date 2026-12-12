import {GARDEN_COMPARISON_AUDIO,LISTENING_ACTIVITIES,listeningActivity,listeningAudioUrl,listeningConditions,validListeningSnapshot} from './listening.js';

function scriptLines(activity,esc){
  return activity.lines.map(line=>`<p lang="es"><strong>${esc(line.speaker)}</strong> · ${esc(line.text)}</p>`).join('');
}
function transcript(activity,esc){
  return `<details><summary>Read the Spanish passage and question</summary>${scriptLines(activity,esc)}<p lang="es"><strong>Sol</strong> · ${esc(activity.question)}</p></details>`;
}
function preview(activity,esc,url=listeningAudioUrl(activity.id)){
  return `<audio controls preload="none" src="${esc(url)}" aria-label="Play ${esc(activity.title)}"></audio>
    ${transcript(activity,esc)}`;
}

export function playbackLabel(active,starts){
  return active?'Stop audio':starts?'Replay passage and question':'Play passage and question';
}

export function learnerListening(prompt,active,esc){
  if(!prompt.listening)return '';
  const a=prompt.listening,s=prompt.listeningSupport;
  return `<section class="listening-card learner-listening" aria-labelledby="listening-title"><div>
    <span class="listening-format">${esc(a.format)}</span><h3 id="listening-title" lang="es">${esc(a.title)}</h3>
    <p>Listen to the passage and Sol’s question. You can replay it before answering.</p></div>
    <div class="listening-actions"><button class="button secondary" data-action="play-listening">${playbackLabel(active,s.starts)}</button>
    <button class="text-button" data-action="show-listening-text" aria-controls="passage-text" aria-expanded="${s.transcriptShown}">${s.transcriptShown?'Passage text shown':'Show passage text'}</button>
    <button class="text-button" data-action="audio-issue">I can’t hear the audio</button></div>
    <div id="passage-text" class="listening-script" ${s.transcriptShown?'':'hidden'}>${scriptLines(a,esc)}</div>
    <p id="listening-status" class="fineprint" role="status">${esc(listeningConditions(s))}</p>
    <p id="listening-help" class="field-help" ${s.transcriptShown||s.completions?'hidden':''}>Play the full clip or show the passage text to answer. You can also choose a no-answer option.</p></section>`;
}

export function facultyListening(turn,esc,conditions={},resolveAudio=listeningAudioUrl){
  const a=turn.listening;
  if(!a||!validListeningSnapshot(turn))return '';
  const url=resolveAudio(a.id,conditions);
  // A removed local pack must not silently substitute different voices in a review.
  const localMix=conditions.voiceEdition==='elevenlabs-v1' &&
    (conditions.voiceClips==null || (Array.isArray(conditions.voiceClips)&&conditions.voiceClips.includes(a.id)));
  const player=localMix && url===listeningAudioUrl(a.id)
    ? `<p class="notice warn">The audio version for this interview is unavailable on this device. You can still read the passage.</p>${transcript(a,esc)}`
    : preview(a,esc,url);
  return `<div class="listening-card faculty-listening"><h5>Original listening activity · <span lang="es">${esc(a.title)}</span></h5>
    <p>${esc(a.outcome)}</p><p class="listening-cue">${esc(a.cue)}</p>
    <p><strong>During this turn</strong> · ${esc(listeningConditions(turn.listeningSupport))}</p>
    ${player}</div>`;
}

export function listeningGuide(esc,resolveAudio=listeningAudioUrl){
  return `<section id="listening-guide" class="listening-guide"><h2>Listening activities</h2>
    <p>These are the recordings for a new interview on this device. Each passage ends with Sol’s question. The activities move from following a familiar exchange to interpreting the reasons behind two viewpoints.</p>
    <div class="listening-library">${LISTENING_ACTIVITIES.map(a=>`<article class="listening-card"><span class="listening-format">${esc(a.format)}</span><h3 lang="es">${esc(a.title)}</h3>
    <p>${esc(a.outcome)}</p>${preview(a,esc,resolveAudio(a.id))}<p class="listening-cue">${esc(a.cue)}</p>
    ${a.id==='garden-v1'?'<p><a href="/?view=huerto">Compare voice recordings</a></p>':''}</article>`).join('')}</div>
    <p>In faculty review, listen for a coherent spoken answer, relevant details and a reason tied to the passage. The review shows when the learner opened the text or replayed the audio. Literature placement also calls for separate evidence of reading and textual analysis.</p></section>`;
}

export function gardenVoiceComparison(esc,resolveAudio=listeningAudioUrl){
  const activity=listeningActivity('garden-v1');
  const current=resolveAudio(activity.id);
  const updated=current && current!==listeningAudioUrl(activity.id);
  return `<div class="page-heading"><div><h1 lang="es">${esc(activity.title)}</h1>
    <p>Luz and Mar make plans after class. Listen for the pace of their exchange and how easily you can tell them apart. ${updated?'Listen for the change in Sol’s voice at the end of the new version.':'Both versions end with Sol’s original question.'}</p></div></div>
    <div class="listening-library">
      ${updated?`<section class="listening-card"><h2 id="garden-current">New interview</h2><p>ElevenLabs voices for Luz, Mar and Sol.</p>
        <audio controls preload="none" aria-labelledby="garden-current" src="${esc(current)}"></audio></section>`:''}
      <section class="listening-card"><h2 id="garden-original">Original voices</h2><p>${updated?'The first recording, with the original voice for Sol.':'The recording used in the placement activity.'}</p>
        <audio controls preload="metadata" aria-labelledby="garden-original" src="${esc(listeningAudioUrl(activity.id))}"></audio></section>
      <section class="listening-card"><h2 id="garden-comparison">ElevenLabs dialogue</h2><p>Sara Martin voices Luz. Jhenny voices Mar.</p>
        <audio controls preload="metadata" aria-labelledby="garden-comparison" src="${esc(GARDEN_COMPARISON_AUDIO)}"></audio></section>
    </div>
    <div class="listening-card">${transcript(activity,esc)}</div>
    <p class="listening-guide"><a href="/?view=listening#listening-guide">Back to listening activities</a></p>`;
}
