// Every response and observation here is an authored illustration, never a real learner record.
import { listeningActivity } from './listening.js';
const response = (id, label, text, status, note, next) => ({id,label,text,status,note,next});
const prompt = (id,es,en,focus,level,responses) => ({id,es,en,focus,level,responses});
function listeningPrompt(id,activityId,level,responses) {
  const a=listeningActivity(activityId);
  return {...prompt(id,a.question,a.translation,a.outcome,level,responses),activityId};
}

export const SCENARIOS = [
  {id:'maya',name:'Maya Torres',initials:'MT',accent:'clay',description:'Starting to find her voice',background:'Invented learner · a little classroom Spanish',pattern:'emerging'},
  {id:'leo',name:'Leo Bennett',initials:'LB',accent:'blue',description:'Comfortable today. Still finding the past.',background:'Invented learner · several classroom courses',pattern:'developing'},
  {id:'ines',name:'Inés Rivera',initials:'IR',accent:'olive',description:'A confident speaker, with more to discover',background:'Invented learner · Spanish spoken at home',pattern:'strong'}
];

export const PROMPTS = [
  listeningPrompt('listen-garden','garden-v1',1,[
    response('garden-details','Recall two details','Se van a encontrar en la puerta de la biblioteca. Luz tiene que llevar agua para las plantas.','demonstrated','Authored example: the reply identifies the meeting place and the item.','listen-story'),
    response('garden-detail','Recall one detail','Van a trabajar en el huerto y necesitan agua.','developing','Authored example: the learner recognizes the plan and the water. The meeting point is still unclear.','past-support')
  ]),
  listeningPrompt('listen-story','bread-v1',2,[
    response('story-connected','Explain the change','Se fue la luz cuando la masa ya estaba lista, así que usaron el horno de una vecina y desayunaron juntos.','demonstrated','Authored example: the retelling links an interruption to its consequence in the past.','opinion'),
    response('story-detail','Recall part of the story','Eva hizo pan con su abuela. Me acuerdo de la panadería, pero no del problema.','developing','Authored example: the reply identifies the activity and a place but leaves the cause unresolved.','story-context')
  ]),
  prompt('story-context','Eva dijo «se fue la luz». Por lo que pasó con el horno, ¿qué crees que significa esa expresión?','Eva said “se fue la luz.” From what happened with the oven, what do you think that expression means?','Use a story detail to work out an expression',2,[
    response('context-explained','Use the oven as a clue','Creo que se cortó la electricidad. La masa ya estaba lista, pero tuvieron que usar otro horno.','demonstrated','Authored example: the reply links a new expression to what happened next.','opinion'),
    response('context-uncertain','Name the clue you recall','Solo recuerdo que usaron el horno de una vecina. No estoy segura de qué significa la expresión.','developing','Authored example: the reply recalls the clue and leaves the meaning open for follow-up.','past-support')
  ]),
  listeningPrompt('listen-viewpoints','voices-v1',4,[
    response('viewpoints-reasoned','Connect the speakers’ priorities','A Alba le importa conservar la voz de su abuela. Clara también quiere conservar los recuerdos, pero le preocupa que su padre pierda su privacidad. Yo dejaría que cada familia eligiera entre audio, fotos o una historia sin nombre.','demonstrated','Authored example: the speaker infers a reservation, grounds it in the exchange and proposes a way to accommodate both priorities.','future'),
    response('viewpoints-brief','Give an initial preference','Una quiere grabar historias y la otra habla de fotos. Yo prefiero las fotos.','developing','Authored example: the reply notices the alternatives. The reasons behind them still need exploration.','future')
  ]),
  prompt('opening','¿Qué te gusta hacer después de las clases? Cuéntame un poco.','What do you like to do after class? Tell me a little.','Present tense and personal meaning',1,[
    response('opening-detailed','A connected response','Después de las clases juego al fútbol con mis amigos. Me gusta porque puedo estar al aire libre.','demonstrated','Authored example: connected present-tense clauses and a reason. A real recording still needs a reviewer.','past-event'),
    response('opening-short','A short response','Me gusta fútbol. Yo jugar con amigos.','developing','Authored example: meaning is understandable, but the verb form is not yet consistent.','routine-detail')
  ]),
  prompt('routine-detail','¿Con quién estás después de las clases? ¿Dónde estás?','Who are you with after class? Where are you?','Present tense with estar',1,[
    response('routine-detail-connected','Add a little detail','Estoy con mis amigos en el campo. Después estamos en la biblioteca.','demonstrated','Authored example: estar agrees with the subject and places the speaker in a familiar setting.','past-event'),
    response('routine-detail-limited','Keep it simple','Con amigos. En campo.','developing','Authored example: key words communicate the setting; complete clauses need further evidence.','past-event')
  ]),
  prompt('past-event','Piensa en el último partido o actividad con tus amigos. ¿Qué pasó?','Think of the last match or activity with friends. What happened?','Completed events in the past',2,[
    response('past-event-connected','Tell a past event','El sábado jugué un partido. Mi equipo ganó y después fuimos a comer juntos.','demonstrated','Authored example: several completed events are expressed with past forms.','past-context'),
    response('past-event-mixed','Mix present and past','El sábado juego un partido. Mi equipo ganó y después vamos a comer.','developing','Authored example: a past form appears, but the time frame is inconsistent.','past-support'),
    response('past-event-starting','Stay in familiar language','Me gusta jugar. No sé cómo decir lo que pasó.','not-yet','Authored example: this reply does not yet demonstrate completed-event narration. This is not a validated placement judgment.','past-support')
  ]),
  prompt('past-context','¿Cómo era el lugar y qué hacían los demás cuando empezó la actividad?','What was the place like, and what were others doing when the activity began?','Background and event contrast',2,[
    response('past-context-connected','Connect the background and event','Hacía frío y mis amigos hablaban junto al campo cuando empezó el partido. Yo estaba un poco nerviosa.','demonstrated','Authored example: imperfect background is contrasted with a completed event.','opinion'),
    response('past-context-mixed','Describe with an uneven time frame','Hizo frío y mis amigos hablan cuando empezó el partido.','developing','Authored example: the time frame remains uneven; this warrants a more focused prompt.','past-support')
  ]),
  prompt('past-support','¿Qué hiciste ayer después de las clases? Puedes contar una sola cosa.','What did you do yesterday after class? You can tell just one thing.','A focused past event',2,[
    response('past-support-connected','Name one finished event','Ayer estudié para un examen y luego cené con mi familia.','demonstrated','Authored example: a narrower question elicits completed past actions. One reply is limited evidence.','preference'),
    response('past-support-mixed','Try a past event','Ayer estudiar español. Después como con mi familia.','not-yet','Authored example: this response does not yet establish control of a past time frame.','preference')
  ]),
  prompt('preference','¿Prefieres estudiar con otras personas o a solas? ¿Por qué?','Do you prefer studying with other people or alone? Why?','Preferences and reasons',1,[
    response('preference-connected','Explain a preference','Prefiero estudiar con otras personas porque podemos explicar las ideas y ayudarnos.','demonstrated','Authored example: a preference and its reason form a connected response.','future'),
    response('preference-short','Give a brief preference','Con amigos. Es bueno.','developing','Authored example: the preference is clear; elaboration is limited in this reply.','future')
  ]),
  prompt('opinion','Un amigo quiere mejorar su español. Completa la idea: «Es importante que…» y explica por qué.','A friend wants to improve their Spanish. Complete “It is important that…” and explain why.','Subjunctive after an expression of importance',3,[
    response('opinion-connected','Offer and explain advice','Es importante que hable un poco todos los días y que no tenga miedo de equivocarse, porque se aprende practicando.','demonstrated','Authored example: hable and tenga appear in the requested subjunctive context, with an explanation.','hypothesis'),
    response('opinion-developing','Offer advice with familiar forms','Es importante que habla español todos los días porque necesita practicar.','developing','Authored example: the advice is relevant; the requested mood is not consistently demonstrated.','opinion-support')
  ]),
  prompt('opinion-support','¿Qué esperas que cambie para tu amigo? Empieza con «Espero que…».','What do you hope will change for your friend? Begin with “I hope that…”.','Subjunctive after a wish',3,[
    response('opinion-support-connected','Express a wish','Espero que se sienta más cómodo y que encuentre a alguien con quien practicar.','demonstrated','Authored example: a more focused prompt elicits subjunctive forms.','future'),
    response('opinion-support-developing','Use an uncertain form','Espero que él tiene más confianza.','developing','Authored example: the message is understandable; the requested form needs further evidence.','future')
  ]),
  prompt('hypothesis','Si pudieras organizar una actividad para estudiantes nuevos, ¿qué harías y por qué?','If you could organize an activity for new students, what would you do and why?','Hypothetical situation and conditional',3,[
    response('hypothesis-connected','Develop the possibility','Si pudiera organizar una actividad, haría una búsqueda por el campus para que todos conocieran el lugar y a otras personas.','demonstrated','Authored example: the hypothetical condition, conditional response and purpose are connected. This does not establish advanced-course readiness.','interpretation'),
    response('hypothesis-developing','Explain a simpler possibility','Si puedo, hago un partido porque es divertido.','developing','Authored example: a possible event is described, but the requested hypothetical construction is not demonstrated.','future')
  ]),
  prompt('interpretation','Dos familias quieren contar la historia de su barrio. Una propone pintar un mural y la otra, grabar una canción. ¿Qué aportaría cada idea? ¿Cuál elegirías y por qué?','Two families want to tell their neighborhood’s story. One proposes a mural and the other a song. What would each offer? Which would you choose and why?','Oral interpretation, comparison and supporting reasons',4,[
    response('interpretation-reasoned','Compare two perspectives','El mural se quedaría en la plaza, así que lo verían también los que pasan de visita. Yo elegiría la canción para que los vecinos pudieran contar la historia con sus propias voces.','demonstrated','Authored example: compares the audience and the storytellers and gives a reason for a choice.','future'),
    response('interpretation-brief','Give a brief preference','Prefiero una canción porque me gusta cantar con otras personas.','developing','Authored example: gives a personal reason. A teacher might ask about the other option.','future')
  ]),
  prompt('future','Piensa en algo que aprenderás el próximo año. ¿Qué harás para aprenderlo y cómo practicarás? Usa el futuro simple, como «haré» o «practicaré».','Think of something you will learn next year. What will you do to learn it, and how will you practice? Use the simple future, such as “haré” or “practicaré.”','Simple future tense: plans and practice',2,[
    response('future-connected','Explain a plan in the future','El próximo año aprenderé a tocar la guitarra. Practicaré todos los días y tocaré con mis amigos. También pediré ayuda a mi profesora porque así aprenderé más.','demonstrated','Authored example: aprenderé, practicaré, tocaré and pediré supply several accurate simple-future forms in a connected plan. This illustrates the target in one reply; a real learner’s broader control still needs teacher review.',null),
    response('future-short','Try one future form','Estudiaré español. Yo practicar todos los días.','developing','Authored example: estudiaré supplies one accurate simple-future form, but the rest of the plan is incomplete. This is limited evidence of basic familiarity, not established control of the tense.',null)
  ])
];

export const PRACTICE_SEQUENCE = ['opening','past-event','past-context','opinion','hypothesis','interpretation','future'];
// Retain the original order for interviews that were started before this change.
export const LEGACY_LISTENING_SEQUENCE = ['opening','listen-garden','listen-story','opinion','hypothesis','listen-viewpoints','future'];
export const LISTENING_SEQUENCE = ['opening','listen-garden','past-event','listen-story','opinion','listen-viewpoints','future'];

export function preferredResponse(promptId, scenarioId) {
  const scenario=SCENARIOS.find(s=>s.id===scenarioId) || SCENARIOS[0];
  const p=PROMPTS.find(p=>p.id===promptId);
  if(!p) return null;
  if(scenario.pattern==='strong') return p.responses[0].id;
  if(scenario.pattern==='emerging') {
    if(promptId==='past-event') return 'past-event-starting';
    return p.responses.at(-1).id;
  }
  if(['past-event','opinion','hypothesis','listen-story'].includes(promptId)) return p.responses[1].id;
  return p.responses[0].id;
}
