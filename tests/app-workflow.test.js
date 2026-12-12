import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {readyForListeningReply} from '../src/listening.js';
import {unavailableSpeech} from '../src/spoken-evidence.js';
import {MAX_SPEECH_WAIT_MS, MAX_PLAYBACK_MS, clockSnapshot, recordingLimitMs} from '../src/recording-time.js';
import {STUDENT_ENTRY,referenceFor} from '../src/student-attempt.js';
import {createVoiceRouting,playStudioClip} from '../src/student-audio.js';
import {createListeningPlayer} from '../src/listening-player.js';
import * as domain from '../src/domain.js';
import {MIN_SPEECH_MS} from '../src/turn-detector.js';
const source=await readFile(new URL('../src/app.js',import.meta.url),'utf8');
const guardModule=await import('../src/refresh-guard.js').catch(()=>({}));
const originalVoice=createVoiceRouting({querySelector:()=>null});
const extract=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const code=[
 extract('async function saveSession(','function activeReview('),
 extract('async function refreshSessions(','async function loadRecording('),
 extract('async function navigate(','async function startSession('),
 extract('function checkpointData(','async function checkpointCurrent('),
 extract('async function startSession(','async function readQuestion('),
 extract('async function readQuestion(','async function sendReply('),
 extract('async function sendReply(','async function completeConversation('),
 extract('async function completeConversation(','function downloadText('),
 extract('function playGreeting(','async function restoreStudentAttempt(')
].join('\n');
function harness({save,list,transcribe,checkpoint=async()=>{},voice=originalVoice,player}){
 let tick,clock=0,stops=0;
 const state={route:'setup',mode:'practice',selected:'maya',setupName:'Invented QA',setupCoursework:{years:2,priorCourses:'Spanish 2',highestCourse:'Spanish 2',learningSetting:'Classroom',transcriptSummary:'Invented'},setupDisplay:'text',setupMinutes:'3',sessions:[],serviceReady:true,conditions:{},voiceOn:false};
 const media={recording:false,start(){},async stop(){stops++;return null;}};
 const ctx=vm.createContext({...domain,MAX_SPEECH_WAIT_MS,MAX_PLAYBACK_MS,clockSnapshot,recordingLimitMs,readyForListeningReply,unavailableSpeech,MIN_SPEECH_MS,guide:{next(){},clear(){},reset(){state.autoCapture=false;}},transcribeAnswer:transcribe,AbortController,listeningPlayer:player??{stop(){}},structuredClone,console,testState:state,testRepo:{save,list},STUDENT_ENTRY,referenceFor,
  voice,playStudioClip,solPlayer:player??{stop(){}},micMeter:{stop(){}},sessionStorage:{setItem(){}},STUDENT_ATTEMPT_KEY:'synthetic',testMedia:media,createRefreshGuard:guardModule.createRefreshGuard,
  recovery:{release:async()=>{}},clearCheckpointTimer:()=>{},checkpointCurrent:checkpoint,scheduleCheckpoint:()=>{},refreshRecoveries:async()=>{},performance:{now:()=>clock},setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{},clearTimeout:()=>{},cancelSpeech:()=>{},releaseMedia:async()=>{},render:()=>{},announce:()=>{},notify:()=>{},speakSpanish:async()=>({spoken:false,reason:'No local voice'}),scenario:()=>({name:'Invented'}),minsec:()=>'',emptyCoursework:()=>({}),$:()=>null,confirm:()=>true,window:{scrollTo(){}}});
 vm.runInContext(`const state=testState,repo=testRepo,media=testMedia;const revisions=new Map(),confirmedSessions=new Map();let saveTail=Promise.resolve(),checkpointTimer;const refreshGuard=createRefreshGuard?.({settle:()=>saveTail,load:()=>repo.list()});${code};globalThis.api={state,refreshGuard,saveSession,refreshSessions,navigate,startSession,sendReply,completeConversation,readQuestion,stopStudioQuestion,playStudentQuestion,handleListening,checkpointData};`,ctx);
 return {api:ctx.api,state,media,deadline(now=180001){clock=now;return tick();},stops:()=>stops};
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
 h.deadline();assert.equal(h.stops(),0,'a pending request receives the same allowance as a completed one');
 h.deadline(204001);await new Promise(resolve=>setImmediate(resolve));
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
 const ctx=vm.createContext({...domain,voice:originalVoice,MAX_SPEECH_WAIT_MS,MAX_PLAYBACK_MS,clockSnapshot,recordingLimitMs,readyForListeningReply,unavailableSpeech,AbortController,listeningPlayer:{stop(){}},structuredClone,console,testState:state,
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

test('retry after a rejected first save cannot leave a phantom pending receipt',async()=>{
 let attempts=0;
 const h=harness({list:async()=>[],save:async s=>{
   if(++attempts===1)throw new Error('Simulated unavailable storage');
   return {session:canonical(s)};
 }});
 h.state.studentSite=true;
 await h.api.startSession();
 assert.equal(h.state.route,'setup');
 assert.equal(h.state.sessions.length,0);
 assert.equal(h.api.refreshGuard.dirty,false);
 await h.api.startSession();
 await h.api.completeConversation();
 assert.equal(h.state.sessions.length,1);
 assert.equal(h.api.refreshGuard.isDirty(h.state.current.id),false);
 assert.equal(h.state.storageWarning,'');
});

test('the last answer stops both devices before a blocked final checkpoint',async()=>{
 let unlock,disposed=false,checkpoints=0;
 const wait=new Promise(resolve=>{unlock=resolve;});
 const h=harness({save:async s=>({session:canonical(s)}),list:async()=>[],
   checkpoint:async()=>{checkpoints++;await wait;throw new Error('Simulated journal interruption');}});
 await h.api.startSession();
 h.state.studentSite=true;h.state.current.conditions.responseMode='recording';
 while(h.state.current.turns.length<6)h.state.current=domain.respond(h.state.current,{kind:'recorded'});
 h.media.recording=true;h.media.dispose=()=>{disposed=true;};
 h.state.journalActive=true;
 const saving=h.api.sendReply('send');
 await Promise.resolve();
 assert.equal(checkpoints,1);
 assert.equal(h.stops(),1);
 assert.equal(disposed,true);
 assert.equal(h.state.route,'saving');
 unlock();await saving;
 assert.equal(h.state.route,'complete');
 assert.equal(h.state.current.turns.length,7);
 assert.match(h.state.current.mediaIssue,/journal interruption/);
});

function localVoiceHarness(){
 const clips=[];
 const player=createListeningPlayer(url=>{
   const clip={url,play(){clips.push(this);},pause(){this.stopped=true;}};
   return clip;
 });
 const voice=createVoiceRouting({querySelector:selector=>selector==='meta[name="habla-voice"]'?{content:'elevenlabs-v1'}:null});
 const h=harness({save:async s=>({session:canonical(s)}),list:async()=>[],voice,player});
 return {...h,clips};
}

test('student audio is explicit and counts repeat and passage playback with the pinned edition',async()=>{
 const {state,api,clips}=localVoiceHarness();
 state.studentSite=true;
 state.setupDisplay='audio-first';
 state.invitedSession=domain.newSession({mode:'practice',conditions:{invited:true}});
 await api.startSession();
 assert.equal(state.current.conditions.voiceEdition,'elevenlabs-v1');
 assert.equal(clips.length,0);
 api.playStudentQuestion();
 assert.equal(clips[0].url,'/assets/local-voice/sol-opening.mp3');
 clips[0].onplaying();clips[0].onended();
 api.playStudentQuestion();
 clips[1].onplaying();clips[1].onended();
 assert.equal(state.current.conditions.repeatCount,1);
 await api.sendReply('unknown');
 assert.equal(state.current.conditions.voiceEdition,'elevenlabs-v1');
 assert.equal(clips.length,2);
 api.handleListening('play-listening');
 assert.equal(clips[2].url,'/assets/local-voice/listening-garden-v1.mp3');
 clips[2].onplaying();
 assert.equal(readyForListeningReply(state.current.currentPrompt),false);
 clips[2].onended();
 assert.equal(readyForListeningReply(state.current.currentPrompt),true);
 assert.equal(state.current.currentPrompt.listeningSupport.completions,1);
});

test('studio stop settles playback and stale audio cannot unlock or expose a question',async()=>{
 const {state,api,clips}=localVoiceHarness();
 await api.startSession();
 assert.equal(clips.length,0);
 const first=api.readQuestion();
 assert.equal(clips[0].url,'/assets/local-voice/sol-opening.mp3');
 clips[0].onplaying();
 const stale=clips[0].onended;
 api.stopStudioQuestion();
 const second=api.readQuestion(true);
 await first;
 assert.equal(clips[0].stopped,true);
 stale();
 assert.equal(state.speaking,true);
 assert.equal(state.current.conditions.localAudioPlayed,false);
 assert.equal(state.current.conditions.captionsRevealed,false);
 clips[1].onplaying();clips[1].onended();
 await second;
 assert.equal(state.speaking,false);
 assert.equal(state.current.conditions.localAudioPlayed,true);
 const failed=api.readQuestion();
 clips[2].onerror();
 await failed;
 assert.equal(state.current.conditions.captionsRevealed,true);
 const leaving=api.readQuestion();
 await api.completeConversation();
 await leaving;
 assert.equal(clips[3].stopped,true);
 assert.equal(state.route,'complete');
});

test('an unversioned saved interview keeps original questions even on a local voice page',async()=>{
 const {state,api,clips}=localVoiceHarness();
 state.current=domain.newSession({mode:'practice',conditions:{responseMode:'recording'}});
 state.conditions=structuredClone(state.current.conditions);
 state.route='conversation';
 state.studentSite=true;
 api.playStudentQuestion();
 assert.equal(clips[0].url,'/assets/sol-opening-v1.mp3');
 clips[0].onplaying();clips[0].onended();
 await api.sendReply('unknown');
 api.handleListening('play-listening');
 assert.equal(clips[1].url,'/assets/listening-garden-v1.mp3');
});

test('a resumed greeting uses the checkpoint voice and stops before recording can begin',async()=>{
 const voice=createVoiceRouting({querySelector:selector=>selector==='meta[name="habla-voice"]'?{content:'elevenlabs-v1'}:null});
 const button={isConnected:true,querySelector(){return null;},setAttribute(){}};
 const clips=[];
 const solPlayer=createListeningPlayer(url=>({url,play(){clips.push(this);},pause(){this.stopped=true;}}));
 const state={studentSite:true,route:'setup',cameraReady:true};
 const ctx=vm.createContext({state,voice,solPlayer,$:selector=>selector==='#record-consent'?{checked:true}:button,
   micMeter:{stop(){}},recovery:{get:async()=>{throw Error('Server offline');},release:async()=>{}},
   releaseMedia:async()=>{},openRecovery:async()=>{},notify:()=>{}});
 vm.runInContext(`${extract('function playGreeting(','function playStudentQuestion(')}
   ${extract('async function resumeConversation(','async function pauseCapture(')}
   globalThis.api={playGreeting,resumeConversation};`,ctx);
 ctx.api.playGreeting();
 assert.equal(clips[0].url,'/assets/local-voice/sol-greeting.mp3');
 clips[0].onplaying();clips[0].onended();
 state.route='resume';
 state.recoveryDraft={checkpoint:{session:{conditions:{}}}};
 ctx.api.playGreeting();
 assert.equal(clips[1].url,'/assets/sol-greeting-v1.mp3');
 const resuming=ctx.api.resumeConversation();
 assert.equal(clips[1].stopped,true);
 await resuming;
});

test('the response deadline preserves an automatic turn in progress, never a quiet or explicitly ended answer', async () => {
  for (const [speechMs,reason,count] of [[1350,'time-limit',1],[0,'time-limit',0],[280,'time-limit',0],[1500,'ended',0]]) {
    const h=harness({save:async s=>({session:canonical(s)}),list:async()=>[]});
    await h.api.startSession();
    Object.assign(h.state,{studentSite:true,guided:true,handsFree:true,autoCapture:true,playbackOffset:0,
      turnPhase:'pause',answerCapture:{speechMs,cancel(){}},turnCountdown:2});
    h.state.current.conditions.interviewFlow='guided-v1';
    h.state.current.conditions.responseMode='recording';
    if(reason==='time-limit')h.deadline(180000);
    else await h.api.completeConversation(reason);
    assert.equal(h.stops(),1,'the recorder stops immediately');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(h.state.current.turns.length,count);
    if(count){
      const turn=h.state.current.turns[0];
      assert.equal(turn.timing.atDeadline,true);
      assert.equal(turn.timing.speechMs,speechMs);
      assert.equal(turn.speech.status,'unavailable');
      assert.equal(turn.observation.source,'unassessed');
      assert.equal(turn.endedAtMs,180000);
    }
  }
});

test('the checkpoint preserves actual listening beyond its allowance and never assigns processing to the next response',async()=>{
  const h=harness({save:async s=>({session:canonical(s)}),list:async()=>[]});
  await h.api.startSession();
  Object.assign(h.state,{studentSite:true,guided:true,playbackOffset:162000,questionStartedMs:161000});
  h.state.conditions.playbackAtStart=151000;
  h.state.current.conditions.interviewFlow='guided-v1';
  h.state.current.conditions.responseMode='recording';
  h.media.recording=true;
  h.deadline(180000);
  await h.api.sendReply('send');
  const turn=h.state.current.turns[0];
  assert.equal(turn.timing.playbackMs,11000);
  assert.equal(turn.timing.responseMs,8000);
  h.state.pendingSpeech={session:h.state.current,atMs:180000,conditions:h.state.conditions};
  const cp=h.api.checkpointData(187000);
  assert.equal(cp.playbackMs,150000);
  assert.equal(cp.conditions.listenedMs,162000);
  assert.equal(cp.speechWaitMs,7000);
  assert.equal(cp.questionStartedMs,187000);
});
