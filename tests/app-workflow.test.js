import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {readyForListeningReply} from '../src/listening.js';
import {unavailableSpeech} from '../src/spoken-evidence.js';
import * as domain from '../src/domain.js';
const source=await readFile(new URL('../src/app.js',import.meta.url),'utf8');
const guardModule=await import('../src/refresh-guard.js').catch(()=>({}));
const extract=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const code=[
 extract('async function saveSession(','function activeReview('),
 extract('async function refreshSessions(','async function loadRecording('),
 extract('async function navigate(','async function startSession('),
 extract('function runConversationClock(','async function startSession('),
 extract('async function startSession(','async function readQuestion('),
 extract('async function readQuestion(','async function sendReply('),
 extract('async function sendReply(','async function completeConversation('),
 extract('async function completeConversation(','function downloadText(')
].join('\n');
function harness({save,list,transcribe}){
 let tick,clock=0,stops=0;
 const state={route:'setup',mode:'practice',selected:'maya',setupName:'Invented QA',setupCoursework:{years:2,priorCourses:'Spanish 2',highestCourse:'Spanish 2',learningSetting:'Classroom',transcriptSummary:'Invented'},setupDisplay:'text',setupMinutes:'3',sessions:[],serviceReady:true,conditions:{},voiceOn:false};
 const media={recording:false,start(){},async stop(){stops++;return null;}};
 const ctx=vm.createContext({...domain,readyForListeningReply,unavailableSpeech,transcribeAnswer:transcribe,AbortController,listeningPlayer:{stop(){}},structuredClone,console,testState:state,testRepo:{save,list},testMedia:media,createRefreshGuard:guardModule.createRefreshGuard,
  recovery:{release:async()=>{}},clearCheckpointTimer:()=>{},checkpointCurrent:async()=>{},scheduleCheckpoint:()=>{},refreshRecoveries:async()=>{},performance:{now:()=>clock},setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{},clearTimeout:()=>{},cancelSpeech:()=>{},releaseMedia:async()=>{},render:()=>{},announce:()=>{},notify:()=>{},speakSpanish:async()=>({spoken:false,reason:'No local voice'}),scenario:()=>({name:'Invented'}),minsec:()=>'',emptyCoursework:()=>({}),$:()=>null,confirm:()=>true,window:{scrollTo(){}}});
 vm.runInContext(`const state=testState,repo=testRepo,media=testMedia;const revisions=new Map(),confirmedSessions=new Map();let saveTail=Promise.resolve(),checkpointTimer;const refreshGuard=createRefreshGuard?.({settle:()=>saveTail,load:()=>repo.list()});${code};globalThis.api={state,saveSession,refreshSessions,navigate,startSession,sendReply,completeConversation,readQuestion};`,ctx);
 return {api:ctx.api,state,media,deadline(){clock=180001;return tick();},stops:()=>stops};
}
const canonical=s=>({...structuredClone(s),revision:(s.revision||0)+1});
test('an observation queued during a final decision preserves the confirmed course and the later edit',async()=>{
 let stored;
 const h=harness({save:async s=>({session:stored=canonical(s)}),list:async()=>[stored]});
 const session=domain.newSession({mode:'demo'});
 await h.api.saveSession(session);
 const decision=structuredClone(session);decision.review.placement='Spanish 2';
 const saving=h.api.saveSession(decision,{decision:true});
 session.review.notes='A later fictional observation.';
 const autosave=h.api.saveSession(session);
 assert.deepEqual(await Promise.all([saving,autosave]),[true,true]);
 assert.equal(stored.review.placement,'Spanish 2');
 assert.equal(stored.review.notes,session.review.notes);
});
test('navigation preserves a failed review draft instead of replacing it with the stored version',async()=>{
 const session=domain.newSession({mode:'practice'});session.complete=true;session.currentPrompt=null;session.review.notes='UNSAVED IMPORTANT NOTE';
 const stored=structuredClone(session);stored.review.notes='';stored.revision=1;
 const h=harness({save:async()=>{throw new Error('Synthetic conflict');},list:async()=>[stored]});h.state.sessions=[session];h.state.route='review';
 assert.equal(await h.api.saveSession(session),false);await h.api.navigate('overview');
 assert.equal(h.state.sessions[0].review.notes,'UNSAVED IMPORTANT NOTE');assert.ok(h.state.storageWarning);
});
test('recording is stopped at the deadline even while an answer save is pending',async()=>{
 let writes=0,resolvePending;const pending=new Promise(resolve=>{resolvePending=resolve;});
 const h=harness({save:async s=>{if(++writes===2)await pending;return {persistent:true,session:canonical(s)};},list:async()=>[]});
 await h.api.startSession();h.state.draft='Respuesta inventada.';const reply=h.api.sendReply('send');
 await Promise.resolve();assert.equal(h.state.busy,true);h.deadline();
 try{assert.equal(h.stops(),1,'capture must stop independently of a slow metadata request');}
 finally{resolvePending();await reply;await new Promise(resolve=>setImmediate(resolve));}
});

test('caption fallback and repeats are preserved in the whole-session conditions',async()=>{
 const h=harness({save:async s=>({persistent:true,session:canonical(s)}),list:async()=>[]});
 h.state.route='conversation';h.state.conditions={promptDisplay:'audio-first',questionTextVisible:false,localAudioPlayed:false,captionsRevealed:false,repeatCount:0};
 h.state.current=domain.newSession({mode:'practice',conditions:h.state.conditions});
 await h.api.readQuestion(true);
 assert.equal(h.state.current.conditions.captionsRevealed,true);assert.equal(h.state.current.conditions.questionTextVisible,true);assert.equal(h.state.current.conditions.repeatCount,1);
});

test('a spoken answer submitted before the deadline survives pending inference and cannot be overwritten by its late transcript',async()=>{
 let saved,release;
 const pending=new Promise(resolve=>{release=resolve;});
 const h=harness({save:async s=>({session:saved=canonical(s)}),list:async()=>[],transcribe:()=>pending});
 await h.api.startSession();
 h.media.recording=true;h.state.current.conditions.responseMode='recording';h.state.conditions.responseMode='recording';
 h.state.answerCapture={finish:async()=>new Blob(),cancel(){}};
 const reply=h.api.sendReply('send');await Promise.resolve();
 assert.equal(h.state.pendingSpeech.session.turns.length,1);
 h.deadline();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.stops(),1);assert.equal(saved.reason,'time-limit');assert.equal(saved.turns.length,1);
 release({source:'local-whisper',version:1,status:'heard',text:'Late transcript.'});await reply;
 assert.equal(h.state.current.turns.length,1);assert.equal(h.state.current.turns[0].speech.status,'unavailable');
 assert.equal(h.state.route,'complete');
});

test('canceling a pending checkpoint allows the next recording draft to schedule again',()=>{
 let scheduled=0,canceled=0;
 const ctx=vm.createContext({state:{journalActive:true},setTimeout:()=>++scheduled,clearTimeout:()=>canceled++,checkpointCurrent:async()=>{}});
 const scheduling=extract('function clearCheckpointTimer(','async function refreshRecoveries(')||extract('function scheduleCheckpoint(','async function refreshRecoveries(');
 vm.runInContext(`let checkpointTimer;${scheduling};scheduleCheckpoint();${source.includes('function clearCheckpointTimer(')?'clearCheckpointTimer();':'clearTimeout(checkpointTimer);'}scheduleCheckpoint();`,ctx);
 assert.equal(canceled,1);assert.equal(scheduled,2);
});

test('finishing recovery saves journaled submitted answers before removing their recovery copy',async()=>{
 const {finishRecoveredSession}=await import('../src/recording-state.js');
 const server={...domain.newSession({mode:'practice',name:'Synthetic failed save'}),revision:1};
 const checkpointSession=domain.respond(server,{kind:'typed',text:'Una respuesta guardada en el diario.',atMs:2000});
 const draft={checkpoint:{session:checkpointSession,baseRevision:1,elapsedMs:3000,draft:'A separate unsubmitted draft'}};
 const progress={id:server.id,attemptId:'test-attempt',persistent:true,lastDurableMs:3000,segments:[{id:'test-clip',chunkCount:1,startOffsetMs:0,endOffsetMs:3000,partial:true}]};
 let saved,removed=false;
 const state={sessions:[server]};
 const ctx=vm.createContext({state,recovery:{get:async()=>draft,retry:async()=>progress,confirmCommitted:async()=>{assert.equal(saved.turns.length,1);removed=true;},release:async()=>{}},repo:{list:async()=>[server]},finishRecoveredSession,revisions:new Map(),saveSession:async s=>{saved=structuredClone(s);return true;},refreshRecoveries:async()=>{},render:()=>{},notify:()=>{},openRecovery:async()=>{}});
 vm.runInContext(`${extract('async function retryRecovered(','async function downloadRecoveryClip(')};globalThis.finish=retryRecovered;`,ctx);
 await ctx.finish(server.id,true);
 assert.equal(saved.turns[0].answer,'Una respuesta guardada en el diario.');assert.equal(saved.recordingRecovery.unsubmittedDraft,draft.checkpoint.draft);assert.equal(removed,true);
});

test('leaving resume setup for recovery closes the preview devices',async()=>{
 let releases=0;const state={route:'resume',cameraReady:true};
 const ctx=vm.createContext({state,recovery:{get:async()=>null},releaseMedia:async()=>{releases++;},refreshRecoveries:async()=>{},render:()=>{},window:{scrollTo(){}}});
 vm.runInContext(`${extract('async function openRecovery(','function renderRecovery(')};globalThis.open=openRecovery;`,ctx);
 await ctx.open('synthetic');assert.equal(releases,1);assert.equal(state.cameraReady,false);assert.equal(state.route,'recovery');
});

test('completed local transcription refunds its wait time without shifting recording chapter timestamps',async()=>{
 let clock=0,saved,tick;
 const state={route:'setup',mode:'practice',selected:'maya',setupName:'Invented QA',setupDisplay:'text',setupMinutes:'3',sessions:[],serviceReady:true,conditions:{},voiceOn:false};
 const media={recording:true,start(){},async stop(){return null;}};
 const ctx=vm.createContext({...domain,readyForListeningReply,unavailableSpeech,AbortController,listeningPlayer:{stop(){}},structuredClone,console,testState:state,
  testRepo:{save:async s=>({session:saved=canonical(s)}),list:async()=>[]},testMedia:media,createRefreshGuard:guardModule.createRefreshGuard,
  transcribeAnswer:async()=>{clock+=10000;return {source:'local-whisper',version:1,status:'heard',text:'Me gusta estudiar en casa.'};},
  recovery:{release:async()=>{}},clearCheckpointTimer:()=>{},checkpointCurrent:async()=>{},scheduleCheckpoint:()=>{},refreshRecoveries:async()=>{},
  performance:{now:()=>clock},setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{},clearTimeout:()=>{},cancelSpeech:()=>{},releaseMedia:async()=>{},
  render:()=>{},announce:()=>{},notify:()=>{},speakSpanish:async()=>({spoken:false}),scenario:()=>({name:'Invented'}),minsec:()=>'',emptyCoursework:()=>({}),$:()=>null,confirm:()=>true,window:{scrollTo(){}}});
 vm.runInContext(`const state=testState,repo=testRepo,media=testMedia;const revisions=new Map(),confirmedSessions=new Map();let saveTail=Promise.resolve(),checkpointTimer;const refreshGuard=createRefreshGuard?.({settle:()=>saveTail,load:()=>repo.list()});${code};globalThis.api={state,startSession,sendReply};`,ctx);
 await ctx.api.startSession();
 state.current.conditions.responseMode='recording';state.conditions.responseMode='recording';
 clock=5000;state.answerCapture={finish:async()=>new Blob(),cancel(){}};
 await ctx.api.sendReply('send');
 assert.equal(state.speechWaitMs,10000);
 assert.equal(state.questionStartedMs,15000);
 clock=185000;tick();
 assert.equal(state.current.complete,false,'refunded transcription wait keeps active conversation time under the 3-minute cap');
 clock=190001;tick();
 assert.equal(state.current.complete,true,'cap still triggers once active time reaches 3 minutes');
});
