import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {answerWav} from '../src/answer-capture.js';
import {inspectAnswerWav,readWhisperResult,createOfflineSpeech} from '../offline-speech.mjs';
import {compareSpokenTurns,spokenFollowup,validSpeech} from '../src/spoken-evidence.js';
import {newSession,respond,finishSession,assessSession,exportReport} from '../src/domain.js';
import {validateSession} from '../src/storage.js';
import {createAppServer} from '../server.mjs';
import {makeFacultyPacket} from '../src/faculty-packet.js';
import {readFacultyExport} from '../src/faculty-review.js';
import {FACULTY_CASES} from '../src/faculty-cases.js';
import {facultyRecognition,facultyEdition} from '../src/faculty-recognition.js';

const speech=(text,status='heard')=>({version:1,source:'local-whisper',text,status});
const turn=(id,text)=>({kind:'recorded',promptId:id,question:'¿Qué piensas?',speech:speech(text)});
const recording=()=>newSession({mode:'practice',conditions:{responseMode:'recording'}});
const wav=async samples=>Buffer.from(await answerWav([samples],16000).arrayBuffer());

test('answer window encodes canonical PCM, resamples and caps at 45 seconds',async()=>{
  const quiet=await wav(new Float32Array(16000));assert.equal(inspectAnswerWav(quiet).hasSignal,false);
  const loud=Buffer.from(await answerWav([new Float32Array(48000).fill(.1)],48000).arrayBuffer());
  assert.equal(loud.length,32044);assert.equal(inspectAnswerWav(loud).hasSignal,true);
  assert.equal((await wav(new Float32Array(16000*46))).length,45*32000+44);
  const invalid=Buffer.from(loud);invalid.writeUInt16LE(2,22);
  assert.throws(()=>inspectAnswerWav(invalid),/mono/);
  assert.throws(()=>inspectAnswerWav(loud.subarray(0,111)),/PCM/);
});

test('silence needs no recognizer, and unavailable models provide an explicit fallback',async()=>{
  const engine=createOfflineSpeech({model:'/does-not-exist/habla-model'});
  assert.deepEqual(await engine.status(),{available:false});
  assert.equal((await engine.transcribe(await wav(new Float32Array(16000)))).status,'quiet');
  await assert.rejects(async()=>engine.transcribe(await wav(new Float32Array(16000).fill(.12))),{status:503});
});

test('low confidence and nonspeech are withheld; markers do not inflate confidence',()=>{
  const result=(text,p)=>readWhisperResult({transcription:[{text,tokens:[{text:'[_BEG_]',p:1},{text,p}]}]});
  assert.equal(result('Estudio en casa.',.95).status,'heard');
  assert.equal(result('Estudio en casa.',.30).status,'uncertain');
  assert.equal(result('[Música]',.99).status,'uncertain');
  assert.equal(readWhisperResult({transcription:[]}).status,'uncertain');
});

test('two different recorded answers change the actual follow-up without entering teacher observations',()=>{
  const original=recording();
  const strong=respond(original,{kind:'recorded',speech:speech('Me gusta tocar la guitarra con mi hermana.')});
  const support=respond(original,{kind:'recorded',speech:speech('No sé cómo explicarlo.')});
  assert.equal(strong.currentPrompt.id,'listen-garden');assert.equal(support.currentPrompt.id,'routine-detail');
  assert.equal(strong.turns[0].observation.source,'unassessed');assert.equal(validateSession(strong),true);
  assert.equal(strong.review.placement,'');assert.equal(strong.turns[0].speech.source,'local-whisper');
  const unknown=respond(original,{kind:'recorded',speech:speech('Una biblioteca','uncertain')});
  assert.equal(unknown.currentPrompt.id,respond(original,{kind:'recorded'}).currentPrompt.id);
  assert.equal(spokenFollowup({...turn('opening','Me gusta jugar al fútbol.'),speech:speech('','quiet')}),null);
});

test('hearing the garden details changes the question; passage text cannot establish listening',()=>{
  const t={...turn('listen-garden','En la biblioteca. Hay que llevar una botella de agua.'),listeningSupport:{completions:1}};
  assert.deepEqual(compareSpokenTurns([t]).evidence[0].features,['listening']);
  assert.equal(spokenFollowup(t).next,'listen-story');
  t.listeningSupport.transcriptShown=true;assert.equal(compareSpokenTurns([t]).evidence.length,0);
  assert.equal(spokenFollowup(turn('listen-garden','Luz tiene que llevar agua.')).next,'past-support');
});

test('provisional comparison needs cross-prompt evidence; teacher decisions, unclear speech, echoes and dates are separate',()=>{
  const turns=[turn('opening','Juego al fútbol con mi familia.'),turn('past-event','Ayer fui al parque porque tenía un partido.'),turn('future','El próximo año practicaré español cada semana.')];
  assert.equal(compareSpokenTurns(turns).course,'Spanish 2');
  assert.equal(compareSpokenTurns(turns.slice(0,2)).course,null);
  assert.equal(compareSpokenTurns(turns.map(t=>({...t,question:t.speech.text}))).course,null);
  assert.equal(compareSpokenTurns(turns.map(t=>({...t,speech:{...t.speech,status:'uncertain'}}))).course,null);
  const s=recording();s.turns=turns.map((t,i)=>({...t,id:'t'+i,answer:'Recorded response',focus:'Practice'}));s.hasRecording=true;
  const finished=finishSession(s,'finished');
  assert.equal(assessSession(finished).spoken.course,'Spanish 2');assert.equal(assessSession(finished).suggestedCourse,null);
  assert.equal(finished.review.placement,'');assert.match(exportReport(finished),/Independent local speech comparison: Spanish 2/);
  assert.equal(assessSession({...finished,hasRecording:false}).spoken.course,null);
  finished.review.clipChecks={whole:'unclear'};assert.equal(assessSession(finished).spoken.course,null);
  assert.equal(assessSession(finishSession(s,'time-limit')).spoken.course,null);
});

test('speech snapshots cannot turn a typed answer or a skipped response into machine evidence',()=>{
  for(const bad of [speech('','heard'),speech('made up','quiet'),{...speech('hola'),source:'teacher'}])assert.equal(validSpeech(bad),false);
  const s=respond(recording(),{kind:'unknown',speech:speech('Voy a practicar.')});assert.equal(s.turns[0].speech,undefined);
  s.turns[0].speech=speech('Heard');assert.equal(validateSession(s),false);
});

test('six faculty cases use recognized synthetic audio, with supported ranges and abstentions',async()=>{
  const p=makeFacultyPacket();assert.deepEqual(p.cases.map(c=>c.comparison.course),['Spanish 2','Spanish 4–5 review',null,'Spanish 3',null,null]);
  const edition=createHash('sha256').update(JSON.stringify(FACULTY_CASES)).update(JSON.stringify(facultyRecognition));
  for(const c of p.cases){
    const file=await readFile(new URL('..'+c.audio,import.meta.url));assert.ok(file.length>60000);
    edition.update(file);
    assert.equal(facultyRecognition[c.id].length,c.turns.length);
    const source=FACULTY_CASES.find(x=>x.id===c.id);assert.equal(c.context,source.context);
    for(const [i,t] of c.turns.entries())if(t.answer)assert.ok(validSpeech(facultyRecognition[c.id][i]));
  }
  assert.equal(edition.digest('hex'),facultyEdition);assert.ok(p.version.endsWith(facultyEdition.slice(0,16)));
});

test('imported faculty judgments keep scope and provenance and ignore supplied machine proposals',()=>{
  const p=makeFacultyPacket(),row={id:'A',course:'Spanish 3',basis:'Listened to the recording',reason:'I heard a past event.',more:'',savedAt:'2026-12-02T20:00:00Z',localComparison:'Invented override'};
  const file={schema:'habla-faculty-review-v1',packet:p.version,reviews:[row],questions:{upper:'More examples.'}};
  assert.equal(readFacultyExport(file,p).records[0].localComparison,undefined);
  for(const change of [{packet:'old'},{reviews:[row,row]},{reviews:[{...row,id:'Z'}]},{reviews:[{...row,reason:' '}]},{questions:{upper:123}}])
    assert.throws(()=>readFacultyExport({...file,...change},p));
});

test('loopback speech endpoint restricts MIME, origin and size and serves faculty excerpts with byte ranges',async t=>{
  const dataDir=await mkdtemp(path.join(tmpdir(),'habla-speech-test-'));
  const server=createAppServer({dataDir,speech:{status:async()=>({available:true}),transcribe:async body=>{inspectAnswerWav(body);return speech('','quiet');}}});
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  t.after(async()=>{await new Promise(ok=>server.close(ok));await rm(dataDir,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+server.address().port,url=base+'/api/speech/answer',body=await wav(new Float32Array(16000));
  assert.equal((await (await fetch(base+'/api/speech/status')).json()).available,true);
  assert.equal((await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain'},body})).status,415);
  assert.equal((await fetch(url,{method:'POST',headers:{'Content-Type':'audio/wav',Origin:'https://example.org'},body})).status,403);
  assert.equal((await fetch(url,{method:'POST',headers:{'Content-Type':'audio/wav'},body:Buffer.alloc(1_500_000)})).status,413);
  assert.equal((await (await fetch(url,{method:'POST',headers:{'Content-Type':'audio/wav'},body})).json()).status,'quiet');
  for(const item of makeFacultyPacket().cases)assert.equal((await fetch(base+item.audio,{headers:{Range:'bytes=0-4'}})).status,206);
  assert.equal((await fetch(base+'/assets/faculty-case-z-v1.mp3')).status,404);
});

test('expanded spoken cues recognize everyday Spanish, incidental negation and leading prompt echoes while rejecting word salad',()=>{
  const presentTurn=turn('opening','Después de clases escucho rock y nado en la piscina con mi vecino.');
  assert.equal(spokenFollowup(presentTurn).next,'listen-garden');
  const pastTurn=turn('past-event','El viernes salí con mi prima, comimos tacos y vimos una película en el cine.');
  assert.equal(spokenFollowup(pastTurn).next,'opinion');
  const futureTurn=turn('future','El año que viene voy a viajar a Madrid y voy a mejorar mi pronunciación.');
  assert.deepEqual(compareSpokenTurns([presentTurn,pastTurn,futureTurn]).course,'Spanish 2');
  const subjTurn=turn('opinion','Es importante que estudie gramática y que viaje a un país hispanohablante.');
  assert.equal(spokenFollowup(subjTurn).next,'hypothesis');
  const gardenTurn={...turn('listen-garden','En la puerta de la biblioteca, y Luz tiene que llevar una botella de agua, no comida.'),listeningSupport:{completions:1}};
  assert.equal(spokenFollowup(gardenTurn).next,'listen-story');
  const echoed={kind:'recorded',promptId:'past-support',question:'¿Qué hiciste ayer después de las clases?',speech:speech('¿Qué hiciste ayer después de las clases? Ayer fui al parque con mis amigos.')};
  assert.equal(spokenFollowup(echoed).next,'opinion');
  const wordSalad=turn('opinion','Yo que hable amigo español porque libros.');
  assert.equal(spokenFollowup(wordSalad).next,'opinion-support');
  const badPresent=turn('opening','Yo me gusta futbol pero ayer comiendo.');
  assert.equal(spokenFollowup(badPresent).next,'routine-detail');
  const p=makeFacultyPacket(),row={id:'A',course:'Spanish 3',basis:'Listened to the recording',reason:'Clear past narration.',more:'',afterReveal:'Comparison missed my honors note.',savedAt:'2026-12-07T20:00:00Z'};
  assert.equal(readFacultyExport({schema:'habla-faculty-review-v1',packet:p.version,reviews:[row],questions:{}},p).records[0].afterReveal,'Comparison missed my honors note.');
});
