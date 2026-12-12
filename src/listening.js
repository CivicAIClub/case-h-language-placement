// Original passages for Habla. Each media ID identifies one immutable script and recording.
export const LISTENING_ACTIVITIES = [
  {
    id:'garden-v1', title:'El huerto', format:'Everyday exchange',
    outcome:'Identify the main plan and a detail in a familiar exchange.',
    cue:'Listen for where the group will meet and what they need to bring.',
    lines:[
      {speaker:'Luz',text:'¿Vamos al huerto después de clase?'},
      {speaker:'Mar',text:'Sí, Luz. Nos vemos en la puerta de la biblioteca. Trae una botella de agua para las plantas.'},
      {speaker:'Luz',text:'Perfecto. Allí nos vemos.'}
    ],
    question:'¿Dónde se van a encontrar y qué tiene que llevar Luz?',
    translation:'Where will they meet, and what does Luz need to bring?'
  },
  {
    id:'bread-v1', title:'El desayuno del sábado', format:'Past-tense story',
    outcome:'Retell the main event and use a contextual detail to explain a change of plan.',
    cue:'Listen for the original intention, the interruption and how the speaker connects the events.',
    lines:[
      {speaker:'Eva',text:'El sábado iba a hacer pan con mi abuela. Ya teníamos la masa lista cuando se fue la luz. Una vecina nos prestó el horno de su panadería. Al final, desayunamos las tres allí.'}
    ],
    question:'¿Qué cambió el plan de Eva y cómo lo resolvieron?',
    translation:'What changed Eva’s plan, and how did they solve the problem?'
  },
  {
    id:'voices-v1', title:'Las voces del barrio', format:'Two viewpoints',
    outcome:'Infer each speaker’s intent from context and tone, then support a comparison with a detail.',
    cue:'Listen for the enthusiasm and the reservation. Different proposals can fit the speakers’ priorities.',
    lines:[
      {speaker:'Alba',text:'Clara, quiero grabar las historias del barrio. Imagínate escuchar a mi abuela contar cómo era esta plaza cuando era niña.'},
      {speaker:'Clara',text:'Alba, a mí también me encantaría escucharla. Pero mi padre solo cuenta esas historias en casa. Tal vez podríamos exponer fotos y dejar que cada familia decida si quiere añadir su voz.'}
    ],
    question:'¿Qué le importa a cada persona? Propón una idea que tenga en cuenta las dos perspectivas y explica por qué.',
    translation:'What matters to each speaker? Suggest an idea that takes both perspectives into account and explain why.'
  }
];

export const listeningActivity = id => LISTENING_ACTIVITIES.find(item => item.id === id);
export const listeningAudioUrl = id => listeningActivity(id) ? `/case-h-language-placement/assets/listening-${id}.mp3` : null;
export const GARDEN_COMPARISON_AUDIO = '/case-h-language-placement/assets/listening-garden-elevenlabs-v1.mp3';

export function emptyListeningSupport() {
  return {starts:0, completions:0, transcriptShown:false, audioIssue:false};
}

export function listeningPresentation(support) {
  if (support?.transcriptShown) return 'text-support';
  if (support?.completions > 0) return 'audio-complete';
  if (support?.audioIssue) return 'audio-unavailable';
  return support?.starts > 0 ? 'partial-playback' : 'no-playback';
}

export function listeningConditions(support = emptyListeningSupport()) {
  const starts=support.starts, completions=support.completions;
  const plays=starts ? `${starts} playback ${starts===1?'start':'starts'}, ${completions} complete` : 'No playback recorded';
  return [plays, support.transcriptShown?'Passage text shown':'Passage text stayed hidden', ...(support.audioIssue?['Audio difficulty reported']:[])].join(' · ');
}

export function readyForListeningReply(prompt) {
  return !prompt?.listening || prompt.listeningSupport?.completions>0 || prompt.listeningSupport?.transcriptShown===true;
}

// Called on the closing session copy. Keep an interrupted activity outside submitted answers.
export function retainUnansweredListening(session) {
  const prompt=session.currentPrompt, support=prompt?.listeningSupport;
  if(prompt?.listening && validListeningSnapshot(prompt) && (support.starts||support.transcriptShown||support.audioIssue)){
    session.unansweredListening={listening:prompt.listening,listeningSupport:support};
  }
}

export function validListeningSnapshot(holder) {
  if (!holder || (!Object.hasOwn(holder,'listening') && !Object.hasOwn(holder,'listeningSupport'))) return true;
  const item=holder.listening, support=holder.listeningSupport;
  const original=listeningActivity(item?.id);
  if (!original || !['title','format','outcome','cue','question','translation'].every(k=>typeof item[k]==='string'&&item[k].length>0&&item[k].length<=1000)) return false;
  if (!Array.isArray(item.lines) || !item.lines.length || item.lines.length>12 ||
      !item.lines.every(line=>line && typeof line.speaker==='string' && line.speaker.length<=80 && typeof line.text==='string' && line.text.length>0 && line.text.length<=1500)) return false;
  // A versioned media URL must continue to identify the saved spoken material.
  if(item.question!==original.question || item.lines.length!==original.lines.length ||
      item.lines.some((line,i)=>line.speaker!==original.lines[i].speaker || line.text!==original.lines[i].text))return false;
  return !!support && Number.isSafeInteger(support.starts) && support.starts>=0 &&
    Number.isSafeInteger(support.completions) && support.completions>=0 && support.completions<=support.starts &&
    typeof support.transcriptShown==='boolean' && typeof support.audioIssue==='boolean';
}
