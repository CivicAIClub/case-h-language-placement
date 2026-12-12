import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession,respond,normalizeSession,assessSession,exportReport} from '../src/domain.js';
import {LISTENING_SEQUENCE} from '../src/examples.js';
import {validateSession} from '../src/storage.js';
import {compareSpokenTurns} from '../src/spoken-evidence.js';

const session=()=>newSession({mode:'practice',conditions:{responseMode:'recording',interviewFlow:'guided-v1'}});
const speech=(text,status='heard')=>({source:'local-whisper',version:1,text,status});
const routine='Juego al fútbol con mis amigos en el parque.';
const garden='En la biblioteca. Hay que llevar una botella de agua.';
const event='El sábado fui al parque con mis amigos. Cuando llegamos, ya estaba oscuro.';
const story='Se fue la luz y por eso usaron el horno de una vecina.';
const advice='Es importante que mi amigo hable español porque necesita practicar.';
const future='El próximo año practicaré música todos los días.';
const short='Me gusta el fútbol.';
const storyDetail='Usaron el horno de una vecina para hacer el pan.';

function reply(input,response,remainingMs=230000,support={}){
  const s=structuredClone(input);
  if(s.currentPrompt.listening)Object.assign(s.currentPrompt.listeningSupport,{starts:1,completions:1,...support});
  const answer=typeof response==='string'?{kind:'recorded',speech:speech(response)}:response;
  const next=respond(s,{...answer,remainingMs});
  assert.ok(validateSession(next));
  assert.equal(next.turns.at(-1).observation.source,'unassessed');
  assert.equal(next.turns.at(-1).observation.status,'unassessed');
  assert.deepEqual(next.review,input.review);
  assert.ok(next.turns.at(-1).followupReason);
  if(!next.complete)assert.equal(next.currentPrompt.reason,next.turns.at(-1).followupReason);
  return normalizeSession(next);
}
const through=(...responses)=>responses.reduce((s,r)=>reply(s,r),session());
const ids=s=>s.turns.map(t=>t.promptId);
function allCore(s){
  assert.equal(s.complete,true);
  assert.deepEqual(ids(s).filter(id=>LISTENING_SEQUENCE.includes(id)),LISTENING_SEQUENCE);
  assert.equal(s.turns.at(-1).promptId,'future');
  assert.ok(s.turns.length<=9);
  assert.equal(new Set(ids(s)).size,s.turns.length);
}

test('the two-probe cap preserves personal narration, all three passages, advice and the final plan',()=>{
  const s=through(short,'Estoy con mis amigos en el parque.',garden,
    'Con mis amigos en el parque.',event,storyDetail,advice,
    'Una quiere recordar las historias y otra quiere privacidad.',future);
  allCore(s);
  assert.deepEqual(ids(s),['opening','routine-detail','listen-garden','past-event','past-support','listen-story','opinion','listen-viewpoints','future']);
  assert.match(s.turns[5].followupReason,/Two follow-ups/);
  assert.match(exportReport(s),/Question planning: .*after-school/);
  assert.ok(Object.values(s.review.scores).every(value=>value===null));
  assert.equal(s.review.placement,'');
});

test('a past event can invite background, while a described setting moves on',()=>{
  const open=through(routine,garden);
  const context=reply(open,'El sábado fui al parque con mis amigos.');
  assert.equal(context.currentPrompt.id,'past-context');
  assert.equal(reply(context,{kind:'not-learned'}).currentPrompt.id,'listen-story');
  assert.equal(reply(open,event).currentPrompt.id,'listen-story');
  assert.equal(reply(open,'Sí.').currentPrompt.id,'listen-story');
});

test('a story clue can invite interpretation only after reliable independent listening',()=>{
  const start=through(routine,garden,event);
  const context=reply(start,storyDetail);
  assert.equal(context.currentPrompt.id,'story-context');
  assert.equal(reply(context,{kind:'unknown'}).currentPrompt.id,'opinion');
  for(const support of [{transcriptShown:true},{audioIssue:true},{completions:0}]){
    const after=reply(start,storyDetail,180000,support);
    assert.equal(after.currentPrompt.id,'opinion');
    assert.equal(compareSpokenTurns(after.turns,{guided:true}).excluded.at(-1).turn,4);
  }
  assert.equal(reply(start,story).currentPrompt.id,'opinion');
  assert.equal(reply(start,'Una vecina nos prestó el horno de su panadería.').currentPrompt.id,'opinion');
});

test('advice can invite a wish or a hypothetical, which needs earlier personal speech',()=>{
  const start=through(routine,garden,event,story);
  const extended=reply(start,advice);
  assert.equal(extended.currentPrompt.id,'hypothesis');
  assert.equal(reply(extended,'Organizaría una actividad para mis amigos.').currentPrompt.id,'listen-viewpoints');
  const wish=reply(start,'Mi amigo debe leer libros en español.');
  assert.equal(wish.currentPrompt.id,'opinion-support');
  assert.equal(reply(wish,'Espero que lea todos los días.').currentPrompt.id,'listen-viewpoints');
  const noPast=through(routine,garden,{kind:'unknown'},story,advice);
  assert.equal(noPast.currentPrompt.id,'listen-viewpoints','the story cannot substitute for a personal event');
  const noRoutine=through({kind:'not-learned'},garden,event,story,advice);
  assert.equal(noRoutine.currentPrompt.id,'listen-viewpoints');
});

test('a response clock preserves room for the core questions and discounts no extra playback',()=>{
  assert.equal(reply(session(),short,171000).currentPrompt.id,'routine-detail');
  const constrained=reply(session(),short,170999);
  assert.equal(constrained.currentPrompt.id,'listen-garden');
  assert.match(constrained.currentPrompt.reason,/remaining time/);
  const start=through(routine,garden,event,story);
  assert.equal(reply(start,advice,79000).currentPrompt.id,'hypothesis');
  for(const time of [78999,0,-1,Number.NaN])assert.equal(reply(start,advice,time).currentPrompt.id,'listen-viewpoints');
  const noClock=respond(session(),{kind:'recorded',speech:speech(short),atMs:95000});
  assert.equal(noClock.currentPrompt.id,'listen-garden');
});

test('neutral options, missing recognition, weak signals, repeated answers and prompt echoes never create probes or ratings',()=>{
  for(const answer of [{kind:'unknown'},{kind:'not-learned'},{kind:'recorded'},
    {kind:'recorded',speech:speech(short,'uncertain')},{kind:'recorded',speech:speech('','quiet')},
    {kind:'recorded',speech:speech('','unavailable')},'No sé cómo hablar con mis amigos.',
    'No me acuerdo de lo que hice en el parque.','Todavía no lo he aprendido en mis clases.']){
    let s=session();
    for(let i=0;i<7;i++)s=reply(s,answer);
    allCore(s);
    assert.deepEqual(ids(s),LISTENING_SEQUENCE);
    assert.deepEqual(assessSession(s).spoken?.evidence||[],[]);
  }
  let echoes=session();
  for(let i=0;i<7;i++)echoes=reply(echoes,echoes.currentPrompt.es);
  allCore(echoes);
  assert.deepEqual(assessSession(echoes).spoken.evidence,[]);
  assert.equal(reply(session(),(session().currentPrompt.es+' ').repeat(2)).currentPrompt.id,'listen-garden');
  const duplicate=through(routine,garden,routine);
  assert.equal(duplicate.currentPrompt.id,'listen-story');
  assert.match(duplicate.currentPrompt.reason,/repeats an earlier answer/);
  const echoedStory=through(routine,garden,'El sábado iba a hacer pan con mi abuela.');
  assert.equal(echoedStory.currentPrompt.id,'listen-story');
  assert.equal(assessSession(echoedStory).spoken.evidence.some(e=>e.turn===3),false);
});

test('opt-in does not change saved listening interviews, text rehearsal or authored demonstrations',()=>{
  const legacy=session();
  delete legacy.conditions.interviewFlow;
  const unchanged=respond(legacy,{kind:'recorded',speech:speech(short),remainingMs:235000});
  assert.equal(unchanged.currentPrompt.id,'listen-garden');
  assert.equal(unchanged.turns[0].followupReason,undefined);
  const original=session();original.conversationVersion='listening-v1';
  for(const [s,input] of [[original,{kind:'recorded'}],
    [newSession({mode:'practice',conditions:{interviewFlow:'guided-v1',responseMode:'rehearsal'}}),{kind:'typed',text:short}],
    [newSession({conditions:{interviewFlow:'guided-v1'}}),{kind:'sample',sampleId:'opening-short'}]])
    assert.equal(respond(s,input).turns[0].followupReason,undefined);
});
