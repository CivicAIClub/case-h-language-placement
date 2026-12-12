// Limited, inspectable cues for faculty calibration. They describe phrases, not mastery.
import {PROMPTS,LISTENING_SEQUENCE} from './examples.js';
import {listeningActivity, validListeningSnapshot} from './listening.js';

const normalize = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();
const passages = new Map(PROMPTS.filter(p=>p.activityId).map(prompt=>{
  const passage = listeningActivity(prompt.activityId);
  return [prompt.id,{id:passage.id,words:normalize(passage.lines.map(line=>line.text).join(' '))}];
}));
const present=/(?:(?<!\byo )\bme (?:gusta|encanta|divierto)\b|\b(?:juego|dibujo|entreno|practico|estudio|toco|cocino|leo|suelo|prefiero|estoy|voy|hago|trabajo|camino|ayudo|cuido|vivo|aprendo|escribo|canto|hablo|tengo|escucho|veo|miro|corro|nado|paso|salgo|duermo|como|bebo|bailo|pinto|viajo|visito|patino|compro|busco|uso|creo|pienso|quiero|puedo|siento|necesito|llevo|traigo|vuelvo|vengo|jugamos|hacemos|vamos|estamos|tenemos|hablamos|estudiamos|comemos|vemos|salimos|pasamos|escuchamos)\b)/;
const past=/\b(fui|fuimos|fue|fueron|hice|hicimos|hizo|hicieron|jugue|jugamos|jugaba|jugaban|dibuje|dibujamos|practique|estudie|prepare|conoci|aprendi|lei|visite|llegue|llegamos|empece|perdi|perdimos|llovio|encontre|tuve|tuvimos|tuvieron|tenia|estaba|estuve|estuvimos|era|eran|presto|prestaron|usaron|desayunaron|se fue|se corto|habia|pudieron|pude|pudimos|sali|salimos|comi|comimos|bebi|bebimos|vi|vimos|hable|hablamos|hablaba|hablaban|camine|caminamos|compre|compramos|dormi|dormimos|trabaje|trabajamos|ayude|ayudamos|viaje|viajamos|nade|nadamos|corri|corrimos|mire|miramos|escuche|escribi|volvi|volvimos|di|dimos|dije|dijimos|vine|vinimos|puse|pusimos|supe|quise|gane|ganamos|gano|cene|cenamos|cocine|baile|cante|pinte|tome|tomamos|pase|pasamos|me levante|me diverti|iba|ibamos|hacia|comia|veia|sabia|podia|queria)\b/;
const future=/\b(hare|estudiare|practicare|leere|escribire|hablare|aprendere|viajare|ire|jugare|trabajare|ensayare|tocare|buscare|entrenare|ayudare|preparare|escuchare|cocinare|vere|tendre|podre|sabre|dire|saldre|vendre|pondre|querre|visitare|mejorare|tomare|conocere|participare|compartire|usare|comprare|dibujare|pintare|nadare|correre|cantare|bailare|pedire|seguire|vivire|asistire|haremos|estudiaremos|practicaremos|iremos|viajaremos|aprenderemos|hablaremos|tendremos|podremos)\b/;
const futurePlan=/\b(?:voy|vamos) a [a-z]{3,}(?:ar|er|ir)(?:me|te|se|nos|lo|la|los|las)?\b/;
const subjVerbs='(?:practique|hable|lea|escuche|pueda|elija|decida|tenga|haga|pierda|quiera|venga|escriba|estudie|aprenda|mejore|viaje|sea|este|vaya|sepa|de|conozca|disfrute|comparta|participe|ayude|respete|encuentre|sienta|busque|use|mire|vea|tome|ponga|diga|salga|viva|trabaje|juegue|cante|cocine|intente|pruebe|pregunte|conteste|entienda|comprenda|recuerde|olvide|cuente|explique|piense|crea|cambie|organice|invite)[ns]?';
const subjTrigger='(?:es importante|es necesario|es mejor|espero|quiero|recomiendo|sugiero|le diria|diria|ojala|para|sin|antes de|propongo|prefiero|pido|dudo|no creo|me gustaria|seria bueno|convendria|hace falta|dejar)';
const subj=new RegExp(`\\b(?:${subjTrigger} que (?:(?:mi |tu |su |el |la |los |las |un |una |cada |todos |todas )?(?:amigo|amiga|hermano|hermana|familia|persona|gente|estudiante|estudiantes|profesor|profesora|companero|companera|equipo|grupo) |el |ella |ellos |ellas |todos |todas |se |lo |la |le |les |nos |me |no )*(?:${subjVerbs})|ojala (?:que )?(?:se |no )?(?:${subjVerbs})|si (?:yo )?(?:pudiera|pudiese|tuviera|tuviese|fuera|fuese|hubiera|hubiese|supiera|quisiera|hiciera|viniera|dijera|diera|estuviera|organizara|hablara|viviera))\\b`);
const conditional=/\b(haria|organizaria|invitaria|elegiria|prepararia|pediria|propondria|dejaria|podria|podrian|gustaria|formaria|buscaria|montaria|crearia|usaria|tendria|iria|diria|compraria|ayudaria|enseñaria|ensenaria|compartiria)\b/;
const connection=/\b(porque|por eso|entonces|asi que|aunque|mientras|cuando|sin embargo|para que|al final|ademas|luego|despues)\b/;
const routine=/\b(futbol|football|baloncesto|tenis|natacion|piscina|esqui|bicicleta|gimnasio|partido|equipo|musica|rock|cancion|piano|guitarra|cocina|cocinar|pan|comida|familia|amig[oa]s?|prim[oa]s?|vecin[oa]s?|biblioteca|libros?|dibuj\w*|pint\w*|arte|teatro|cine|pelicula\w*|videojuegos?|fotografia|robotica|ciencia|deporte\w*|entren\w*|clases?|escuela|colegio|casa|herman[oa]s?|abuel[oa]s?|cuentos?|taller|parque|cantar|correr|nadar|leer|tiempo|club)\b/;
const pastContext=/\b(ayer|pasad[oa]|viernes|sabado|domingo|anoche|semana|tarde|noche|partido|parque|cine|pelicula\w*|restaurante|playa|piscina|tacos|comida|cena|amig[oa]s?|prim[oa]s?|herman[oa]s?|familia|taller|equipo|plaza|horno|pan|masa|abuel[oa]s?|vecin[oa]s?|escuela|museo|clase|biblioteca|tormenta|lluvia|casa|ciudad|viaje)\b/;
const futureContext=/\b(proxim[oa]|viene|cada|semana|ano|verano|mes|dias?|libros?|amig[oa]s?|prim[oa]s?|biblioteca|musica|guitarra|equipo|entrenador|clases?|curso|profesora?|abuel[oa]s?|piano|cuentos?|diario|viaje|madrid|espana|mexico|pais|ciudad|cancion|recetas?|familia|espanol|pronunciacion|vocabulario|gramatica|club|arte|deporte|escuela|universidad)\b/;
const adviceContext=/\b(amig[oa]s?|espanol|idioma|lengua|vocabulario|gramatica|pronunciacion|paciente|habl\w+|le[ae]r?|libros?|familia|clases?|escuch\w+|cancion\w*|convers\w+|profesor\w*|equipo|actividad|grupos?|taller|juegos?|estudiantes?|barrio|fotos|historia\w*|pais\w*|hispanohablante\w*|cultura|practica\w*|errores|confianza|comunidad|personas?)\b/;
const labels={present:'Present-tense description',past:'Past event',future:'Future plan',subjunctive:'Subjunctive in context',listening:'Passage details'};

export function validSpeech(s) {
  return !!s && s.source==='local-whisper' && s.version===1 && ['heard','uncertain','quiet','unavailable'].includes(s.status) &&
    typeof s.text==='string' && s.text.length<=1800 && (s.status!=='heard'||!!s.text.trim()) &&
    (!['quiet','unavailable'].includes(s.status)||s.text==='');
}
export const unavailableSpeech=()=>({source:'local-whisper',version:1,status:'unavailable',text:''});

function answerWords(turn) {
  if(turn.kind!=='recorded'||!validSpeech(turn.speech)||turn.speech.status!=='heard')return '';
  const words=normalize(turn.speech.text);
  const question=normalize(turn.question||'');
  if(question&&question.includes(words))return '';
  return question&&words.startsWith(question+' ')?words.slice(question.length+1).trim():words;
}

// A passage can supply the exact words and grammar the comparison is looking for.
// A teacher can still inspect, transcribe and assess the original answer.
function passageIssue(turn) {
  const passage=passages.get(turn.promptId);
  if(!passage)return '';
  const support=turn.listeningSupport;
  if(turn.listening&&(turn.listening.id!==passage.id||turn.question!==turn.listening.question||!validListeningSnapshot(turn))) {
    return 'The passage or playback history does not match this question.';
  }
  if(support?.transcriptShown)return 'The passage text was shown.';
  if(support?.audioIssue)return 'The learner reported an audio issue.';
  if(!Number.isSafeInteger(support?.completions)||support.completions<1)return 'No complete passage playback was recorded.';
  return '';
}

export function inspectSpokenTurn(turn) {
  const empty={features:[],connected:false,unfamiliar:false,details:0};
  const words=answerWords(turn);
  if(!words)return empty;
  const excluded=passageIssue(turn);
  if(excluded)return {...empty,excluded};
  if(/^(?:pues |perdon |yo )?(?:no (?:lo )?se|no (?:lo )?entiendo|no (?:lo )?he (?:aprendido|estudiado)|nunca (?:lo )?he estudiado)(?: |$)/.test(words))return {...empty,unfamiliar:true};
  if(words.split(' ').length<4)return empty;
  // This also covers a story repeated verbatim in a subsequent follow-up.
  const passage=passages.get(turn.promptId==='story-context'?'listen-story':turn.promptId);
  if(passage&&(' '+passage.words+' ').includes(' '+words+' '))return {...empty,excluded:'The transcript repeats the passage.'};
  const id=turn.promptId,features=[];
  if(['opening','routine-detail','preference'].includes(id)&&present.test(words)&&routine.test(words))features.push('present');
  if(['past-event','past-context','past-support','listen-story','story-context'].includes(id)&&past.test(words)&&pastContext.test(words))features.push('past');
  if(id==='future'&&(future.test(words)||futurePlan.test(words))&&futureContext.test(words))features.push('future');
  if(['opinion','opinion-support','hypothesis','listen-viewpoints'].includes(id)&&subj.test(words)&&adviceContext.test(words)&&
     (id!=='hypothesis'||conditional.test(words)))features.push('subjunctive');
  let details=0;
  if(id==='listen-garden'){
    const negLibrary=/\b(?:no|nunca|tampoco)\b(?:\s+\w+){0,3}\s+\bbiblioteca\b/.test(words);
    const negWater=/\b(?:no|nunca|tampoco)\b(?:\s+\w+){0,3}\s+\bagua\b/.test(words);
    details=Number(!negLibrary && /\bbiblioteca\b/.test(words))+
      Number(!negWater && /\bagua\b/.test(words)&&/\b(botella|plantas|llevar|lleva|traer|trae|necesita)\b/.test(words));
  }
  if(id==='listen-story'){
    const deniedOutage=/\b(?:no|nunca|tampoco) (?:se fue|se corto|fallo) la (?:luz|electricidad)\b/.test(words);
    const deniedSolution=/\b(?:no|nunca|tampoco) (?:les? |nos )?(?:prest\w*|usar\w*|utiliz\w*|tuvieron|pudieron)\b/.test(words);
    details=Number(!deniedOutage&&/\b(?:se fue la luz|sin (?:luz|electricidad)|(?:se corto|fallo) la (?:luz|electricidad)|no habia (?:luz|electricidad))\b/.test(words))+
      Number(!deniedSolution&&/\b(horno|panaderia)\b/.test(words)&&/\b(vecina|vecino|prest\w*)\b/.test(words));
  }
  if(id==='listen-viewpoints')details=Number(/\b(historias?|recuerdos?|voz|abuela)\b/.test(words))+
    Number(/\b(privacidad|permiso|privad\w*|consentimiento|solo en casa|cada familia (?:decid\w*|elija|pueda elegir))\b/.test(words));
  if(details===2)features.push('listening');
  return {features,connected:connection.test(words),unfamiliar:false,details};
}

export function spokenFollowup(turn) {
  if(!validSpeech(turn.speech)||turn.speech.status!=='heard')return null;
  const {features,details,unfamiliar,excluded}=inspectSpokenTurn(turn);
  const has=f=>features.includes(f);
  const choices={
    opening:has('present')?'listen-garden':'routine-detail',
    'routine-detail':'listen-garden',
    'listen-garden':details===2?(turn.independentPast?'past-event':'listen-story'):'past-support',
    'listen-story':details===2?'opinion':'story-context',
    'story-context':'opinion', 'past-support':has('past')?'opinion':'preference',
    'past-event':has('past')?(turn.independentPast?'listen-story':'opinion'):'past-support', preference:'opinion',
    opinion:has('subjunctive')?'hypothesis':'opinion-support',
    'opinion-support':'future', hypothesis:has('subjunctive')?'listen-viewpoints':'future',
    'listen-viewpoints':'future'
  };
  const next=choices[turn.promptId];
  if(!next)return null;
  if(excluded)return {next,reason:excluded+' The next question does not assume independent understanding.'};
  return {next,reason:unfamiliar?'The local transcript suggests this was unfamiliar. Try a supported or different question.':
    'The local follow-up uses the words recognized in this answer. The teacher reviews the recording.'};
}

// Keep the seven listening-v2 opportunities in order. A probe adds one
// recorded prompt, then returns to the first core question still unasked.
const corePurpose={
  'listen-garden':'Listen for the meeting place and an item to bring.',
  'past-event':'Ask about a personal event before the learner hears the past-tense story.',
  'listen-story':'Explore how a change of plan is explained in a story.',
  opinion:'Invite advice for a friend and a reason for it.',
  'listen-viewpoints':'Ask the learner to consider both speakers’ priorities.',
  future:'Close with a plan for next year.'
};
const MAX_PROBES=2;

function guidedIssue(turn,previous,words){
  if(turn.kind!=='recorded')return 'The learner chose to pass.';
  if(!validSpeech(turn.speech)||turn.speech.status!=='heard')return 'No reliable local transcript was available.';
  if(!words||normalize(turn.question||'')===words||previous.some(t=>normalize(t.question||'')===words))
    return 'No independent reply was recognized.';
  if(previous.some(t=>answerWords(t)===words))return 'This transcript repeats an earlier answer.';
  if(/^(?:(?:pues|perdon|yo|lo siento|todavia|eh|no) )*(?:no (?:lo )?(?:se|entiendo|recuerdo|comprendo|he aprendido|he estudiado)|no me acuerdo|nunca (?:lo )?he estudiado|i don t know|i don t understand)(?: |$)/.test(words))
    return 'The transcript suggests the learner chose to pass.';
  if(words.split(' ').length>=4&&[...passages.values()].some(p=>(' '+p.words+' ').includes(' '+words+' ')))
    return 'The transcript repeats the passage.';
  return '';
}

function probeFor(turn,previous,words,cues){
  // Only a cue in the learner's reply can invite a probe. Unrecognized
  // vocabulary alone is never treated as a reason to simplify a question.
  const priorCue=(ids,key)=>previous.some((t,i)=>ids.includes(t.promptId)&&
    !guidedIssue(t,previous.slice(0,i),answerWords(t))&&inspectSpokenTurn(t).features.includes(key));
  const presentBefore=()=>priorCue(['opening','routine-detail'],'present');
  switch(turn.promptId){
    case 'opening':
      if(routine.test(words)&&!/\b(?:con|solo|sola|en|casa|parque|escuela|biblioteca|gimnasio)\b/.test(words))
        return {next:'routine-detail',reason:'The transcript mentions an after-school topic. Ask who is there and where it happens.'};
      break;
    case 'past-event':
      if(!past.test(words)&&pastContext.test(words))
        return {next:'past-support',reason:'The reply mentions a setting or time. Ask for one thing the learner did yesterday.'};
      if(cues.features.includes('past')&&presentBefore()&&!/\b(?:estaban?|eran?|habia|hacian?|mientras|cuando|[a-z]+aban)\b/.test(words))
        return {next:'past-context',reason:'The transcript includes a routine and a personal event. Ask what the setting was like as that event began.'};
      break;
    case 'listen-story':
      if(cues.details<2&&/\b(?:horno|panaderia|vecina|masa|pan|abuela)\b/.test(words)&&!/\b(?:luz|electricidad|apagon)\b/.test(words))
        return {next:'story-context',reason:'The reply mentions a story detail. Ask how the oven helps explain “se fue la luz”.'};
      break;
    case 'opinion':
      if(cues.features.includes('subjunctive')){
        if(presentBefore()&&priorCue(['past-event','past-support','past-context'],'past'))
          return {next:'hypothesis',reason:'The transcript now includes a routine, a personal event and advice. Invite a hypothetical plan and a reason.'};
      }else if(adviceContext.test(words)&&/\b(?:debe|puede|necesita|importante|recomiendo|aconsejo|tiene que|hay que|mejor|practicar)\b/.test(words))
        return {next:'opinion-support',reason:'The reply mentions advice for a friend. Offer “Espero que…” to ask what might change.'};
      break;
  }
  return null;
}

export function guidedFollowup(turns,remainingMs){
  const current=turns.at(-1),previous=turns.slice(0,-1);
  const asked=new Set(turns.map(t=>t.promptId));
  const pending=LISTENING_SEQUENCE.filter(id=>!asked.has(id));
  if(!pending.length||turns.length>=LISTENING_SEQUENCE.length+MAX_PROBES)
    return {next:null,reason:'The planned interview is complete.'};
  const next=pending[0];
  const advance=why=>({next,reason:[why,corePurpose[next]].filter(Boolean).join(' ')});
  const words=answerWords(current),cues=inspectSpokenTurn(current);
  const issue=guidedIssue(current,previous,words)||cues.excluded;
  if(issue)return advance(issue);
  const probe=probeFor(current,previous,words,cues);
  if(!probe||asked.has(probe.next))return advance();
  if(turns.length+pending.length>=LISTENING_SEQUENCE.length+MAX_PROBES)
    return advance('Two follow-ups have already been asked.');
  // The response clock already discounts bounded prompt playback and local
  // recognition. Reserve 23 seconds per reply and ten seconds of slack.
  if(!Number.isFinite(remainingMs)||remainingMs<(pending.length+1)*23000+10000)
    return advance('Keep the remaining time for the core questions.');
  return probe;
}

export function compareSpokenTurns(turns,{guided=false}={}) {
  const evidence=[],excluded=[],seen=new Set();
  for(const [i,t] of turns.entries()){
    const words=answerWords(t);
    if(!words)continue;
    if(guided){
      const issue=guidedIssue(t,turns.slice(0,i),words);
      if(issue){excluded.push({turn:i+1,reason:issue});continue;}
    }
    if(seen.has(words)){
      excluded.push({turn:i+1,reason:'This transcript repeats an earlier answer.'});
      continue;
    }
    seen.add(words);
    if(t.promptId==='story-context'&&turns[i-1]?.promptId==='listen-story'&&passageIssue(turns[i-1])){
      excluded.push({turn:i+1,reason:'The follow-up refers to a story without confirmed audio-only presentation.'});
      continue;
    }
    const found=inspectSpokenTurn(t);
    if(found.excluded)excluded.push({turn:i+1,reason:found.excluded});
    if(!found.features.length)continue;
    evidence.push({turn:i+1,promptId:t.promptId,features:found.features,connected:found.connected,quote:t.speech.text});
  }
  const available=key=>evidence.filter(item=>item.features.includes(key));
  const distinctMood=new Set(available('subjunctive').map(e=>e.promptId)).size;
  let course=null;
  if(available('present').length && available('past').length && available('future').length){
    course='Spanish 2';
    if(distinctMood && available('past').some(e=>e.connected))course='Spanish 3';
    if(course==='Spanish 3' && distinctMood>=2 && available('listening').length)course='Spanish 4–5 review';
  }
  return {course,evidence,excluded,missing:['present','past','future'].filter(k=>!available(k).length).map(k=>labels[k])};
}

export const featureLabel = key=>labels[key]||key;
