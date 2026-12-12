import {COURSES,SCENARIOS,newSession,getResponseOptions,respond,finishSession,assessSession,makeDemoSession,exportReport,normalizeSession,canonicalCourse,getDecisionIssues,CRITERIA_FIELDS,PLACEMENT_CRITERIA,earlyFinishNote,reportedCoursework} from './domain.js';
import {createRepository} from './storage.js';
import {createServerRepository} from './server-repository.js';
import {createDeviceRepository} from './device-repository.js';
import {createMediaController,speakSpanish,cancelSpeech} from './media.js';
import {BENCHMARK_SUITE,evaluateSuite,makeBenchmarkSession,formatEvaluationReport} from './evaluation.js';
import {evaluationView} from './evaluation-view.js';
import {createRecordingRecovery} from './recording-recovery.js';
import {createRecoveryRepository} from './recovery-repository.js';
import {recoveryView,resumeView} from './recovery-view.js';
import {recoveryResumeIssue,withRecordingMetadata,finishRecoveredSession,locateRecordingSegment} from './recording-state.js';
import {createRefreshGuard} from './refresh-guard.js';
import {migrateBrowserSessions} from './migration.js';
import {getWrittenTask} from './written.js';
import {recordingReviewStatus} from './oral-review.js';
import {intakeView, skillReview, offeringReview, clipReviewControls} from './placement-view.js';

import {createListeningPlayer} from './listening-player.js';
import {LISTENING_ACTIVITIES,listeningAudioUrl,listeningConditions,readyForListeningReply} from './listening.js';
import {learnerListening,facultyListening,listeningGuide,gardenVoiceComparison,playbackLabel} from './listening-view.js';
import {startAnswerCapture,transcribeAnswer} from './answer-capture.js';
import {unavailableSpeech} from './spoken-evidence.js';
import {spokenReview} from './spoken-view.js';
import {buildInterviewArchive,canExportInterview} from './interview-export.js';
import {studentShell,studentProgress,studentWelcome,updateGuidePicker,studentAbout,studentDeviceCheck,studentConversation,updateStudentConversation,updateStudentThanks,studentSaving,studentComplete,studentRecovery,studentInvitationUnavailable} from './student-view.js';
import {REPORT_DRAFT_KEY,readReport,validReport,startsInSpanish1,reportLines} from './student-report.js';
import {STUDENT_ENTRY,STUDENT_ATTEMPT_KEY,isStudentId,referenceFor,studentRecoveryNeeded,studentQuestionKey,toggleStudentTranscript} from './student-attempt.js';
import {createMicMeter,createGuideAudio} from './student-audio.js';
import {GUIDE_CHOICE_KEY,callBeats,chosenGuideId,createCallPacer,createGuideMounts,restingGuideState,studentGuide,studentGuideId} from './student-call.js';
import {guideClip} from './guides/guide.js';

const query=new URLSearchParams(location.search);
const studentSite=!['/case-h-language-placement/studio','/case-h-language-placement/studio/'].includes(location.pathname) && !['studio','listening','huerto'].includes(query.get('view'));
// The student site reuses one audio element for the guide's lines and one for the passages,
// so the guide can ask each question out loud after the Start conversation tap.
const guideAudio=studentSite?createGuideAudio():null, passageAudio=studentSite?createGuideAudio():null;
const listeningPlayer=createListeningPlayer(passageAudio?.createAudio);
const solPlayer=createListeningPlayer(guideAudio?.createAudio);
// Live guides in the page (welcome, device check, the call, the finish screen, the studio).
const guideMounts=createGuideMounts();
const callPacer=createCallPacer();
// While set, the call's guide is in a moment of its own (a kind smile, a thinking beat).
let guideCue=null;
const micMeter=createMicMeter();
const $=selector=>document.querySelector(selector);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  stop:'<rect x="6" y="6" width="12" height="12" rx="2"/>',
  chat:'<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z"/><path d="M8 9h8M8 13h5"/>',
  home:'<path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-8h6v8"/>',
  review:'<path d="M8 4H5v17h14V4h-3M8 2h8v5H8Z"/><path d="m8 13 2 2 5-5M8 18h7"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
  play:'<path d="m8 4 12 8-12 8Z"/>',
  mic:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/>',
  camera:'<rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 9 6-4v14l-6-4"/>',
  sound:'<path d="m3 9 5 0 5-5v16l-5-5H3ZM17 8a7 7 0 0 1 0 8m3-11a11 11 0 0 1 0 14"/>',
  check:'<path d="m5 12 4 4L20 5"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  local:'<rect x="3" y="3" width="18" height="14" rx="2"/><path d="M12 17v4M8 21h8"/>',
  repeat:'<path d="M20 8a8 8 0 1 0 0 8M20 3v5h-5"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
};
const icon=(name,cls='')=>`<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]||icons.chat}</svg>`;

const publicDemo=document.querySelector('meta[name="placement-storage"]')?.content==='browser';
const repo=publicDemo?createDeviceRepository({student:studentSite}):createServerRepository({student:studentSite});
const browserRepo=createRepository({scope:'/',normalize:normalizeSession});
const recordingService=publicDemo?repo:createRecoveryRepository();
if(studentSite)recordingService.getSession=id=>repo.getStudentAttempt(id);
const selectedClips=new Map();
let recordingLoadVersion=0;
const recordingManifests=new Map();
const sampleCoursework={
  maya:{years:1,priorCourses:'Introductory Spanish, one school year',highestCourse:'Spanish 1',learningSetting:'Classroom',transcriptSummary:'Invented summary: introductory course completed; teacher should check consistency of present-tense use.'},
  leo:{years:2,priorCourses:'Spanish 1 and Spanish 2',highestCourse:'Spanish 2',learningSetting:'Classroom',transcriptSummary:'Invented summary: two completed courses; course names alone do not establish readiness.'},
  ines:{years:4,priorCourses:'Spanish 1–3 plus Spanish spoken at home',highestCourse:'Spanish 3',learningSetting:'Classroom and home',transcriptSummary:'Invented summary: review reading and writing separately before considering advanced coursework.'}
};
const emptyCoursework=()=>({years:null,priorCourses:'',highestCourse:'',learningSetting:'',transcriptSummary:''});
const state={route:'overview',selected:'maya',mode:'demo',sessions:[],current:null,reviewId:null,draft:'',sampleId:null,busy:false,speaking:false,voiceOn:false,storageWarning:'',recordingWarning:'',finishing:false,starting:false,setupName:null,setupMinutes:'4',setupDisplay:'text',conditions:{},mediaError:'',cameraReady:false,questionStartedMs:0,started:0,timer:null,queueSearch:'',queueFilter:'all',studentEntry:false,intakeRegistered:true,legacyCount:0,serviceReady:false,recoveries:[],recoveryId:null,recoveryDraft:null,recordingProgress:null,journalActive:false,recoveryBusy:false,pausing:false,evaluationRun:null};
const revisions=new Map();
state.studentSite=studentSite;
state.publicDemo=publicDemo;
if(!studentSite)document.documentElement.classList.add('studio-site');
if(studentSite){
  const page=document.documentElement;
  page.classList.add('student-placement');
  document.addEventListener('pointerdown',()=>{page.dataset.pressInput='pointer';},true);
  document.addEventListener('keydown',()=>{delete page.dataset.pressInput;},true);
}
state.invitationId=studentSite && query.has('invitation') ? query.get('invitation') : null;
state.guideId=studentGuideId((()=>{try{return sessionStorage.getItem(GUIDE_CHOICE_KEY);}catch{return null;}})());
state.studentConsent=false;
// "About you" answers wait in this tab until the attempt starts (see student-report.js).
state.aboutDraft=(()=>{try{const draft=JSON.parse(sessionStorage.getItem(REPORT_DRAFT_KEY)||'null');return draft&&typeof draft==='object'&&!Array.isArray(draft)?draft:{};}catch{return {};}})();
state.studentReport=readReport(state.aboutDraft).report;state.aboutMissing=[];state.aboutNote=false;
const confirmedSessions=new Map();
let saveTail=Promise.resolve();
const refreshGuard=createRefreshGuard({settle:()=>saveTail.catch(()=>{}),load:()=>repo.list()});
const recovery=createRecordingRecovery({service:recordingService,scope:'/',onProgress:progress=>{state.recordingProgress=progress;updateRecordingStatus();},onError:error=>{state.recordingWarning=error.message;if(error.fatal&&state.journalActive&&!state.finishing&&!state.pausing)pauseCapture(error.message).catch(e=>notify(e.message));else updateRecordingStatus();}});
const mediaCallbacks={onChunk:chunk=>state.journalActive?recovery.onChunk(chunk):Promise.resolve(),onError:error=>{state.mediaError=error.message;notify(error.message);if(state.current)state.current.mediaIssue=error.message;if(state.journalActive&&!state.finishing&&!state.pausing)pauseCapture(error.message).catch(e=>notify(e.message));},onState:status=>{if(status.state==='error')state.cameraReady=false;}};
let media=createMediaController(mediaCallbacks);
async function releaseMedia(){
 cancelLocalAnswer();micMeter.stop();
 const previous=media;media=createMediaController(mediaCallbacks);
 await previous.dispose();
}
let toastTimer,objectUrl,checkpointTimer;
function notify(message){$('#toast').hidden=false;$('#toast').textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('#toast').hidden=true;},6000);}
function announce(message){$('#announcer').textContent=message;}
const minsec=ms=>`${Math.floor((ms||0)/60000)}:${String(Math.floor((ms||0)/1000)%60).padStart(2,'0')}`;
const initials=name=>String(name||'Learner').split(' ').map(x=>x[0]).slice(0,2).join('');
const scenario=id=>SCENARIOS.find(s=>s.id===id)||SCENARIOS[0];
function statusLabel(s) {
  if(s.conditions?.invited && !s.conditions.studentStarted && !s.complete)return 'Invitation ready';
  if (s.review?.placement) return getDecisionIssues(s,s.review.placement).length ? 'Decision needs review' : 'Decision saved';
  return recordingReviewStatus(s);
}
// Status words carry the meaning; the kind only picks the square marker beside them.
function statusKind(s){return {'Decision saved':'ok','Decision needs review':'warn','Invitation ready':'info'}[statusLabel(s)]||'open';}
function sessionLabel(s){
  if(s.conditions?.entry===STUDENT_ENTRY)return 'Student placement';
  return s.mode==='demo'?'Guided demonstration':'Local practice';
}
// The studio's conversation guide. Sol's live artwork mounts into [data-guide-slot] after each
// render (see createGuideMounts); the guide talks while the studio reads a question aloud.
function avatar(size='large'){return `<div class="guide-slot guide-slot--${size}" data-guide-slot data-guide="sol" data-guide-state="${state.speaking?'speaking':'idle'}"></div>`;}
function navButton(route,name){return `<button class="nav-item ${state.route===route?'active':''}" data-action="nav" aria-label="${esc(name)}" data-route="${route}" ${state.route===route?'aria-current="page"':''}><span>${name}</span>${route==='review'?`<span class="nav-count">${state.sessions.length}</span>`:''}</button>`;}
// Top of every page: a thin crimson band, then the school's name in the serif and the department beside it.
function pageHeader(aside=''){return `<div class="pf-band" aria-hidden="true"></div><header class="pf-header studio-header"><a class="pf-wordmark" href="/case-h-language-placement/studio" data-action="nav" data-route="overview"><span class="pf-wordmark-name">Pomfret</span><span class="pf-wordmark-unit">World Languages · Spanish Placement</span></a>${aside}</header>`;}
function optionList(options,value,blank){return `${blank!==undefined?`<option value="">${esc(blank)}</option>`:''}${options.map(o=>{const v=typeof o==='string'?o:o.value;const label=typeof o==='string'?o:o.label;return `<option value="${esc(v)}" ${String(value??'')===String(v)?'selected':''}>${esc(label)}</option>`;}).join('')}`;}
function shell(content){
  if(state.studentSite){
    const previous=state.lastStudentRoute, changed=state.route!==previous;
    if(!$('#student-content'))$('#app').innerHTML=studentShell();
    const host=$('#student-content');
    if(changed){
      document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
      $('.placement-progress ol').innerHTML=studentProgress(state.route,icon);
      if(state.route!=='conversation'){callPacer.cancel();guideCue=null;}
    }
    const focused=document.activeElement;
    if(state.route!=='conversation' || changed)host.innerHTML=content;
    guideMounts.sync();
    let nextQuestion=false;
    if(state.route==='conversation'&&state.current.complete){
      // The kind early finish: the guide says thanks before the finish screen.
      syncCallGuide();updateStudentThanks($('.student-interview'));
    }else if(state.route==='conversation'){
      const playing=state.current.currentPrompt.listening?listeningPlayer.active:solPlayer.active;
      nextQuestion=updateStudentConversation($('.student-interview'),state,{icon,minsec,playing,guideState:syncCallGuide(),chosen:chosenGuideId(state)});
      updateRecordingStatus();
    }
    const video=$('#camera-preview');
    if(video && media.stream && video.srcObject!==media.stream){
      video.srcObject=media.stream;video.play().catch(()=>{});
    }
    if(['setup','resume'].includes(state.route))micMeter.attach(media.stream,$('#student-mic-meter'),$('#mic-feedback'));
    else micMeter.stop();
    if(!$('dialog[open]')){
      if(changed && previous){$('#main').focus({preventScroll:true});window.scrollTo(0,0);}
      else if(nextQuestion && !changed){const title=$('#student-prompt-title');if(showQuestion())title.focus({preventScroll:true});else title.focus();}
      else if(!changed && focused && !focused.isConnected){
        const replacement=focused.id?document.getElementById(focused.id):focused.dataset.action&&host.querySelector(`[data-action="${CSS.escape(focused.dataset.action)}"]`);
        replacement?.focus({preventScroll:true});
      }
    }
    state.lastStudentRoute=state.route;
    return;
  }
  const student=state.studentEntry && ['intake','setup','conversation','saving','complete','recovery','resume'].includes(state.route);
  if(student){
    $('#app').innerHTML=`<div class="student-preview">${pageHeader(state.standaloneEntry?'':'<button class="button secondary" data-action="nav" data-route="overview">Exit student preview</button>')}<main id="main" tabindex="-1">${state.storageWarning||state.recordingWarning?`<div role="status" class="notice warn">${esc([state.storageWarning,state.recordingWarning].filter(Boolean).join(' '))}</div>`:''}${content}</main><footer class="pf-footer page-footer"><span>Built by the Civic AI Club</span></footer></div>`;
  } else $('#app').innerHTML=`${pageHeader(`<span class="pf-header-aside demo-tag">${publicDemo?'Public demo · fictional learners':'Local prototype · invented learners'}</span>`)}<div class="studio-frame"><aside class="sidebar pf-on-dark"><span class="sidebar-title">Placement studio</span><nav aria-label="Main navigation">${navButton('overview','Studio')}${navButton('setup','Conversation')}${navButton('review','Teacher review')}${navButton('guide','Placement guide')}${navButton('evaluation','Evaluation lab')}</nav><div class="sidebar-bottom">${navButton('about','About this prototype')}<div class="local-note"><span>${publicDemo?'Saved in this browser':'Saved on this computer'}<small>${publicDemo?'Public practice demo':'Local prototype · API later'}</small></span></div></div></aside><div class="workspace"><main id="main" tabindex="-1">${state.storageWarning||state.recordingWarning?`<div class="notice warn" role="status"><span>${esc([state.storageWarning,state.recordingWarning].filter(Boolean).join(' '))}</span></div>`:''}${content}</main><footer class="pf-footer page-footer"><span>Built by the Civic AI Club</span><span>Final placement belongs to the teacher.</span></footer></div></div>`;
  guideMounts.sync();
  if(media.stream){const video=$('#camera-preview');if(video){video.srcObject=media.stream;video.play().catch(()=>{});}}
}
// ---- The student's call with the guide ----
function callGuide(){return guideMounts.get($('.call-guide'));}
// A new question on a phone, where the answer block is docked to the bottom of the screen
// (student.css): keep the guide and the question in view without a big jump. Scrolls only when
// needed: back up to the guide if the student scrolled past it, or down far enough to show Play
// and Read above the dock (with room for their labels and the dock to grow once the audio
// starts), never past the top of the guide. Returns false on a larger screen, where focusing the
// question's title is enough.
function showQuestion(){
  const grid=$('.call-grid'),actions=$('.student-play-actions'),dock=$('.student-answer');
  if(!grid||!actions||!dock||getComputedStyle(dock).position!=='fixed')return false;
  const top=grid.getBoundingClientRect().top,hidden=actions.getBoundingClientRect().bottom+32-dock.getBoundingClientRect().top;
  const by=top<0?top:hidden>0?Math.min(hidden,top):0;
  if(by)window.scrollBy(0,by);
  return true;
}
// Puts the call's guide in the state that fits what is happening, unless it is in a moment
// of its own (asking a question, a kind smile, a thinking beat). Returns the state shown.
function syncCallGuide(){
  const guide=callGuide();
  if(solPlayer.active)return 'speaking';
  if(guideCue)return guide?.state||guideCue;
  const target=restingGuideState({passagePlaying:listeningPlayer.active,busy:Boolean(state.replying||state.speechRequest)});
  if(guide&&guide.state!==target)guide.setState(target);
  return target;
}
function stopCallBeats(){callPacer.cancel();guideCue=null;}
// The guide asks the current question out loud by itself: right after Start conversation, and
// after each answer following a short beat. It never repeats a question the student has heard,
// and never plays over an answer. A browser that keeps the sound off leaves the Play button.
function askAloud({first=false,unfamiliar=false}={}){
  stopCallBeats();
  if(!state.studentSite||state.route!=='conversation'||!state.current?.currentPrompt||state.current.complete)return;
  const key=studentQuestionKey(state.current);
  guideCue='beat';
  callPacer.start(callBeats({first,unfamiliar}),{
    onState:name=>{const guide=callGuide();if(guide&&!solPlayer.active)guide.setState(name);render();},
    onAsk:()=>{
      guideCue=null;
      const session=state.current,prompt=session?.currentPrompt;
      const ready=state.route==='conversation'&&prompt&&studentQuestionKey(session)===key&&!state.answerCapture&&!state.busy&&!state.finishing&&!state.pausing&&!solPlayer.active&&!listeningPlayer.active;
      if(ready&&prompt.listening&&prompt.listeningSupport.starts===0)handleListening('play-listening',{auto:true});
      else if(ready&&!prompt.listening&&!state.conditions.localAudioPlayed)playStudentQuestion({auto:true});
      else render();
    }
  });
  render();
}
function render(){
  if(state.route!=='review'&&objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}
  if(state.studentSite){
    let content;
    switch(state.route){
      case 'about': content=studentAbout(icon,{draft:state.aboutDraft,missing:state.aboutMissing,note:state.aboutNote});break;
      case 'setup': case 'resume': content=studentDeviceCheck(state,icon,state.route==='resume',chosenGuideId(state));break;
      case 'conversation': if(state.lastStudentRoute!=='conversation')content=studentConversation(publicDemo,chosenGuideId(state));break;
      case 'saving': content=studentSaving();break;
      case 'complete': content=studentComplete(state,icon,!state.storageWarning && confirmedSessions.get(state.current.id)?.complete,studentRecoveryNeeded(state.current,state.recoveries.find(d=>d.id===state.current.id)),chosenGuideId(state));break;
      case 'recovery': content=studentRecovery(state,icon,minsec);break;
      case 'invitation-unavailable': content=studentInvitationUnavailable(state.invitationMessage);break;
      default: content=studentWelcome(icon,state.invitedSession,publicDemo,chosenGuideId(state));
    }
    return shell(content);
  }
  const views={intake:()=>shell(intakeView(state.intakeRegistered)),overview:renderOverview,setup:renderSetup,conversation:renderConversation,complete:renderComplete,saving:renderSaving,review:renderReview,guide:renderGuide,huerto:()=>shell(gardenVoiceComparison(esc)),evaluation:renderEvaluation,recovery:renderRecovery,resume:renderResume,about:renderAbout};
  (views[state.route]||renderOverview)();
}
// reported: the fields that hold only the student's About you answers. Each one is marked
// "Reported by the student" right under the field until a teacher edits it (see teacherEdited).
// The mark sits inside the <label>, so a screen reader reads it with the field's name.
function courseworkForm(cw,reported=[]){
  const attr=key=>`data-review-coursework="${key}"`;
  const mark=key=>reported.includes(key)?'<span class="reported-tag">Reported by the student</span>':'';
  return `<div class="coursework-grid"><label>Years studying Spanish<input type="number" min="0" max="20" step="0.5" ${attr('years')} value="${cw.years??''}" placeholder="Unknown">${mark('years')}</label><label>Highest prior course<select ${attr('highestCourse')}>${optionList(COURSES,cw.highestCourse,'Unknown / other curriculum')}</select>${mark('highestCourse')}</label></div><label>Previous Spanish courses<input ${attr('priorCourses')} maxlength="600" value="${esc(cw.priorCourses)}" placeholder="Invented example: Spanish 1 and Spanish 2">${mark('priorCourses')}</label><label>Learning setting<select ${attr('learningSetting')}>${optionList(['Classroom','Home / heritage language','Classroom and home','Self-study','Other'],cw.learningSetting,'Not recorded')}</select>${mark('learningSetting')}</label><label>Transcript / coursework summary<textarea rows="3" ${attr('transcriptSummary')} maxlength="2000" placeholder="Use an invented summary of prior courses and relevant evidence. No transcript upload is needed.">${esc(cw.transcriptSummary)}</textarea>${mark('transcriptSummary')}</label><p class="field-help">Course names differ between schools. Years and course history provide context; they do not set a placement.</p>`;
}
function renderOverview(){
  const chosen=scenario(state.selected);
  shell(`${recoveryBanner()}<div class="page-heading"><div><h1>Spanish placement studio</h1><p>Conversation, coursework, and evidence for a teacher’s decision.</p></div><a class="button secondary" href="/">Open student placement ${icon('arrow')}</a></div>
    <div class="studio-grid"><section class="conversation-preview"><div class="preview-heading"><h2>Every learner has<br>a different starting point.</h2><p>Let the conversation help you find it.</p></div><div class="avatar-scene">${avatar()}<div class="sol-name">Sol <span>Conversation guide</span></div><div class="speech-preview" lang="es">“Cuéntame un poco de ti.<br>¿Qué te gusta hacer?”</div></div><div class="preview-foot">${icon('sound')}<span>Spanish conversation · up to 4 minutes</span></div></section>
    <section class="learner-picker"><h2>Meet a sample learner</h2><p>Choose an invented profile to explore the conversation.</p><div class="learner-options" role="group" aria-label="Sample learner">${SCENARIOS.map((s,i)=>`<button class="learner-option ${s.id===state.selected?'selected':''}" data-action="choose" data-id="${esc(s.id)}" aria-pressed="${s.id===state.selected}"><span class="person person-${i}">${esc(initials(s.name))}</span><span class="learner-copy"><strong>${esc(s.name)}</strong><small>${esc(s.description)}</small></span><span class="choice-dot">${s.id===state.selected?icon('check'):''}</span></button>`).join('')}</div><button class="button primary wide" data-action="begin-demo">Try ${esc(chosen.name.split(' ')[0])}’s conversation ${icon('arrow')}</button><button class="text-button practice-link" data-action="practice-setup">${icon('mic')}Record a practice conversation</button><p class="fineprint">Guided replies follow authored branches. Recorded practice can use offline Spanish recognition.</p></section></div>
    <section class="staff-invites"><details><summary>Create a student invitation</summary>
      <p>${publicDemo?'Use an invented learner. This practice invitation works in another tab of this browser. Share the main website address for a walkthrough on another device.':'Use an invented learner for this local walkthrough. The link opens their placement test on this computer and connects the recording to the coursework you enter here.'}</p>
      <form id="invite-form"><label for="invite-name">Learner name</label><input id="invite-name" required maxlength="60" autocomplete="off">
      <label for="invite-courses">Previous Spanish courses (optional)</label><input id="invite-courses" maxlength="600" autocomplete="off">
      <button class="button primary" type="submit">Create placement link</button></form></details></section>
    <section class="recent-section"><div class="section-heading"><div><h2>From conversation to decision</h2><p><a href="/case-h-language-placement/faculty-review.html">Open six fictional interviews for faculty review</a> or choose a saved session below.</p></div><button class="text-button" data-action="nav" data-route="review">View all sessions ${icon('arrow')}</button></div><div class="session-table-wrap"><table class="session-table"><thead><tr><th>Learner</th><th>Evidence</th><th>Review status</th><th><span class="sr-only">Open</span></th></tr></thead><tbody>${state.sessions.slice(0,3).map(s=>`<tr><td><span class="table-name">${esc(s.learner.name)}</span><small>${sessionLabel(s)}</small></td><td>${s.turns.length} conversation turns<span class="table-sub">${esc(assessSession(s).label)}</span></td><td><span class="pf-status pf-status--${statusKind(s)}">${statusLabel(s)}</span></td><td><button class="icon-button" data-action="open-review" data-id="${esc(s.id)}" aria-label="Review ${esc(s.learner.name)}">${icon('arrow')}</button></td></tr>`).join('')||'<tr><td colspan="4">No sessions yet. Start a conversation above.</td></tr>'}</tbody></table></div></section>`);
}

function renderSetup(){
  const chosen=scenario(state.selected);
  shell(`<div class="page-heading"><div><h1>Before the conversation</h1><p>Try a short Spanish conversation with Sol.</p></div></div><div class="setup-grid"><section class="surface setup-form"><fieldset class="mode-field"><legend>Conversation mode</legend><div class="mode-options"><button data-action="set-mode" data-mode="demo" class="mode-option ${state.mode==='demo'?'selected':''}">${icon('play')}<strong>Guided example</strong><span>Authored replies and visible branches.</span></button><button data-action="set-mode" data-mode="practice" class="mode-option ${state.mode==='practice'?'selected':''}">${icon('mic')}<strong>Local practice</strong><span>Record an adult practice conversation.</span></button></div></fieldset><label class="field-label" for="learner-name">Invented display name</label><input id="learner-name" maxlength="60" value="${esc(state.setupName??(state.mode==='demo'?chosen.name:'Practice learner'))}" autocomplete="off">${state.mode==='demo'?`<label class="field-label spaced" for="profile">Example profile</label><select id="profile">${SCENARIOS.map(s=>`<option value="${esc(s.id)}" ${s.id===state.selected?'selected':''}>${esc(s.name)}</option>`).join('')}</select><div class="notice">Choose different sample replies to change the path. The replies simulate the spoken exchange.</div>`:''}<fieldset class="plain-fieldset"><legend>Conversation conditions</legend><div class="coursework-grid"><label>Conversation limit<select id="duration">${optionList([{value:'3',label:'Up to 3 minutes'},{value:'4',label:'Up to 4 minutes'}],state.setupMinutes)}</select></label><label>Question presentation<select id="prompt-display">${optionList([{value:'text',label:'Question text visible'},{value:'audio-first',label:'Listen first · text available'}],state.setupDisplay)}</select></label></div><p class="field-help">Listen first uses an installed local Spanish voice. Showing the text or an audio fallback is recorded for review.</p></fieldset>${state.mode==='practice'?`<div class="device-area"><div class="camera-check"><video id="camera-preview" muted playsinline autoplay></video>${!state.cameraReady?`<div class="camera-empty">${icon('camera')}<span>Camera is off</span></div>`:''}</div><div class="device-actions"><button class="button secondary" data-action="enable-media">${icon('camera')}${state.cameraReady?'Restart devices':'Enable camera & microphone'}</button><span>${state.cameraReady?'Devices connected. Recording starts when you begin.':state.studentEntry?'Connect both devices for adult recording, or choose the guided example.':'You can also rehearse the controls with text.'}</span></div></div>${state.mediaError?`<div class="notice warn">${esc(state.mediaError)} Choose the guided example to continue without devices.</div>`:''}<label class="check-label"><input type="checkbox" id="record-consent"><span>I am a consenting adult trying this prototype. Clips save on this computer. ${publicDemo?'Record a fictional response for review on this device.':'Marked answers can be transcribed and used for local follow-up questions.'} Recovery can retain a partial capture.</span></label><p class="fineprint">${publicDemo?'The practice queue is private to this browser.':'The local teacher queue is shared by browsers on this computer.'} There is no school login. Use invented profiles and demonstration content.</p>`:''}<div class="setup-actions"><button class="button primary" data-action="begin-session" ${state.studentEntry&&state.mode==='practice'&&!state.cameraReady?'disabled':''}>${state.mode==='demo'?'Begin example':state.cameraReady?'Begin recording':state.studentEntry?'Begin adult recording':'Start text rehearsal'} ${icon('arrow')}</button><button class="text-button" data-action="nav" data-route="${state.studentEntry?'intake':'overview'}">${state.studentEntry?'Back to invitation':'Back to studio'}</button></div></section><aside class="setup-guide"><h2>How spoken placement works</h2><ol class="process-list"><li><span>1</span><div><h3>Open the invitation</h3><p>New students receive the activity through their completed Sundial registration forms.</p></div></li><li><span>2</span><div><h3>Talk with Sol</h3><p>Answer out loud. Ask to hear a question again, or say you have not learned it yet.</p></div></li><li><span>3</span><div><h3>Faculty review</h3><p>A Spanish teacher reviews the recording, considers previous courses, and makes the placement.</p></div></li></ol>${state.studentEntry?'':`<button class="text-button" data-action="nav" data-route="guide">Read Pablo’s placement guide ${icon('arrow')}</button>`}</aside></div>`);
}
function renderConversation(){
  const s=state.current;if(!s)return renderOverview();
  const prompt=s.currentPrompt;if(!prompt){state.route='complete';return renderComplete();}
  const options=s.mode==='demo'?getResponseOptions(s):[];
  const showDraft=s.conditions?.responseMode!=='recording' && !state.studentEntry;
  const elapsed=performance.now()-state.started;
  const showText=state.conditions.promptDisplay!=='audio-first'||state.conditions.captionsRevealed;
  const canTranscribe=s.conditions.responseMode==='recording' && state.localSpeechAvailable;
  const answerLabel=state.busy?(state.speechRequest?'Transcribing on this Mac…':'Saving…'):
    canTranscribe?(state.answerCapture?'Submit spoken answer':'Start my answer'):
    s.conditions.responseMode==='recording'?'Finish spoken answer':s.mode==='demo'?'Use example reply':'Send rehearsal reply';
  shell(`<div class="call-heading"><div><h1>Una conversación con Sol</h1><p>${esc(s.learner.name)} <span class="separator">·</span> ${s.mode==='demo'?'Guided demonstration · simulated oral replies':s.conditions.responseMode==='rehearsal'?'Text rehearsal · no oral placement':'Spoken practice · awaiting teacher review'}</p></div><button class="text-button" data-action="end-session">End conversation ${icon('close')}</button></div><div class="call-layout"><div><section class="call-stage"><div class="stage-top"><span class="pill">Question ${s.turns.length+1}</span><span class="record-status">${media.recording?'<span class="record-dot"></span> Recording':s.mode==='demo'?'Guided example':'Local rehearsal'}<span id="elapsed">${minsec(elapsed)} / ${minsec(state.current.conditions?.maxDurationMs||240000)}</span></span></div><div class="call-avatar">${avatar('medium')}<span>Sol <span class="subtle">${state.speaking?'is speaking':'is listening'}</span></span></div>${showText?`<h2 lang="es">${esc(prompt.es)}</h2>`:`<h2>${prompt.listening?'Listen to the passage and question.':'Listen to Sol’s question.'}</h2><button class="text-button" data-action="show-question">Show the written question</button>`}${prompt.listening?'':`<div class="prompt-tools"><button class="text-button" data-action="repeat" ${state.busy?'disabled':''}>${icon('repeat')}Repeat question</button><button class="text-button" data-action="toggle-voice" aria-pressed="${state.voiceOn}">${icon('sound')}${state.voiceOn?'Voice on':'Read aloud'}</button></div>`}${state.cameraReady?'<video id="camera-preview" class="self-view" autoplay muted playsinline aria-label="Your local camera preview"></video>':''}</section>${learnerListening(prompt,listeningPlayer.active,esc)}<p id="recording-durability" class="recording-durability" role="status">${recordingStatusText()}</p><section class="answer-area"><div class="section-heading compact"><h3>${s.mode==='demo'?'Choose an example reply':'Your response'}</h3><span class="muted">${s.mode==='demo'?'Try a different answer to change the path.':s.conditions.responseMode==='rehearsal'?'Rehearse the controls with invented text.':canTranscribe?(state.answerCapture?'Speak now, then submit your answer.':'Start your answer when you are ready to speak.'):'Speak your answer, then continue.'}</span></div>${options.length?`<div class="reply-options">${options.map(o=>`<button class="reply-option ${state.sampleId===o.id?'selected':''}" data-action="select-reply" data-id="${esc(o.id)}" aria-pressed="${state.sampleId===o.id}"><span class="reply-label">${esc(o.label)}</span><span lang="es">${esc(o.text)}</span></button>`).join('')}</div>`:''}${showDraft?`<label class="field-label ${options.length?'small-label':''}" for="answer">${options.length?'Selected reply — or type your own':'Text rehearsal reply'}</label><textarea id="answer" rows="2" maxlength="1500" placeholder="${s.mode==='demo'?'Choose a reply above, or try your own…':'Type in Spanish, or finish your spoken answer…'}">${esc(state.draft)}</textarea>`:''}<p class="field-help" id="answer-kind">${state.sampleId?'This reply uses an authored example observation.':canTranscribe?'The selected answer window is transcribed on this Mac. You can speak for up to 45 seconds.':s.conditions.responseMode==='recording'?'Your spoken response is saved in the recording.':'Guided examples and typed rehearsals use invented evidence.'}</p><div class="answer-actions"><div class="neutral-actions">${canTranscribe?'<button class="text-button" data-action="record-only">Continue with recording only</button>':''}<button class="button quiet" data-action="unknown" ${state.busy?'disabled':''}>No sé / No entiendo</button><button class="button quiet" data-action="not-learned" ${state.busy?'disabled':''}>No lo he aprendido</button></div><button class="button primary" id="send-reply" data-action="send-reply" ${state.busy||state.speaking||!readyForListeningReply(prompt)?'disabled':''}>${answerLabel} ${icon('arrow')}</button></div></section></div><aside class="conversation-rail"><h2>The conversation so far</h2>${s.turns.length?`<ol class="transcript">${s.turns.map((t,i)=>`<li><span class="transcript-number">${i+1}</span><div><p class="transcript-q" lang="es">${esc(t.question)}</p><p class="transcript-a" lang="es">${esc(t.answer||'Spoken response — see recording')}</p></div></li>`).join('')}</ol>`:'<p class="empty-transcript">Your replies will appear here as the conversation unfolds.</p>'}${s.mode==='demo'?`<div class="branch-note">${icon('chat')}<h3>Why this question?</h3><p>${esc(prompt.reason||'Start with familiar language before exploring something more challenging.')}</p><small>Authored branching logic · not live AI</small></div>`:`<div class="branch-note"><h3>Take your time.</h3><p>It’s fine not to know. A pause or a short answer is not a proficiency score.</p><small>Text support and audio playback are recorded as session conditions.</small></div>`}</aside></div>`);
}

function renderSaving(){shell('<section class="completion" role="status"><h1>Finishing the session…</h1><p>Recording has stopped. Keep this page open while the local queue saves.</p></section>');}
function renderComplete(){
  const s=state.current;if(!s)return renderOverview();
  const rehearsal=s.conditions.responseMode==='rehearsal';
  const summary=state.storageWarning?'The local service has not confirmed this save. Keep this page open.':rehearsal?'Your text rehearsal is finished.':s.mode==='demo'?'Your guided conversation is complete.':'Your spoken conversation is complete.';
  shell(`<section class="completion"><div class="complete-check">${icon('check')}</div><h1>Gracias, ${esc(s.learner.name.split(' ')[0])}.</h1><p>${esc(summary)}</p>
    <div class="completion-detail"><span><strong>${s.turns.length}</strong> conversation turns</span><span>${s.hasRecording?(s.recordingPersistent===false?'Recording awaiting local save':'Recording saved on this computer'):s.mode==='demo'?'Simulated replies':'No recording saved'}</span></div>
    <p>${rehearsal?'Rehearsals do not produce a spoken placement.':s.mode==='demo'?'In the school workflow, a Spanish teacher reviews the recording and decides the course.':s.hasRecording?'A Spanish teacher reviews each clip before choosing a course.':'Faculty will need a usable recording for a spoken placement.'}</p>
    ${state.studentEntry?'':`<div class="completion-actions"><button class="button primary" data-action="open-review" data-id="${esc(s.id)}">Open teacher review</button></div>`}</section>`);
}
function invitationLink(session){
  if(session?.conditions?.invited!==true)return '';
  const link='/?invitation='+encodeURIComponent(session.id);
  const canReset=session.conditions.studentStarted && !session.complete && !session.turns.length && !session.hasRecording;
  return `<p class="invitation-handoff">Placement reference <strong>${esc(referenceFor(session.id))}</strong> · <a href="${esc(link)}" target="_blank" rel="noopener">Open student invitation</a> <button class="text-button" data-action="copy-invitation" data-id="${esc(session.id)}">Copy link</button>${canReset?` <button class="text-button" data-action="reset-invitation" data-id="${esc(session.id)}">Reset unused invitation</button>`:''}</p>`;
}
function filteredSessions(){
  const query=state.queueSearch.toLowerCase();
  return state.sessions.filter(s=>{
    const mediaStatus=recordingReviewStatus(s);
    const statuses={ready:s.complete&&!s.review?.placement,decided:statusLabel(s)==='Decision saved',recordings:mediaStatus==='Recording to review',followup:['Recording missing','Follow-up needed'].includes(mediaStatus)};
    return (state.queueFilter==='all'||statuses[state.queueFilter]) && `${s.learner.name} ${s.learner.coursework?.priorCourses||''}`.toLowerCase().includes(query);
  });
}
function queueRows(){return filteredSessions().map((item,i)=>`<button class="queue-row ${item.id===state.reviewId?'selected':''}" data-action="open-review" data-id="${esc(item.id)}"><span class="person person-${i%3}">${esc(initials(item.learner.name))}</span><span><strong>${esc(item.learner.name)}</strong><small class="queue-status pf-status pf-status--${statusKind(item)}">${esc(statusLabel(item))}</small><span class="queue-type">${sessionLabel(item)}</span></span></button>`).join('')||'<p class="muted">No sessions match this search.</p>';}
// A teacher's edit makes a coursework field the teacher's: it is no longer only the student's
// report, so its mark comes off (and the lower-course reason rule applies to it again).
function teacherEdited(s,key,el){
  if(Array.isArray(s.learner.reportedCoursework))s.learner.reportedCoursework=s.learner.reportedCoursework.filter(item=>item!==key);
  el.closest('label')?.querySelector('.reported-tag')?.remove();
}
function contextReview(s,a){
  const reported=reportLines(s.learner.studentReport);
  return `<section id="coursework-review" class="review-section"><div class="section-heading"><div><h3>Prior coursework</h3><p>Pablo considers the incoming transcript and previous courses for Spanish 2 and higher.</p></div></div>${reported.length?`<div class="student-report" role="group" aria-labelledby="student-report-title"><h4 id="student-report-title" class="student-report-title">Reported by the student</h4><dl class="student-report-list">${reported.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl><p class="field-help">Answered before the conversation. Fields below marked Reported by the student came from these answers; the mark goes away when you edit the field.</p></div>`:''}${courseworkForm(s.learner.coursework||emptyCoursework(),reportedCoursework(s))}<label>Teacher’s context review<select id="context-status">${optionList([{value:'pending',label:'Not reviewed yet'},{value:'reviewed',label:'I considered the coursework / transcript summary'},{value:'unavailable',label:'Context unavailable · explain in teacher notes'}],s.review.context?.status||'pending')}</select></label><label class="spaced">Reason for repeating or choosing a lower course<textarea id="repeat-rationale" rows="2" maxlength="2000" placeholder="Required when the final course repeats or precedes the highest prior course, unless only the student reported that course.">${esc(s.review.context?.repeatRationale)}</textarea></label>${a.contextFlags?.length?`<ul class="context-flags">${a.contextFlags.map(f=>`<li>${esc(f)}</li>`).join('')}</ul>`:''}</section>`;
}
function criteriaReview(s,a){
 return `<section id="criteria-review" class="review-section"><div class="section-heading"><div><h3>Compare Pablo’s criteria</h3><p>Record what the evidence shows. An unassessed item supplies no proficiency judgment.</p></div><button class="text-button" data-action="nav" data-route="guide">View full guide</button></div><div class="criteria-inputs">${CRITERIA_FIELDS.map(f=>`<label>${esc(f.label)}<select data-criterion="${esc(f.id)}">${optionList(f.options,s.review.criteria?.[f.id]||'unassessed')}</select><small>${s.review.criteriaSources?.[f.id]==='authored-example'?'Authored example observation':s.review.criteriaSources?.[f.id]==='teacher'?'Teacher-entered observation':'Not assessed'}</small></label>`).join('')}</div><label class="check-label"><input id="no-prior-experience" type="checkbox" ${s.review.noPriorExperienceConfirmed?'checked':''}><span>I reviewed the history and confirm there is no prior Spanish experience.</span></label><p class="fineprint">This confirmation is a teacher observation. Years entered by a learner never choose a placement automatically. Honors and Spanish 4 versus 5 still need professional judgment.</p></section>`;
}
function writtenEvidence(s){
  if(!s.written)return '';
  const w=s.written,task=w.taskSnapshot||getWrittenTask(w.taskId);
  return `<details id="written-review" class="review-section"><summary>Archived written exercise</summary><h4>${esc(task?.title||w.taskId)}</h4>
    <p class="fineprint">Saved under the earlier prototype. This is separate from the spoken placement activity.</p>
    <p lang="es">${esc(task?.passage)}</p><h4 lang="es">${esc(task?.readingPrompt)}</h4><blockquote lang="es">${esc(w.readingAnswer)}</blockquote>
    <h4 lang="es">${esc(task?.writingPrompt)}</h4><blockquote lang="es">${esc(w.writingAnswer)}</blockquote></details>`;
}
function renderReview(){
 const player=$('#review-video');const playback=player?{id:player.dataset.session,time:player.currentTime,paused:player.paused,segmentId:player.dataset.segment}:null;
 const s=state.sessions.find(x=>x.id===state.reviewId)||state.sessions[0];if(s)state.reviewId=s.id;
 const a=s?assessSession(s):null,proposed=s?(s.review.proposedPlacement??s.review.placement):'';
 shell(`<div class="page-heading"><div><h1>Teacher review</h1><p>Review the recording and proposed level, then record the department’s decision.</p></div><button class="button secondary" data-action="refresh-queue">${icon('repeat')}Refresh local queue</button></div><div class="review-layout"><aside class="review-queue"><div class="queue-heading"><h2>Sessions</h2><span>${state.sessions.length}</span></div><div class="queue-tools"><label class="sr-only" for="queue-search">Search learners or prior courses</label><input id="queue-search" type="search" placeholder="Search learners or courses" value="${esc(state.queueSearch)}"><label class="sr-only" for="queue-filter">Review status</label><select id="queue-filter">${optionList([{value:'all',label:'All sessions'},{value:'ready',label:'Awaiting a decision'},{value:'recordings',label:'Recordings to review'},{value:'followup',label:'Recording missing or unclear'},{value:'decided',label:'Decision saved'}],state.queueFilter)}</select></div><div id="queue-items">${queueRows()}</div><button class="text-button reset-examples" data-action="reset-examples">${icon('repeat')}Restore examples</button>${state.legacyCount?`<button class="text-button" data-action="migrate-browser">Copy ${state.legacyCount} older browser sessions</button>`:''}<p class="queue-help">${publicDemo?'Only sessions saved in this browser appear here.':'Shared by browsers on this computer. Local demo access is not a school login.'}</p></aside>${s?`<article class="review-detail">${s.benchmark?'<div class="notice">Invented benchmark case. Supplied observations are authored test inputs, not a real learner assessment. Expected outcomes stay separate from the final decision.</div>':''}<div class="review-title"><div><h2>${esc(s.learner.name)}</h2><p>${esc(s.learner.background)} · ${s.turns.length} turns</p></div><span class="pill">${sessionLabel(s)}</span></div>${invitationLink(s)}<nav class="review-jumps" aria-label="Review sections">${[['recording-review','Conversation'],['coursework-review','Coursework'],['criteria-review','Criteria'],['teacher-decision','Decision']].map(([id,label])=>`<button class="text-button" data-action="jump" data-target="${id}">${label}</button>`).join('')}</nav>${spokenReview(s,a.spoken,esc)}<div class="assessment-summary"><div><span class="summary-label">Suggested level · faculty criteria comparison</span><h3>${esc(a.suggestedCourse||'Needs teacher observations')}</h3><p>${esc(a.summary)}</p></div><div class="source-note">${icon('info')}<span>${esc(a.label)}<small>Pablo’s October 29 guidance. This comparison is not a validated placement.</small></span></div></div><div class="coverage-strip">${a.coverage.map(c=>`<span><strong>${esc(c.label)}</strong><small>${esc(c.status)}</small></span>`).join('')}</div>${s.recordingRecovery?.partial?'<div class="notice warn">This recording includes recovered or interrupted clips. Review clip boundaries and missing media before judging the response.</div>':''}${s.recordingRecovery?.unsubmittedDraft?`<details class="spaced"><summary>Unsubmitted draft retained during recovery</summary><p>${esc(s.recordingRecovery.unsubmittedDraft)}</p><p class="fineprint">This is not a submitted answer or assessed language evidence.</p></details>`:''}${s.recordingRecovery?.unmergedTurns?.length?`<details class="spaced"><summary>Submitted checkpoint answers retained for review (${s.recordingRecovery.unmergedTurns.length})</summary><p class="fineprint">Newer server work was kept. These older checkpoint answers were retained separately because they were missing or different; a teacher should reconcile them.</p>${s.recordingRecovery.unmergedTurns.map(t=>`<h4 lang="es">${esc(t.question)}</h4><p lang="es">${esc(t.answer||'Spoken answer — see recording')}</p>${facultyListening(t,esc)}`).join('')}</details>`:''}<section id="recording-review" class="recording-review review-section"><div class="section-heading compact"><h3>Conversation evidence</h3><span class="muted">${s.conditions?.guide?`Guide: ${esc(studentGuide(s.conditions.guide).name)} · `:''}${s.conditions?.promptDisplay==='audio-first'?'Listen-first session':'Question text visible'} · ${s.conditions?.localAudioPlayed?'local audio played':'audio playback not established'}${s.conditions?.captionsRevealed?' · text support revealed':''}</span></div>${earlyFinishNote(s)?`<p class="notice early-finish">${esc(earlyFinishNote(s))}</p>`:''}<div id="recording-container" class="recording-container">${s.hasRecording?'<p>Loading the local recording…</p>':`<div class="no-recording">${icon('camera')}<div><strong>No recording in this session</strong><p>A guided example or text rehearsal has no recording to play.</p></div></div>`}</div><div class="evidence-list">${s.turns.map((t,i)=>{const e=a.evidence.find(e=>e.turnId===t.id),mark=s.review.marks[t.id]||'';return `<section class="evidence-turn"><div class="evidence-index"><button class="timestamp" data-action="seek" data-time="${t.startedAtMs||0}" ${s.hasRecording?'':'disabled'} aria-label="Play question ${i+1}">${minsec(t.startedAtMs)}</button><span>Question ${i+1}</span></div><div class="evidence-content"><div class="evidence-focus">${esc(t.focus)} <span class="pill small">${esc(e?.status||'Unassessed')}</span></div><h4 lang="es">${esc(t.question)}</h4><p class="translation">${esc(t.translation)}</p>${facultyListening(t,esc)}<blockquote lang="es">${esc(t.answer)}</blockquote><p class="evidence-note">${esc(e?.note)}</p>${t.conditions?`<p class="evidence-note">${t.conditions.questionTextVisible?'Question text visible':'Question text hidden'} · ${t.conditions.localAudioPlayed?'audio played':'audio not established'} · ${t.conditions.repeatCount||0} repeats</p>`:''}<div class="mark-controls" role="group" aria-label="Assess answer ${i+1}">${[['demonstrated','Demonstrated'],['developing','Developing'],['not-yet','Not yet']].map(([value,label])=>`<button data-action="mark" data-turn="${esc(t.id)}" data-mark="${value}" class="mark-button ${mark===value?'selected':''}" aria-pressed="${mark===value}" ${['unknown','not-learned'].includes(t.kind)?'disabled title="No language evidence supplied"':''}>${label}</button>`).join('')}${mark?`<button class="text-button" data-action="mark" data-turn="${esc(t.id)}" data-mark="">Clear</button>`:''}</div>${t.kind==='recorded'||t.transcript?`<label class="manual-transcript">Manual transcript / listening note<textarea data-transcript="${esc(t.id)}" rows="2" maxlength="4000" placeholder="Teacher-entered; this app does not transcribe speech.">${esc(t.transcript)}</textarea></label>`:''}</div></section>`;}).join('')||'<p>No answers were collected.</p>'}</div>${s.unansweredListening?`<section class="spaced"><h4>Listening activity left without a submitted reply</h4>${facultyListening(s.unansweredListening,esc)}</section>`:''}</section>${writtenEvidence(s)}${contextReview(s,a)}${criteriaReview(s,a)}${skillReview(s,optionList,esc)}<section class="review-gaps"><h3>Unresolved evidence and decisions</h3><ul>${a.gaps.map(g=>`<li>${esc(g)}</li>`).join('')}</ul></section><section id="teacher-decision" class="teacher-decision"><h3>Your placement decision</h3><p>The comparison is a review aid. You choose the final course after considering the full record.</p><label class="spaced">Proposed course<select id="placement">${optionList(COURSES,proposed,'Leave undecided')}</select></label>${offeringReview(s,proposed)}<label class="spaced">Teacher notes<textarea id="review-notes" rows="3" maxlength="4000" placeholder="Your decision, uncertainty, follow-up, or explanation when coursework context is unavailable…">${esc(s.review.notes)}</textarea></label><div id="decision-issues" class="decision-issues">${getDecisionIssues(s,proposed,{saving:true}).map(issue=>`<p>${esc(issue)}</p>`).join('')}</div>${s.review.placement?`<div class="saved-decision" role="group" aria-label="Saved placement"><span class="saved-decision-label pf-status pf-status--${statusKind(s)}">${statusLabel(s)==='Decision needs review'?'Earlier decision needs review':s.mode==='demo'?'Saved example decision':'Saved decision'}</span><strong class="saved-decision-course">${esc(s.review.placement)}</strong></div>`:''}<div class="decision-actions"><span id="review-save-status" class="save-state">Draft observations save on this computer</span>${canExportInterview(s)?'<button class="button secondary" data-action="export-interview">Download interview and review</button>':''}<button class="button secondary" data-action="export-report">${icon('download')}Export review</button><button class="button primary" data-action="save-decision">${s.mode==='demo'?'Save example decision':'Save final decision'} ${icon('check')}</button></div></section><div class="review-bottom"><span>Delete removes this session and its local video.</span><button class="text-button danger" data-action="delete-session">${icon('trash')}Delete session</button></div></article>`:'<section class="surface"><h2>No sessions yet</h2><p>Start a conversation or restore the invented examples.</p></section>'}</div>`);
 if(s)updateIssues();
 if(s&&(s.hasRecording||s.mode==='practice'))loadRecording(s.id,playback?.id===s.id?playback:null);
}
function recordingStatusText(){
 if(!state.journalActive)return '';
 if(state.studentSite)return state.recordingProgress?'Saving your recording as you go.':'Preparing your recording…';
 const p=state.recordingProgress;if(!p)return 'Preparing durable recording storage…';
 return `Saved in this browser through ${minsec(p.lastDurableMs)}${p.pendingChunks?` · ${p.pendingChunks} chunks awaiting local-service acknowledgment`:''}.`;
}
function updateRecordingStatus(){const label=$('#recording-durability');if(label)label.textContent=recordingStatusText();}
function recoveryBanner(){return state.recoveries.length?`<div class="notice recovery-banner"><div><strong>${state.recoveries.length} recording ${state.recoveries.length===1?'copy needs':'copies need'} attention</strong><p>Saved clips and conversation checkpoints are available in this browser.</p></div><button class="button secondary" data-action="nav" data-route="recovery">Open recovery ${icon('arrow')}</button></div>`:'';}
function checkpointData(elapsedMs){
 const elapsed=Math.min(240000,Math.max(0,Math.round(elapsedMs??state.capturePausedElapsed??(performance.now()-state.started))));
 const pending=state.pendingSpeech;
 return {session:structuredClone(pending?.session??state.current),draft:pending?'':state.draft,sampleId:pending?null:state.sampleId,elapsedMs:elapsed,
   questionStartedMs:Math.min(elapsed,pending?.atMs??state.questionStartedMs??0),conditions:structuredClone(pending?.conditions??state.conditions)};
}
async function checkpointCurrent(elapsedMs){if(!state.journalActive||!state.current)return;return recovery.checkpoint(checkpointData(elapsedMs));}
function clearCheckpointTimer(){clearTimeout(checkpointTimer);checkpointTimer=null;}
function scheduleCheckpoint(){if(!state.journalActive||checkpointTimer)return;checkpointTimer=setTimeout(()=>{checkpointTimer=null;checkpointCurrent().catch(error=>{state.recordingWarning=error.message;});},250);}
async function refreshRecoveries(){
 try{
  if(state.studentSite){
    const id=state.current?.id || rememberedStudentId();
    const draft=id?await recovery.get(id):null;
    state.recoveries=draft?[draft]:[];
  }else state.recoveries=await recovery.list();
 }catch(error){state.recordingWarning=`Recovery storage is unavailable. ${error.message}`;}
}
async function openRecovery(id){
 if(state.route==='resume'){await releaseMedia();state.cameraReady=false;}
 state.recoveryId=id;state.recoveryDraft=await recovery.get(id);state.recoveryBlockReason='';
 if(!state.recoveryDraft){await refreshRecoveries();state.route='recovery';render();return;}
 try{const current=state.studentSite?await repo.getStudentAttempt(id):(await repo.list()).find(s=>s.id===id);state.recoveryBlockReason=recoveryResumeIssue(state.recoveryDraft,current);}
 catch(error){state.recoveryBlockReason=`The local service is unavailable. Saved browser clips can be downloaded now. ${error.message}`;}
 state.route='recovery';await refreshRecoveries();render();window.scrollTo(0,0);
}
function renderRecovery(){
 if(state.studentEntry){
  const draft=state.recoveryDraft;
  const actions=draft?`<div class="setup-actions"><button class="button primary" data-action="prepare-resume" data-id="${esc(draft.id)}" ${state.recoveryBlockReason?'disabled':''}>Resume conversation</button><button class="button secondary" data-action="finish-recovery" data-id="${esc(draft.id)}">Finish with saved clips</button></div>`:'';
  shell(`<section class="surface intake-card"><h1>Recording interrupted</h1><p>Your camera is off. Saved clips can be used to continue this conversation or finish it for faculty review.</p>${state.recoveryBlockReason?`<p>${esc(state.recoveryBlockReason)}</p>`:''}${actions}</section>`);
  return;
 }
 shell(recoveryView({drafts:state.recoveries,selected:state.recoveryDraft,blockReason:state.recoveryBlockReason,busy:state.recoveryBusy,esc,icon,minsec}));}
function renderResume(){const draft=state.recoveryDraft;if(!draft){state.route='recovery';return renderRecovery();}shell(resumeView({draft,esc,icon,ready:state.cameraReady,error:state.mediaError}));}
async function resumeConversation(){
 if(!state.cameraReady||!$('#record-consent')?.checked)return notify('Reconnect your devices and agree to recording before continuing.');
 state.starting=true;
 try{
  const draft=await recovery.get(state.recoveryId),current=state.studentSite?await repo.getStudentAttempt(state.recoveryId):(await repo.list()).find(s=>s.id===state.recoveryId),issue=recoveryResumeIssue(draft,current);if(issue)throw new Error(issue);
  const summary=state.studentSite?await waitForStudentLease(draft.id,()=>recovery.resume(draft,current)):await recovery.resume(draft,current),cp=structuredClone(summary.checkpoint);
  state.current=normalizeSession(cp.session);if(state.current.complete||!state.current.currentPrompt)throw new Error('This saved conversation is finished. Use Finish with saved clips.');state.current.recordingAttemptId=summary.attemptId;state.draft=cp.draft||'';state.sampleId=cp.sampleId||null;state.questionStartedMs=cp.questionStartedMs||0;state.speechWaitMs=0;state.conditions=structuredClone(cp.conditions||state.current.conditions);state.setupDisplay=state.current.conditions.promptDisplay||'text';state.started=performance.now()-cp.elapsedMs;state.capturePausedElapsed=null;state.journalActive=true;state.recordingProgress=summary;state.recordingWarning='';state.mode=state.current.mode;
  const index=state.sessions.findIndex(s=>s.id===state.current.id);if(index>=0)state.sessions[index]=state.current;else state.sessions.unshift(state.current);revisions.set(state.current.id,current.revision);
  media.start();state.route='conversation';state.starting=false;render();runConversationClock();announce('Conversation resumed from the saved checkpoint.');if(!state.studentSite && (state.setupDisplay==='audio-first'||state.voiceOn))await readQuestion(true);
 }catch(error){state.starting=false;state.recordingWarning=error.message;await releaseMedia();state.cameraReady=false;state.journalActive=false;await recovery.release().catch(()=>{});await openRecovery(state.recoveryId);notify(error.message);}
}
async function pauseCapture(message){
 if(!state.journalActive||state.pausing||state.finishing)return;if(state.studentSite){solPlayer.stop();stopCallBeats();}state.pausing=true;listeningPlayer.stop();clearInterval(state.timer);clearCheckpointTimer();cancelSpeech();state.speaking=false;
 state.capturePausedElapsed=Math.round(performance.now()-state.started);const stopping=media.stop();state.route='saving';render();
 cancelLocalAnswer(true);
 try{await stopping;await checkpointCurrent();await recovery.finish({partial:true});}catch(error){state.recordingWarning=error.message;}
 await releaseMedia();state.cameraReady=false;state.journalActive=false;await recovery.release().catch(()=>{});state.pausing=false;state.recordingWarning=message;await openRecovery(state.current.id);
}
async function retryRecovered(id,finish=false){
 if(state.recoveryBusy)return;state.recoveryBusy=true;
 try{
  const draft=await recovery.get(id);if(!draft)throw new Error('This recovery copy is no longer available.');
  const summary=state.studentSite?await waitForStudentLease(id,()=>recovery.retry(id)):await recovery.retry(id);state.recordingProgress=summary;
  if(finish){
   if(!summary.persistent)throw new Error('Some clips are not yet confirmed on the local service. Keep the browser copy and retry.');
   const current=state.studentSite?await repo.getStudentAttempt(id):(await repo.list()).find(s=>s.id===id);if(!current)throw new Error('The original session is unavailable. Download the saved browser clips instead.');
   const alreadySubmitted=state.studentSite && current.complete && current.hasRecording && current.recordingPersistent;
   const updated=alreadySubmitted?current:finishRecoveredSession(current,summary,draft.checkpoint);revisions.set(id,current.revision);const index=state.sessions.findIndex(s=>s.id===id);if(index>=0)state.sessions[index]=updated;else state.sessions.unshift(updated);
   if(alreadySubmitted){confirmedSessions.set(id,structuredClone(current));state.storageWarning='';}
   else if(!await saveSession(updated))throw new Error(state.storageWarning);
   await recovery.confirmCommitted(id,updated);state.recoveryDraft=null;state.recoveryId=null;await refreshRecoveries();state.recordingWarning='';if(state.studentEntry){state.current=updated;state.route='complete';}else{state.reviewId=id;state.route='review';}render();notify('Recovered clips are saved on this computer.');
  }else{await openRecovery(id);notify(summary.persistent?'Saved clips are confirmed on the local service. Resume or finish with them.':'Some chunks still need uploading. Browser recovery data was kept.');}
 }catch(error){state.recordingWarning=error.message;notify(error.message);await openRecovery(id).catch(()=>{});}
 finally{state.recoveryBusy=false;await recovery.release().catch(()=>{});if(state.route==='recovery')render();}
}
async function downloadRecoveryClip(id,segmentId){
 let blob=await recovery.getLocalSegment(id,segmentId);if(!blob){const draft=await recovery.get(id);blob=await recordingService.getSegment(id,draft.attemptId,segmentId);}if(!blob)throw new Error('No saved chunks exist for this clip.');
 const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`habla-recovered-${segmentId}.${blob.type.includes('mp4')?'mp4':'webm'}`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function discardRecovery(id){
 if(!confirm('Discard the browser recovery copy and unpublished local-service clips? Submitted answers and teacher notes stay in the queue.'))return;
 try{
  const draft=await recovery.prepareDiscard(id);if(!draft)return;const current=(await repo.list()).find(s=>s.id===id);
  if(current?.recordingAttemptId===draft.attemptId&&current.recordingSegments?.some(s=>s.chunkCount>0)){await recovery.confirmCommitted(id,current);}
  else{await recordingService.discard(id,draft.attemptId);await recovery.discard(id);}
  state.recoveryDraft=null;state.recoveryId=null;await refreshRecoveries();state.route='recovery';render();notify('Recovery copy discarded. Session answers were kept.');
 }finally{await recovery.release().catch(()=>{});}
}

function renderEvaluation(){state.evaluationRun=evaluateSuite({sessions:[...confirmedSessions.values()]});shell(evaluationView({run:state.evaluationRun,esc,icon}));}
async function copyBenchmark(caseId){const item=makeBenchmarkSession(caseId);const existing=state.sessions.find(s=>s.id===item.id);if(existing)return existing;if(!await saveSession(item))throw new Error(state.storageWarning);return state.sessions.find(s=>s.id===item.id)||item;}
function renderGuide(){
  shell(`<div class="page-heading"><div><h1>Placement guide</h1><p>Department guidance for reviewing the conversation and the incoming transcript.</p></div></div>
    <article class="guide-prose"><p>The course comparison uses observations of present, past, future and subjunctive forms. Previous courses matter for Spanish 2 and above. A course title from another school is one piece of evidence.</p>
    ${listeningGuide(esc)}
    <div class="guide-table-wrap"><table class="session-table guide-table"><thead><tr><th>Course</th><th>Typical experience</th><th>Evidence for the teacher</th></tr></thead><tbody>${PLACEMENT_CRITERIA.map(c=>`<tr><td>${esc(c.course)}</td><td>${esc(c.experience)}</td><td>${esc(c.language)}<small>${esc(c.note)}</small></td></tr>`).join('')}</tbody></table></div>
    <h2>Upper-level conversations</h2><p>A follow-up can ask a learner to explain a missing word another way, interpret an idea, or defend a comparison. Listen to how they make themselves understood. The upper-level syllabi give teaching context, without establishing a placement cutoff.</p>
    <p>Spanish 4 Regular and Honors share <em>Senderos 4</em> (ACTFL Intermediate-High / Advanced-Low: consolidating present subjunctive across noun, adjective and adverbial clauses plus future and short literary texts) with greater writing and content weight in Honors. Spanish 5 targets ACTFL Advanced-Mid through five project-based cultural and literary modules (20% Content, 10% Grammar). Advanced Spanish Language and Culture is the honors version of Spanish 5 using <em>Senderos 5</em> (past and perfect subjunctive, simple and compound <em>si</em> clauses, passive voice and literary analysis).</p>
    <h2>What still needs a department decision</h2><p>Pablo has been asked what distinguishes Spanish 4 from 5, how honors placement works at levels 2–4, and whether learners should report prior courses at entry. Until then, faculty add the prior-course context in review. The classroom rubrics have seven areas and four levels. No placement weights have been agreed.</p></article>`);
}
function renderAbout(){
  shell(`<div class="page-heading"><div><h1>About the local prototype</h1></div></div><article class="guide-prose">
    <h2>Student entry</h2><p>The invitation preview models a Pomfret account with completed Sundial registration. Students in the demo finish after their Spanish conversation. The avatar follows original scripted prompts.</p>
    <h2>Faculty review</h2><p>${publicDemo?'This browser’s studio pairs practice recordings with fictional coursework.':'The local queue brings recordings, provisionally recognized Spanish phrases and previous coursework together.'} A teacher can flag unclear audio and makes each placement. The <a href="/case-h-language-placement/faculty-review.html">faculty review packet</a> has six fictional interviews for comparing course judgments.</p>
    <h2>Local storage</h2><p>Only consenting adults should record practice here. ${publicDemo?'Clips and the practice queue stay in this browser.':'Clips and the shared queue are stored on this computer.'} An interrupted capture can be recovered from its original browser. Each reopened clip starts where the preceding recording stopped or was interrupted.</p>
    <p>School sign-in, school storage and live AI are not connected. School IT approval for real student recording and AI is pending. The actual summer invitation and its timing are still outstanding.</p>
    ${state.legacyCount?`<button class="button secondary" data-action="migrate-browser">Copy ${state.legacyCount} older browser sessions</button>`:''}</article>`);
}

async function saveSession(session,{decision=false}={}){
 const snapshot=structuredClone(session),editVersion=refreshGuard.change(session.id);
 const job=saveTail.catch(()=>{}).then(async()=>{
  try{
   snapshot.revision=revisions.get(snapshot.id)??snapshot.revision??0;
   const previous=confirmedSessions.get(snapshot.id);
   if(previous&&!decision)snapshot.review.placement=previous.review.placement;
   const result=await repo.save(snapshot);const saved=normalizeSession(result.session||snapshot);revisions.set(saved.id,saved.revision||0);confirmedSessions.set(saved.id,structuredClone(saved));
   const index=state.sessions.findIndex(x=>x.id===saved.id);
   // Keep newer in-memory fields while bringing their revision forward.
   if(index>=0){state.sessions[index].revision=saved.revision;}else state.sessions.unshift(saved);
   session.revision=saved.revision;if(state.current?.id===saved.id)state.current.revision=saved.revision;
   refreshGuard.saved(saved.id,editVersion);if(state.journalActive&&state.current?.id===saved.id){try{await checkpointCurrent();}catch{}}if(!refreshGuard.dirty)state.storageWarning='';return true;
  }catch(error){state.storageWarning=state.studentSite?'Your changes could not be confirmed. Keep this tab open and retry the save.':`Not saved to the local queue. ${error.message} Export your review before refreshing.`;const index=state.sessions.findIndex(s=>s.id===snapshot.id);if(index<0)state.sessions.unshift(session);return false;}
 });saveTail=job;return job;
}
function activeReview(){return state.sessions.find(s=>s.id===state.reviewId);}
async function exportInterview(button){
  const session=activeReview();if(!canExportInterview(session))return;
  button.disabled=true;button.textContent='Preparing interview…';
  try{
    await saveTail;
    if(refreshGuard.dirty)throw Error('Save outstanding edits before exporting the interview.');
    const snapshot=structuredClone(confirmedSessions.get(session.id));
    const blob=await buildInterviewArchive(snapshot,{getSegment:recordingService.getSegment,getWhole:id=>repo.getRecording(id),getCurrent:recordingService.getSession});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='practice-interview-'+session.id+'.zip';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);notify('Interview download prepared. Unzip it and open index.html to review offline.');
  }finally{button.disabled=false;button.textContent='Download interview and review';}
}
async function saveReview(){const s=activeReview();if(!s)return false;const label=$('#review-save-status');if(label)label.textContent='Saving draft…';const saved=await saveSession(s);if(label?.isConnected)label.textContent=saved?'Draft saved on this computer':'Not saved — export before refreshing';return saved;}
async function refreshSessions(options={}){const rows=await refreshGuard.refresh(options);state.sessions=rows.map(normalizeSession).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));revisions.clear();confirmedSessions.clear();for(const s of state.sessions){revisions.set(s.id,s.revision||0);confirmedSessions.set(s.id,structuredClone(s));}state.storageWarning='';state.serviceReady=true;}
async function loadRecording(id,playback=null){
 const version=++recordingLoadVersion;
 const current=()=>version===recordingLoadVersion&&state.route==='review'&&state.reviewId===id;
 try{
  let attempt=null;try{attempt=await recordingService.manifest(id);}catch{}if(!current())return;
  const stored=state.sessions.find(s=>s.id===id);const segments=(attempt?.segments||stored?.recordingSegments||[]).filter(seg=>seg.chunkCount>0);if(attempt)recordingManifests.set(id,attempt);
  let blob,chosen=null;
  if(segments.length){const chosenId=playback?.segmentId||selectedClips.get(id);chosen=segments.find(seg=>seg.id===chosenId)||segments[0];selectedClips.set(id,chosen.id);try{blob=await recordingService.getSegment(id,attempt?.attemptId||stored.recordingAttemptId,chosen.id);}catch{blob=await recovery.getLocalSegment(id,chosen.id);}}
  else if(stored?.hasRecording)blob=await repo.getRecording(id);
  if(!current())return;
  if(!blob){if(stored?.hasRecording)$('#recording-container').innerHTML='<div class="notice warn">The recording is unavailable. Saved answers remain; check recording recovery in the original browser.</div>';return;}
  let reviewTarget=stored;
  if(!chosen){
    const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    const wholeMediaHash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
    if(!current())return;
    reviewTarget={...stored,review:{...stored.review,wholeMediaHash}};
  }
  if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(blob);
  const partial=chosen&&(chosen.partial||chosen.state!=='sealed');
  $('#recording-container').innerHTML=`${segments.length?`<div class="clip-picker" role="group" aria-label="Recording clips">${segments.map((seg,i)=>`<button class="button secondary ${seg.id===chosen.id?'selected':''}" data-action="choose-clip" data-id="${esc(id)}" data-segment="${esc(seg.id)}" aria-pressed="${seg.id===chosen.id}">Clip ${i+1} · ${minsec(seg.startOffsetMs)}–${minsec(seg.endOffsetMs)}</button>`).join('')}</div><p class="fineprint clip-note">Independent clips preserve recording boundaries. ${partial?'This clip is partial and may end abruptly.':'This clip was closed normally.'}</p>`:''}<video id="review-video" data-session="${esc(id)}" data-segment="${esc(chosen?.id||'')}" controls playsinline preload="metadata" src="${objectUrl}"></video><a class="text-button" href="${objectUrl}" download="case-h-${chosen?.id||'recording'}.${blob.type.includes('mp4')?'mp4':'webm'}">${icon('download')}Download ${chosen?'clip':'recording'}</a>${clipReviewControls(reviewTarget,chosen?.id,segments,esc)}`;
  const video=$('#review-video');if(playback){video.addEventListener('loadedmetadata',()=>{video.currentTime=playback.time;if(!playback.paused)video.play().catch(()=>{});},{once:true});}
 }catch(e){if(current()&&$('#recording-container'))$('#recording-container').textContent=`Recording unavailable: ${e.message}`;}
}
async function playAtTimestamp(id,timeMs){
 const attempt=recordingManifests.get(id),s=state.sessions.find(s=>s.id===id);const target=locateRecordingSegment(attempt?.segments||s?.recordingSegments||[],timeMs);
 if(target){selectedClips.set(id,target.segment.id);await loadRecording(id,{segmentId:target.segment.id,time:target.localMs/1000,paused:false});if(target.inGap)notify('This timestamp falls outside saved media. The nearest saved clip is shown.');}
 else{const video=$('#review-video');if(video){video.currentTime=timeMs/1000;video.play().catch(()=>{});}}
}
async function navigate(route){
 if(state.studentSite){
   if(!['intake','about','setup'].includes(route))return;
   solPlayer.stop();state.studentConsent=false;
 }
 if(state.current&&!state.current.complete&&state.route==='conversation'){if(!confirm('End the conversation and save collected answers?'))return;await completeConversation('ended');}
 if(['setup','resume'].includes(state.route)&&route!=='conversation'){await releaseMedia();state.cameraReady=false;}
 if(route==='overview')state.studentEntry=false;
 cancelSpeech();state.speaking=false;state.route=route;if(['review','overview','evaluation'].includes(route)){try{await refreshSessions();}catch(e){state.storageWarning=`The local queue could not refresh. ${e.message}`;}}
 if(['overview','recovery'].includes(route))await refreshRecoveries();render();if(!state.studentSite){window.scrollTo(0,0);$('#main')?.focus({preventScroll:true});}
}
function runConversationClock(){clearInterval(state.timer);state.timer=setInterval(()=>{const rawElapsed=performance.now()-state.started,elapsed=Math.max(0,rawElapsed-(state.speechWaitMs||0));if($('#elapsed'))$('#elapsed').textContent=state.studentSite?`${minsec(Math.max(0,Math.ceil((state.current.conditions.maxDurationMs-elapsed)/1000)*1000))} left`:`${minsec(elapsed)} / ${minsec(state.current.conditions.maxDurationMs)}`;if(elapsed>=state.current.conditions.maxDurationMs&&state.current&&!state.current.complete)completeConversation('time-limit');else if(state.journalActive&&!state.finishing&&!state.pausing)scheduleCheckpoint();},500);}
async function startSession(){
 if(state.starting||state.finishing||state.route==='conversation')return;if(!state.serviceReady)return notify('Start the local service and refresh before creating a session.');
 const name=state.studentSite?'Placement conversation':(state.setupName??(state.mode==='demo'?scenario(state.selected).name:'Practice learner')).trim();if(!name)return notify('Add an invented display name.');
 if(state.studentEntry&&!state.intakeRegistered)return notify('Complete the simulated registration before starting.');
 if(state.studentEntry&&state.mode==='practice'&&!state.cameraReady)return notify('Connect your camera and microphone to begin.');
 if(state.mode==='practice'&&state.cameraReady&&!$('#record-consent')?.checked){notify('Check the recording agreement before starting.');$('#record-consent')?.focus();return;}
 const cw=state.mode==='demo'?structuredClone(sampleCoursework[state.selected]):emptyCoursework();
 state.starting=true;state.capturePausedElapsed=null;state.recordingWarning='';state.conditions={responseMode:state.mode==='demo'?'example':state.cameraReady?'recording':'rehearsal',entry:state.studentSite?STUDENT_ENTRY:state.studentEntry?'sundial-demo':'studio',promptDisplay:state.setupDisplay,questionTextVisible:state.setupDisplay==='text',localAudioPlayed:false,captionsRevealed:false,repeatCount:0,maxDurationMs:Number(state.setupMinutes)*60000};
 if(state.studentSite){
   state.conditions.studentStarted=true;
   if(state.invitedSession)state.conditions.invited=true;
   // The guide the student chose stays with the attempt, so a reload or resume keeps it.
   state.conditions.guide=studentGuideId(state.guideId);
 }
 state.current=state.studentSite&&state.invitedSession?{...structuredClone(state.invitedSession),conditions:state.conditions}:normalizeSession(newSession({mode:state.mode,scenarioId:state.selected,name,coursework:cw,conditions:state.conditions}));
 state.current.learner.coursework=cw;
 // The student's "About you" answers go with the attempt; saving fills empty coursework from them.
 if(state.studentSite&&validReport(state.studentReport))state.current.learner.studentReport=structuredClone(state.studentReport);
 if(state.studentSite){
   solPlayer.stop();micMeter.stop();
   if(!state.invitedSession)state.current.learner.name='Placement '+referenceFor(state.current.id);
   state.current.learner.background='Spanish placement conversation';
 }
 state.questionStartedMs=0;state.speechWaitMs=0;state.draft='';state.sampleId=null;state.started=performance.now();
 if(!await saveSession(state.current)){state.starting=false;await releaseMedia();state.cameraReady=false;render();return notify(state.storageWarning);}
 if(state.studentSite){try{sessionStorage.setItem(STUDENT_ATTEMPT_KEY,state.current.id);if(state.invitedSession)localStorage.setItem(STUDENT_ATTEMPT_KEY+':invited',state.current.id);}catch{notify('This browser cannot remember this tab. Keep it open until your recording is saved.');}}
 try{if(state.mode==='practice'&&state.cameraReady){const summary=await recovery.begin(state.current,checkpointData(0));state.current.recordingAttemptId=summary.attemptId;state.journalActive=true;state.recordingProgress=summary;if(state.studentEntry&&!state.studentSite){try{sessionStorage.setItem('habla-invitation-session',state.current.id);}catch{}}await checkpointCurrent(0);media.start();}state.started=performance.now();state.route='conversation';state.starting=false;render();runConversationClock();announce('Conversation started.');if(state.studentSite)askAloud({first:true});else if(state.setupDisplay==='audio-first'||state.voiceOn)await readQuestion();}
 catch(error){state.starting=false;await media.stop();await releaseMedia();state.cameraReady=false;state.journalActive=false;await recovery.release().catch(()=>{});await refreshRecoveries();state.recordingWarning=error.message;
   if(state.studentSite && state.recoveries.some(d=>d.id===state.current.id))await openRecovery(state.current.id);
   else render();
   notify(state.studentSite?'Recording did not start. Reconnect your devices and try again.':'Recording did not start. Use text practice or open recording recovery.');}
}
function updateListeningControls(prompt){
 if(state.studentSite){render();return;}
 const support=prompt.listeningSupport;
 const button=$('[data-action="play-listening"]'),send=$('#send-reply'),status=$('#listening-status'),help=$('#listening-help');
 if(button)button.textContent=playbackLabel(listeningPlayer.active,support.starts);
 if(send)send.disabled=state.busy||state.speaking||!readyForListeningReply(prompt);
 if(help)help.hidden=readyForListeningReply(prompt);
 if(status)status.textContent=listeningConditions(support);
}
function checkpointListening(){
 if(state.journalActive)checkpointCurrent().catch(error=>{state.recordingWarning=error.message;});
}
function toggleStudentText(){
 toggleStudentTranscript(state);
 checkpointListening();
 render();
 if(state.route==='conversation')showCaptions();
}
// On a phone the student may have scrolled down to reach Read, which pushes the captions in the
// call tile off the top of the screen. Bring the guide back, then make sure the whole caption sits
// above the docked answer block. A passage too long for that starts at the top of the screen.
function showCaptions(){
 const caption=$('#student-question-text'),dock=$('.student-answer');
 if(!caption||caption.hidden||!showQuestion())return;
 const box=caption.getBoundingClientRect(),over=box.bottom+8-dock.getBoundingClientRect().top;
 if(over>0)window.scrollBy(0,Math.min(over,box.top-8));
}
function handleListening(action,{auto=false}={}){
 const prompt=state.current?.currentPrompt;
 if(state.route!=='conversation'||!prompt?.listening||(state.answerCapture && action==='play-listening'))return;
 const support=prompt.listeningSupport;
 if(!auto&&action==='play-listening')stopCallBeats();
 if(action==='play-listening'){
   if(listeningPlayer.active){listeningPlayer.stop();updateListeningControls(prompt);return;}
   state.autoplayBlocked=false;
   // During the two-voice passage the guide listens along instead of talking.
   listeningPlayer.play(listeningAudioUrl(prompt.listening.id),event=>{
     if(state.route!=='conversation'||state.current?.currentPrompt!==prompt)return;
     if(event==='blocked'){if(auto){state.autoplayBlocked=true;render();return;}event='error';}
     if(event==='start'){support.starts++;state.conditions.localAudioPlayed=true;state.current.conditions.localAudioPlayed=true;}
     if(event==='complete')support.completions++;
     if(event==='error')support.audioIssue=true;
     updateListeningControls(prompt);checkpointListening();
   });
   updateListeningControls(prompt);return;
 }else if(action==='show-listening-text'){
   if(state.studentSite)return toggleStudentText();
   support.transcriptShown=true;
   const transcript=$('#passage-text'),toggle=$('[data-action="show-listening-text"]');
   if(transcript)transcript.hidden=false;
   if(toggle){toggle.textContent='Passage text shown';toggle.setAttribute('aria-expanded','true');}
   if(!state.conditions.questionTextVisible){
     state.conditions.questionTextVisible=true;state.conditions.captionsRevealed=true;
     state.current.conditions.questionTextVisible=true;state.current.conditions.captionsRevealed=true;
     render();$('[data-action="show-listening-text"]')?.focus({preventScroll:true});
   }
 }else if(action==='audio-issue'){
   listeningPlayer.stop();support.audioIssue=true;
   notify('Try replaying the clip, show the passage text, or choose a no-answer option.');
 }
 updateListeningControls(prompt);checkpointListening();
}
async function readQuestion(repeat=false){
 if(!state.current?.currentPrompt||state.current.currentPrompt.listening||state.speaking)return;const id=state.current.id,promptId=state.current.currentPrompt.id;if(repeat){state.conditions.repeatCount=(state.conditions.repeatCount||0)+1;state.current.conditions.repeatCount=(state.current.conditions.repeatCount||0)+1;}state.speaking=true;render();
 try{const result=await speakSpanish(state.current.currentPrompt.es);if(state.route!=='conversation'||state.current?.id!==id||state.current?.currentPrompt?.id!==promptId)return;if(result.spoken){state.conditions.localAudioPlayed=true;state.current.conditions.localAudioPlayed=true;}else{state.voiceOn=false;state.conditions.captionsRevealed=true;state.conditions.questionTextVisible=true;state.current.conditions.captionsRevealed=true;state.current.conditions.questionTextVisible=true;notify('A local Spanish voice could not play. The written question is available.');}}
 catch{state.conditions.captionsRevealed=true;state.conditions.questionTextVisible=true;state.current.conditions.captionsRevealed=true;state.current.conditions.questionTextVisible=true;}
 finally{state.speaking=false;if(state.route==='conversation'&&state.current?.id===id&&state.current.currentPrompt?.id===promptId)render();}
}
function cancelLocalAnswer(retainSubmitted=false){
  if(retainSubmitted && state.pendingSpeech){state.current=state.pendingSpeech.session;state.conditions=state.pendingSpeech.conditions;state.questionStartedMs=state.pendingSpeech.atMs;}
  state.pendingSpeech=null;
  state.answerCapture?.cancel();state.answerCapture=null;
  state.speechRequest?.abort();state.speechRequest=null;
}
async function beginLocalAnswer(){
  if(!media.recording||state.answerCapture||state.speaking||!readyForListeningReply(state.current?.currentPrompt))return;
  const prompt=state.current.currentPrompt;
  listeningPlayer.stop();state.busy=true;
  if(state.studentSite){stopCallBeats();render();}
  try{
    const capture=await startAnswerCapture(media.stream,()=>{
      if(state.answerCapture!==capture)return;
      if(state.studentSite)render();
      else notify('The 45-second answer is ready to submit. The interview recording continues.');
    });
    if(state.route!=='conversation'||state.current?.currentPrompt!==prompt||!media.recording){capture.cancel();return;}
    state.answerCapture=capture;
  }catch{state.localSpeechAvailable=false;notify('Answer transcription is unavailable. You can continue with the interview recording.');}
  finally{state.busy=false;if(state.route==='conversation')render();}
}
async function sendReply(kind){
  if(state.busy||state.speaking||!state.current||state.current.complete)return;
  const unfamiliar=['unknown','not-learned'].includes(kind);
  let advanced=false;
  if(state.studentSite){
    solPlayer.stop();stopCallBeats();state.replying=true;
    // A kind smile and nod when the student says a question is unfamiliar.
    if(unfamiliar){guideCue='encouraging';callGuide()?.setState('encouraging');}
  }
  const original=state.current, text=original.conditions?.responseMode==='recording'?'':state.draft.trim();
  if(kind==='send'&&!text&&!(state.mode==='practice'&&media.recording)){notify('Choose a reply or enter a response.');return;}
  if(kind==='send'&&!readyForListeningReply(original.currentPrompt)){notify('Play the full clip or show the passage text before answering.');return;}
  const atMs=Math.round(performance.now()-state.started);
  const submittedKind=kind==='send'?(state.sampleId?'sample':text?'typed':'recorded'):kind;
  const nextConditions={...state.conditions,localAudioPlayed:false,repeatCount:0,questionTextVisible:state.setupDisplay==='text',captionsRevealed:false};
  const prepare=speech=>{
    const next=respond(original,{kind:submittedKind,sampleId:state.sampleId||undefined,text:text||undefined,atMs,speech});
    const turn=next.turns.at(-1);
    turn.startedAtMs=state.questionStartedMs;
    turn.conditions={promptDisplay:state.setupDisplay,questionTextVisible:state.conditions.questionTextVisible,localAudioPlayed:state.conditions.localAudioPlayed,
      captionsRevealed:state.conditions.captionsRevealed,repeatCount:state.conditions.repeatCount||0};
    return next;
  };
  listeningPlayer.stop();state.busy=true;
  try{
    let speech;
    if(submittedKind==='recorded' && state.answerCapture){
      const request=new AbortController(),capture=state.answerCapture,speechStarted=performance.now();
      state.speechRequest=request;
      // An answer submitted before a deadline or interruption remains in the saved interview.
      state.pendingSpeech={session:prepare(unavailableSpeech()),atMs,conditions:nextConditions};
      if(state.journalActive)checkpointCurrent(atMs).catch(e=>{state.recordingWarning=e.message;});
      render();
      try{speech=await transcribeAnswer(await capture.finish(),request.signal);}
      catch{speech=unavailableSpeech();if(!request.signal.aborted)notify('The interview recording was kept. The local recognizer could not transcribe this answer.');}
      finally{capture.cancel();if(state.answerCapture===capture)state.answerCapture=null;if(state.speechRequest===request)state.speechRequest=null;}
      if(request.signal.aborted||state.current!==original||state.route!=='conversation'||state.finishing||state.pausing)return;
      // Refund local transcription wait (capped at 60s total) without shifting MediaRecorder chapter timestamps.
      state.speechWaitMs=Math.min(60000,(state.speechWaitMs||0)+Math.min(24000,Math.max(0,performance.now()-speechStarted)));
    }else if(state.answerCapture){cancelLocalAnswer();}
    const next=prepare(speech);
    state.pendingSpeech=null;state.current=next;
    const existing=state.sessions.findIndex(s=>s.id===next.id);if(existing>=0)state.sessions[existing]=next;
    state.questionStartedMs=Math.round(performance.now()-state.started);
    state.draft='';state.sampleId=null;state.conditions=nextConditions;
    if(state.journalActive)await checkpointCurrent();
    // A student receipt follows the final recording save. Keep the last turn in
    // the recovery journal while the recorder seals its final clip.
    if(!state.studentSite || !next.complete)await saveSession(next);
    if(state.finishing||state.pausing||state.route!=='conversation')return;
    if(next.complete){
      if(state.studentSite&&next.earlyFinish){
        await thankStudent();
        if(state.finishing||state.pausing||state.route!=='conversation'||state.current!==next)return;
      }
      await completeConversation(next.reason||'finished');
    }
    else{advanced=true;render();if(!state.studentSite)announce('Next question.');}
  }catch(e){notify(`Answer not submitted: ${e.message}`);}
  finally{
    state.busy=false;state.replying=false;
    if(state.studentSite&&!advanced)guideCue=null;
    if(state.route==='conversation'&&!state.finishing){
      if(state.studentSite&&advanced)askAloud({unfamiliar});else render();
      if(!state.studentSite && (state.voiceOn||state.setupDisplay==='audio-first'))readQuestion();
    }
  }
}
// Two "unfamiliar" answers in a row: the guide smiles, says thank you, and the call ends.
const EARLY_THANKS_MS=2600;
async function thankStudent(){
 guideCue='thanks';
 callGuide()?.setState('encouraging');
 render();
 announce(`${studentGuide(chosenGuideId(state)).name} says thank you. Your conversation is finishing.`);
 await new Promise(resolve=>setTimeout(resolve,EARLY_THANKS_MS));
 guideCue=null;
}
async function completeConversation(reason='ended'){
 if(!state.current||state.finishing||state.pausing)return;if(state.studentSite){solPlayer.stop();stopCallBeats();}state.finishing=true;listeningPlayer.stop();clearInterval(state.timer);clearCheckpointTimer();state.timer=null;cancelSpeech();state.speaking=false;
 cancelLocalAnswer(true);
 const recordingPromise=media.stop();state.current=finishSession(state.current,reason);state.current.durationMs=Math.round(performance.now()-state.started);state.capturePausedElapsed=state.current.durationMs;state.route='saving';render();
 try{const recording=await recordingPromise;if(state.journalActive){await checkpointCurrent();const summary=await recovery.finish({partial:!recording});state.current=withRecordingMetadata(state.current,summary);if(!summary.persistent)state.recordingWarning='Saved media remains in this browser. Open recording recovery to retry the local upload.';}else if(recording?.blob?.size){const saved=await repo.saveRecording(state.current.id,recording.blob);state.current.hasRecording=true;state.current.recordingPersistent=saved.persistent;state.current.recordingType=recording.mimeType;if(!saved.persistent)state.recordingWarning='Video is temporary in this tab. Download it before closing.';}}
 catch(e){state.current.mediaIssue=e.message;state.recordingWarning=`Recording needs recovery. ${e.message}`;}
 await releaseMedia();state.cameraReady=false;const i=state.sessions.findIndex(s=>s.id===state.current.id);if(i>=0)state.sessions[i]=state.current;const saved=await saveSession(state.current);
 if(state.journalActive&&saved){try{await recovery.confirmCommitted(state.current.id,state.current);}catch(e){state.recordingWarning=`Keep the browser recovery copy until uploads and session metadata are confirmed. ${e.message}`;}}
 state.journalActive=false;await recovery.release().catch(()=>{});await refreshRecoveries();state.finishing=false;state.route='complete';render();window.scrollTo(0,0);
}
function downloadText(name,text){const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function migrateBrowser(){
 const rows=await browserRepo.list();if(!rows.length)return notify('No older browser sessions were found.');if(!confirm(`Copy ${rows.length} sessions and available recordings into this computer’s shared local queue? Original browser records remain.`))return;
 await refreshSessions();const result=await migrateBrowserSessions({browserRepository:browserRepo,serverRepository:repo,normalizeSession,scope:'/'});await refreshSessions();render();notify(`Copied ${result.copied} sessions and ${result.mediaCopied} recordings. ${result.mediaPending?`${result.mediaPending} recordings need another copy attempt; originals remain in this browser.`:`${result.skipped} sessions already present. Originals were kept.`}`);
}
function updateIssues(){
 const s=activeReview(),container=$('#decision-issues');
 if(!s||!container)return;
 const proposed=s.review.proposedPlacement??s.review.placement;
 const issues=getDecisionIssues(s,proposed,{saving:true});
 container.innerHTML=issues.map(issue=>`<p>${esc(issue)}</p>`).join('');
 const button=$('[data-action="save-decision"]');
 if(button){button.disabled=issues.length>0||(!proposed&&!s.review.placement);button.setAttribute('aria-describedby','decision-issues');}
}
function setupReset(mode){state.mode=mode;state.setupName=null;state.setupMinutes='4';state.setupDisplay='text';}
function rememberedStudentId(){
 try{const id=sessionStorage.getItem(STUDENT_ATTEMPT_KEY);return isStudentId(id)?id:null;}catch{return null;}
}
function rememberedInvitedId(){
 try{const id=localStorage.getItem(STUDENT_ATTEMPT_KEY+':invited');return isStudentId(id)?id:null;}catch{return null;}
}
function forgetStudentAttempt(){try{sessionStorage.removeItem(STUDENT_ATTEMPT_KEY);localStorage.removeItem(STUDENT_ATTEMPT_KEY+':invited');}catch{}}
async function waitForStudentLease(id, work){
 let deadline;
 for(;;){
   try{return await work();}catch(error){
     if(error.code!=='RECOVERY_LEASE_BUSY')throw error;
     const expires=(await recovery.get(id))?.lease?.expiresAt;
     if(!Number.isFinite(expires))throw error;
     // A reloaded page may disappear before its last IndexedDB write releases the lease.
     // Give that lease one lifetime. An active second tab continues to own its recording.
     deadline??=Math.min(expires+250,Date.now()+16000);
     if(Date.now()>=deadline || expires>deadline)throw Error('This recording is active in another tab. Close that tab or continue your conversation there.');
     const button=$('[data-action="begin-resume"],[data-action="finish-recovery"]');
     if(button){button.disabled=true;button.textContent='Reconnecting to your recording…';}
     await new Promise(resolve=>setTimeout(resolve,Math.max(50,Math.min(600,expires-Date.now()+20))));
   }
 }
}
// The chosen guide says hello, with lip sync, on the welcome screen or in the speaker check.
function greetingGuide(){
 const picked=$('.guide-option input:checked')?.closest('.guide-option')?.querySelector('[data-guide-slot]');
 return guideMounts.get(picked||$('.speaker-guide'));
}
function playGreeting(){
 const button=$('[data-action="play-greeting"]');
 if(!button)return;
 const guideId=chosenGuideId(state),name=studentGuide(guideId).name,clip=guideClip(guideId,'greeting'),face=greetingGuide();
 const update=()=>{
   if(!button.isConnected)return;
   const playing=solPlayer.active,label=button.querySelector('span:last-child');
   if(label)label.textContent=playing?'Stop greeting':'Hear '+name;
   button.setAttribute('aria-pressed',String(playing));button.setAttribute('aria-label',playing?'Stop greeting':`Hear ${name}’s greeting`);
 };
 if(solPlayer.active){solPlayer.stop();face?.stop();update();return;}
 solPlayer.play(clip.url,event=>{update();if(event==='error')notify('The greeting could not play. Check your sound settings and try again.');});
 if(face&&solPlayer.active)face.speak(guideAudio.element,clip.text,{then:'idle'});
 update();
}
function unlockGuideAudio(){
 solPlayer.stop();listeningPlayer.stop();
 guideAudio.unlock(guideClip(chosenGuideId(state),'greeting').url);
 passageAudio.unlock(listeningAudioUrl(LISTENING_ACTIVITIES[0].id));
}
function chooseGuide(id){
 const guideId=studentGuideId(id);
 if(guideId===state.guideId)return;
 solPlayer.stop();
 for(const option of document.querySelectorAll('.guide-option [data-guide-slot]'))guideMounts.get(option)?.stop();
 state.guideId=guideId;
 try{sessionStorage.setItem(GUIDE_CHOICE_KEY,guideId);}catch{}
 const root=$('#student-content');if(root)updateGuidePicker(root,guideId);
 const picked=$('.guide-option input:checked')?.closest('.guide-option')?.querySelector('[data-guide-slot]');
 guideMounts.get(picked)?.setState('greeting');
 announce(`${studentGuide(guideId).name} is your guide.`);
}
function playStudentQuestion({auto=false}={}){
 const session=state.current,prompt=session?.currentPrompt;
 if(!prompt || prompt.listening || state.route!=='conversation' || state.answerCapture || state.busy)return;
 if(!auto)stopCallBeats();
 if(solPlayer.active){solPlayer.stop();render();return;}
 const replay=state.conditions.localAudioPlayed,clip=guideClip(chosenGuideId(state),prompt.id);
 state.autoplayBlocked=false;
 solPlayer.play(clip.url,event=>{
   if(state.route!=='conversation'||state.current?.currentPrompt!==prompt)return;
   if(event==='start'){
     if(replay){state.conditions.repeatCount++;session.conditions.repeatCount++;}
     state.conditions.localAudioPlayed=true;session.conditions.localAudioPlayed=true;
   }
   if(event==='blocked'){
     // The browser kept the sound off. Leave the Play button; the question text stays hidden.
     callGuide()?.stop();
     if(auto){state.autoplayBlocked=true;render();return;}
     event='error';
   }
   if(event==='error'){
     state.collapsedStudentText=null;
     state.conditions.captionsRevealed=true;state.conditions.questionTextVisible=true;
     session.conditions.captionsRevealed=true;session.conditions.questionTextVisible=true;
     notify('The audio could not play. You can read the question in Spanish.');
   }
   checkpointListening();render();
 });
 // The guide lip syncs while the clip plays, then listens for the answer.
 if(solPlayer.active)callGuide()?.speak(guideAudio.element,clip.text,{then:'listening'});
 render();
}
async function restoreStudentAttempt(){
 const inInvitation=state.invitationId!==null;
 const id=inInvitation?state.invitationId:rememberedStudentId();
 const unavailable=message=>{state.invitationMessage=message;state.route='invitation-unavailable';render();};
 if(inInvitation&&!isStudentId(id)){unavailable('This link is incomplete. Ask your teacher for your original placement invitation.');return;}
 if(!id){state.route='intake';render();return;}
 state.allowNewAttempt=false;
 try{
   const saved=await repo.getStudentAttempt(id);
   if(inInvitation && !saved?.conditions?.invited){unavailable('This invitation could not be found. Open the link your teacher gave you or ask for a new one.');return;}
   state.invitedSession=saved?.conditions?.invited?saved:null;
   const draft=await recovery.get(id);
   if(saved){
     state.current=saved;state.sessions=[saved];revisions.set(id,saved.revision);
     confirmedSessions.set(id,structuredClone(saved));
   }
   if(studentRecoveryNeeded(saved,draft)){
     if(saved?.complete && saved.hasRecording && saved.recordingPersistent){
       try {
         await recovery.confirmCommitted(id,saved);
         state.recoveries=[];state.recoveryId=null;state.recoveryDraft=null;state.storageWarning='';state.recordingWarning='';
         state.route='complete';render();return;
       }catch{ /* The journal still has clips to preserve or confirm. */ }
     }
     state.recoveries=[draft];await openRecovery(id);return;
   }
   state.recoveries=[];state.storageWarning='';state.recordingWarning='';
   if(saved?.complete){if(rememberedInvitedId()===id)try{localStorage.removeItem(STUDENT_ATTEMPT_KEY+':invited');}catch{}state.route='complete';render();return;}
   if(state.invitedSession){
     if(!saved.conditions.studentStarted || (!saved.turns.length && !saved.recordingAttemptId && !saved.hasRecording && (rememberedStudentId()===id || rememberedInvitedId()===id))){
       state.route='intake';render();return;
     }
     unavailable('This invitation already has a conversation in progress. Return to the original tab and device to continue, or ask your teacher for help.');return;
   }
   if(!saved||!saved.turns.length){
     forgetStudentAttempt();state.current=null;state.route='intake';render();return;
   }
   state.allowNewAttempt=true;state.route='recovery';state.recordingWarning='There is no recording checkpoint in this browser. Your already saved answers will stay on this computer.';render();
 }catch{
   if(inInvitation){unavailable('Your invitation could not be loaded. Keep this link and try again when the local service is available.');return;}
   state.route='recovery';state.recordingWarning='The saved conversation is temporarily unavailable. Keep this tab open and try again.';render();
 }
}
async function retryStudentSave(){
 if(state.route==='complete' && state.current && state.storageWarning){
   // A reply can be lost after the server has already written the final recording.
   let confirmed;
   try{confirmed=await repo.getStudentAttempt(state.current.id);}catch{}
   if(confirmed?.complete && confirmed.hasRecording && confirmed.recordingPersistent){
     state.current=confirmed;confirmedSessions.set(confirmed.id,structuredClone(confirmed));
     revisions.set(confirmed.id,confirmed.revision);state.storageWarning='';
   }else if(!await saveSession(state.current)){
     if(state.recoveries.some(d=>d.id===state.current.id))await openRecovery(state.current.id);
     else render();
     return;
   }
 }
 const current=state.current;
 if(current?.id && state.recoveries.some(d=>d.id===current.id)){
   if(current.complete && current.hasRecording && current.recordingPersistent && confirmedSessions.get(current.id)?.complete){
     try{
       await waitForStudentLease(current.id,()=>recovery.confirmCommitted(current.id,current));
       await refreshRecoveries();state.recordingWarning='';state.route='complete';render();return;
     }catch{ /* Retain the journal and show the available recovery actions below. */ }
   }
   await openRecovery(current.id);return;
 }
 if(!state.serviceReady){
   state.serviceReady=await storageReady();
   if(!state.serviceReady){notify('The local placement service is unavailable. Keep this tab open and try again.');return;}
 }
 await restoreStudentAttempt();
}
document.addEventListener('play',event=>{
 if(!['review','guide','huerto'].includes(state.route)||!event.target.matches?.('audio,video'))return;
 for(const player of document.querySelectorAll('main audio, main video'))if(player!==event.target&&!player.paused)player.pause();
},true);
document.addEventListener('click',async event=>{
 const b=event.target.closest('[data-action]');if(!b||b.disabled)return;event.preventDefault();const action=b.dataset.action;if(action==='student-help'){$('#student-help')?.showModal();return;}
 // Inside the tap itself, so the guide may speak later without another tap (Safari).
 if(state.studentSite&&['begin-session','begin-resume'].includes(action)&&!state.finishing&&!state.starting)unlockGuideAudio();
 if(state.finishing||state.starting||(state.busy&&!(['end-session','student-finish','student-submit'].includes(action)&&state.speechRequest)))return;
 try{
  if(action==='student-question')return playStudentQuestion();
  if(action==='student-reconnect'){
    b.disabled=true;
    state.serviceReady=await storageReady();
    state.storageWarning=state.serviceReady?'':publicDemo?'Allow this site to use browser storage, then try again.':'The placement service is still offline. Keep this page open and try again.';
    render();return;
  }
  if(action==='play-greeting')return playGreeting();
  if(action==='student-finish'){$('#finish-dialog')?.showModal();return;}
  if(action==='student-submit'){$('#finish-dialog')?.close();return await completeConversation('ended');}
  if(action==='student-new'){if(state.invitationId!==null)return;forgetStudentAttempt();forgetAbout();state.invitedSession=null;state.current=null;state.recoveryId=null;state.recoveryDraft=null;state.recoveries=[];state.recordingWarning='';state.storageWarning='';state.allowNewAttempt=false;await navigate('intake');return;}
  if(action==='student-retry-save'){b.disabled=true;try{await retryStudentSave();}finally{if(b.isConnected)b.disabled=false;}return;}
  if(action==='copy-invitation'){
    const link=location.origin+'/?invitation='+encodeURIComponent(b.dataset.id);
    try{await navigator.clipboard.writeText(link);notify('Placement link copied.');}
    catch{const input=document.createElement('input');input.readOnly=true;input.value=link;input.setAttribute('aria-label','Student invitation link');b.after(input);input.select();}
    return;
  }
  if(action==='reset-invitation'){
    const s=activeReview();
    if(!s||s.id!==b.dataset.id||!s.conditions?.invited||s.complete||s.turns.length||s.hasRecording)return;
    s.conditions.studentStarted=false;
    const saved=await saveSession(s);
    notify(saved?'Invitation reset. The student can reopen the same link.':'Could not reset this invitation.');
    render();return;
  }
  if(action==='open-recovery')await openRecovery(b.dataset.id);
  if(action==='export-interview')await exportInterview(b);
  if(action==='refresh-recoveries'){await refreshRecoveries();if(state.recoveryId)await openRecovery(state.recoveryId);else render();}
  if(action==='prepare-resume'){await openRecovery(b.dataset.id);if(!state.recoveryBlockReason){state.studentConsent=false;state.route='resume';render();window.scrollTo(0,0);}}
  if(action==='begin-resume')await resumeConversation();
  if(action==='retry-recovery'||action==='finish-recovery')await retryRecovered(b.dataset.id,action==='finish-recovery');
  if(action==='discard-recovery')await discardRecovery(b.dataset.id);
  if(action==='download-recovery-clip')await downloadRecoveryClip(b.dataset.id,b.dataset.segment);
  if(action==='choose-clip'){selectedClips.set(b.dataset.id,b.dataset.segment);await loadRecording(b.dataset.id);}
  if(action==='run-evaluation'){await refreshSessions();render();notify('Local benchmark checks complete.');}
  if(action==='load-benchmarks'){for(const c of BENCHMARK_SUITE.cases)await copyBenchmark(c.id);render();notify('Invented benchmark cases copied. Existing reviews were kept.');}
  if(action==='review-benchmark'){const s=await copyBenchmark(b.dataset.case);state.reviewId=s.id;await navigate('review');}
  if(action==='export-evaluation-json'){const run=state.evaluationRun||evaluateSuite({sessions:[...confirmedSessions.values()]});downloadText('habla-local-evaluation.json',JSON.stringify({generatedAt:new Date().toISOString(),...run},null,2));}
  if(action==='export-evaluation-text')downloadText('habla-local-evaluation.txt',formatEvaluationReport(state.evaluationRun||evaluateSuite({sessions:[...confirmedSessions.values()]})));
  if(action==='nav')return await navigate(b.dataset.route);
  if(action==='choose'){state.selected=b.dataset.id;state.setupName=null;render();}
  if(action==='start-setup'){state.studentEntry=true;state.intakeRegistered=true;await navigate('intake');}
  if(action==='start-intake'&&state.intakeRegistered){setupReset(state.studentSite?'practice':'demo');state.setupDisplay='audio-first';if(state.studentSite){state.aboutNote=false;state.aboutMissing=[];await navigate('about');}else await navigate('setup');}
  if(action==='about-continue'&&state.studentSite&&state.route==='about'){
    rememberAbout();
    const {report,missing}=readReport(state.aboutDraft);
    state.aboutMissing=missing;
    if(!report){render();$('[aria-invalid="true"]')?.focus();return;}
    state.studentReport=report;
    if(startsInSpanish1(report)){state.aboutNote=true;render();$('#main')?.focus({preventScroll:true});return;}
    await navigate('setup');
  }
  if(action==='about-anyway'&&state.studentSite)await navigate('setup');
  if(action==='about-change'&&state.studentSite){state.aboutNote=false;render();$('#about-years')?.focus();}
  if(action==='practice-setup'){state.studentEntry=false;setupReset('practice');await navigate('setup');}
  if(action==='begin-demo'){setupReset('demo');await startSession();}
  if(action==='set-mode'){if(state.cameraReady){await releaseMedia();state.cameraReady=false;}state.mode=b.dataset.mode;state.mediaError='';render();}
  if(action==='enable-media'){
    const screen=state.route;
    if(state.studentSite){solPlayer.stop();state.studentConsent=Boolean($('#record-consent')?.checked);}
    b.disabled=true;b.textContent='Connecting devices…';state.cameraReady=false;
    const start=$('[data-action="begin-session"],[data-action="begin-resume"]');if(start)start.disabled=true;
    await releaseMedia();const requested=media;
    try{
      await requested.open({camera:true});
      if(media!==requested || state.route!==screen){await requested.dispose();return;}
      state.cameraReady=true;state.mediaError='';
    }catch(error){if(media!==requested || state.route!==screen)return;state.cameraReady=false;state.mediaError=error.message;}
    render();
  }
  if(action==='begin-session')await startSession();
  if(action==='select-reply'){const o=getResponseOptions(state.current).find(o=>o.id===b.dataset.id);if(o){state.sampleId=o.id;state.draft=o.text;scheduleCheckpoint();render();}}
  if(action==='send-reply'){if(state.current?.conditions?.responseMode==='recording' && state.localSpeechAvailable && !state.answerCapture)await beginLocalAnswer();else await sendReply('send');}
  if(action==='record-only'){cancelLocalAnswer();await sendReply('send');}if(action==='unknown')await sendReply('unknown');if(action==='not-learned')await sendReply('not-learned');
  if(['play-listening','show-listening-text','audio-issue'].includes(action))handleListening(action);
  if(action==='repeat'&&!state.answerCapture)await readQuestion(true);
  if(action==='show-question'){if(state.studentSite)return toggleStudentText();state.conditions.questionTextVisible=true;state.conditions.captionsRevealed=true;state.current.conditions.captionsRevealed=true;state.current.conditions.questionTextVisible=true;render();checkpointListening();}
  if(action==='toggle-voice'&&!state.answerCapture){state.voiceOn=!state.voiceOn;if(state.voiceOn)await readQuestion();else{cancelSpeech();state.speaking=false;render();}}
  if(action==='end-session'&&confirm('End this conversation and save collected answers?'))await completeConversation();
  if(action==='open-review'){state.reviewId=b.dataset.id;await navigate('review');}
  if(action==='mark'){const s=activeReview();if(b.dataset.mark)s.review.marks[b.dataset.turn]=b.dataset.mark;else delete s.review.marks[b.dataset.turn];await saveSession(s);render();}
  if(action==='save-decision'){
    const s=activeReview(),proposed=canonicalCourse(s.review.proposedPlacement??s.review.placement);
    const issues=getDecisionIssues(s,proposed,{saving:true});
    if(issues.length){updateIssues();notify(issues[0]);return;}
    b.disabled=true;
    const draft=structuredClone(s);
    draft.review.placement=proposed;
    draft.review.proposedPlacement=proposed;
    const saved=await saveSession(draft,{decision:true});
    if(saved)s.review.placement=proposed;
    const success=proposed?(s.mode==='demo'?'Example decision saved on this computer.':'Final decision saved on this computer.'):'Decision cleared. Your observations are saved.';
    notify(saved?success:'The decision could not be saved. Your proposed course is still in the review.');
    render();
  }
  if(action==='export-report'){const s=activeReview();downloadText(`case-h-${s.learner.name.replace(/[^a-z0-9-]/gi,'-')}-review.txt`,exportReport(s));notify('Review exported.');}
  if(action==='seek')await playAtTimestamp(state.reviewId,Number(b.dataset.time));
  if(action==='jump')document.getElementById(b.dataset.target)?.scrollIntoView({behavior:'smooth',block:'start'});
  if(action==='refresh-queue'){await saveTail;let discard=false;if(refreshGuard.dirty){if(!confirm('Discard unsaved edits and reload the local queue? Export the review first to keep a copy.'))return;discard=true;}await refreshSessions({discard});render();notify('Local queue refreshed.');}
  if(action==='delete-session'&&confirm('Delete this session and its recording from this computer? This cannot be undone.')){await saveTail;await repo.remove(state.reviewId,revisions.get(state.reviewId));await recovery.discard(state.reviewId).catch(()=>{});state.sessions=state.sessions.filter(s=>s.id!==state.reviewId);revisions.delete(state.reviewId);confirmedSessions.delete(state.reviewId);refreshGuard.forget(state.reviewId);state.reviewId=null;render();notify('Session and local recording deleted.');}
  if(action==='reset-examples'&&confirm('Restore the three invented examples? Their example decisions will reset. Practice sessions remain.')){for(const profile of SCENARIOS){const s=seedSession(profile.id);const i=state.sessions.findIndex(x=>x.id===s.id);if(i>=0)state.sessions[i]=s;await saveSession(s,{decision:true});}render();notify('Invented examples restored.');}
  if(action==='migrate-browser')await migrateBrowser();
 }catch(e){notify(`Could not finish: ${e.message}`);if(action==='refresh-queue'||action==='delete-session'){state.storageWarning=e.message;render();}}
});
document.addEventListener('submit',async event=>{
 if(event.target.id!=='invite-form')return;
 event.preventDefault();
 const name=$('#invite-name').value.trim(), prior=$('#invite-courses').value.trim();
 if(!name){$('#invite-name').focus();return;}
 const button=event.target.querySelector('[type=submit]');button.disabled=true;
 try{
   const invitation=newSession({mode:'practice',name,coursework:{...emptyCoursework(),priorCourses:prior},
     conditions:{entry:STUDENT_ENTRY,responseMode:'recording',promptDisplay:'audio-first',questionTextVisible:false,invited:true}});
   invitation.learner.background='Student placement invitation';
   if(!await saveSession(invitation)){notify('The invitation could not be saved. Try again.');return;}
   state.reviewId=invitation.id;await navigate('review');notify('The student invitation is ready on this computer.');
 }finally{if(button.isConnected)button.disabled=false;}
});
// Keeps the "About you" answers through a re-render or a reload of this tab.
function rememberAbout(){
 const root=$('.about-form');if(!root)return;
 state.aboutDraft={years:$('#about-years')?.value||'',lastCourse:$('#about-course')?.value||'',lastSchool:$('#about-school')?.value||'',homeSpanish:root.querySelector('input[name="homeSpanish"]:checked')?.value||''};
 try{sessionStorage.setItem(REPORT_DRAFT_KEY,JSON.stringify(state.aboutDraft));}catch{}
}
// Clears them when the next student starts on this computer.
function forgetAbout(){state.aboutDraft={};state.studentReport=null;state.aboutMissing=[];state.aboutNote=false;try{sessionStorage.removeItem(REPORT_DRAFT_KEY);}catch{}}
document.addEventListener('input',event=>{
 const el=event.target;if(el.id==='learner-name')state.setupName=el.value;
 if(state.studentSite&&state.route==='about'&&el.closest?.('.about-form'))rememberAbout();
 if(el.id==='answer'){state.draft=el.value;state.sampleId=null;if($('#answer-kind'))$('#answer-kind').textContent='Custom and recorded replies need teacher assessment.';document.querySelectorAll('.reply-option').forEach(b=>{b.classList.remove('selected');b.setAttribute('aria-pressed','false');});scheduleCheckpoint();}
 if(el.id==='queue-search'){state.queueSearch=el.value;$('#queue-items').innerHTML=queueRows();}
 const s=activeReview();if(state.route!=='review'||!s)return;
 if(el.id==='review-notes'){s.review.notes=el.value;saveReview();updateIssues();}
 if(el.id==='repeat-rationale'){s.review.context.repeatRationale=el.value;saveReview();updateIssues();}
 if(el.dataset.transcript){const t=s.turns.find(t=>t.id===el.dataset.transcript);if(t){t.transcript=el.value;saveReview();}}
 if(el.dataset.reviewCoursework){const key=el.dataset.reviewCoursework;s.learner.coursework[key]=key==='years'?(el.value===''?null:Number(el.value)):el.value;teacherEdited(s,key,el);saveReview();updateIssues();}
});
document.addEventListener('change',async event=>{
 const el=event.target;
 if(state.studentSite&&state.route==='about'&&el.closest?.('.about-form')){rememberAbout();return;}
 if(el.name==='student-guide'&&state.studentSite&&state.route==='intake'){chooseGuide(el.value);return;}if(el.id==='profile'){state.selected=el.value;state.setupName=scenario(state.selected).name;render();}
 if(el.id==='duration')state.setupMinutes=el.value;if(el.id==='prompt-display')state.setupDisplay=el.value;
 if(el.id==='record-consent'&&state.studentSite){
   state.studentConsent=el.checked;
   const start=$('[data-action="begin-session"],[data-action="begin-resume"]');
   if(start)start.disabled=!state.cameraReady||!state.studentConsent||!state.serviceReady;
 }
 if(el.id==='intake-registration'){state.intakeRegistered=el.value==='complete';render();$('#intake-registration')?.focus();}
 if(el.id==='queue-filter'){state.queueFilter=el.value;$('#queue-items').innerHTML=queueRows();}
 if(state.route!=='review')return;const s=activeReview();if(!s)return;
 if(el.id==='placement'){s.review.proposedPlacement=el.value;await saveReview();render();}
 if(el.id==='intake-year'){
   if(!el.validity.valid){el.reportValidity();return;}
   const year=el.value===''?null:Number(el.value);if(s.review.intakeStartYear!==year)s.review.literatureConfirmedFor=null;
   s.review.intakeStartYear=year;await saveReview();render();
 }
 if(el.id==='confirm-offering'){s.review.literatureConfirmedFor=el.checked?s.review.intakeStartYear:null;await saveReview();render();}
 if(el.dataset.clipCheck && el.dataset.session===s.id){
   if(el.dataset.clipCheck.startsWith('whole:'))s.review.wholeMediaHash=el.dataset.clipCheck.slice(6);
   s.review.clipChecks??={};
   if(el.value)s.review.clipChecks[el.dataset.clipCheck]=el.value;else delete s.review.clipChecks[el.dataset.clipCheck];
   await saveReview();render();
 }
 if(el.id==='context-status'){s.review.context.status=el.value;await saveReview();render();}
 if(el.id==='no-prior-experience'){s.review.noPriorExperienceConfirmed=el.checked;await saveReview();render();}
 if(el.dataset.criterion){s.review.criteria[el.dataset.criterion]=el.value;s.review.criteriaSources[el.dataset.criterion]=el.value==='unassessed'?'unassessed':'teacher';await saveReview();render();}
 if(el.dataset.skill){s.review.scores[el.dataset.skill]=el.value?Number(el.value):null;await saveReview();}
 if(el.dataset.reviewCoursework){const key=el.dataset.reviewCoursework;s.learner.coursework[key]=key==='years'?(el.value===''?null:Number(el.value)):el.value;teacherEdited(s,key,el);await saveReview();updateIssues();}
});
window.addEventListener('beforeunload',e=>{if(state.current&&!state.current.complete&&state.route==='conversation'){e.preventDefault();e.returnValue='';}});
window.addEventListener('pagehide',()=>{listeningPlayer.stop();solPlayer.stop();micMeter.stop();cancelLocalAnswer(true);cancelSpeech();const stopping=media.stop();media.dispose();stopping.finally(()=>recovery.release()).catch(()=>{});});
function seedSession(id){const s=normalizeSession(makeDemoSession(id));s.id=`example-${id}`;s.seededExample=true;s.conditions.responseMode='example';s.learner.coursework=structuredClone(sampleCoursework[id]);s.turns=s.turns.map((t,i)=>({...t,id:`${s.id}-t${i+1}`}));return s;}
async function storageReady(){
 try{
   if(publicDemo)return await repo.ready();
   const result=await fetch('/api/status');
   return result.ok && (await result.json()).storage==='local-server';
 }catch{return false;}
}
async function boot(){
 const params=new URLSearchParams(location.search);
 try{state.localSpeechAvailable=Boolean(!publicDemo && globalThis.AudioWorkletNode && (await (await fetch('/api/speech/status')).json()).available);}catch{state.localSpeechAvailable=false;}
 if(state.studentSite){
   state.studentEntry=true;state.standaloneEntry=true;state.route='intake';state.mode='practice';
   state.serviceReady=await storageReady();
   if(!state.serviceReady)state.storageWarning=publicDemo?'Allow browser storage to save a practice interview on this device.':'The placement service is offline. Reopen this page after the service is available.';
   await restoreStudentAttempt();return;
 }
 document.title='Placement studio | Pomfret World Languages';
 state.standaloneEntry=params.get('entry')==='sundial';
 if(params.get('view')==='listening')state.route='guide';
 if(params.get('view')==='huerto')state.route='huerto';
 if(state.standaloneEntry){state.studentEntry=true;state.route='intake';}
 try{
  await refreshSessions();
  if(!state.sessions.length){for(const profile of SCENARIOS){const s=seedSession(profile.id);await saveSession(s);}}
 }catch(e){state.storageWarning=`The local service is unavailable. Restart it, then refresh the page. ${e.message}`;}
 try{state.legacyCount=(await browserRepo.list()).length;}catch{}
 await refreshRecoveries();
 if(state.standaloneEntry){
  let id;try{id=sessionStorage.getItem('habla-invitation-session');}catch{}
  if(id&&state.recoveries.some(d=>d.id===id)){await openRecovery(id);return;}
 }
 render();
}
boot();
