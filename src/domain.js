import { SCENARIOS, PROMPTS, PRACTICE_SEQUENCE, LISTENING_SEQUENCE, preferredResponse } from './examples.js';
import { COURSES, CRITERIA_FIELDS, SKILLS, canonicalCourse, CASE_CRITERIA_SOURCE } from './criteria.js';
import { oralDecisionIssues, literatureOfferingIssue, recordingReviewStatus, recordingClips } from './oral-review.js';
import {listeningActivity, emptyListeningSupport, listeningPresentation, listeningConditions, validListeningSnapshot, retainUnansweredListening} from './listening.js';
import {validSpeech,spokenFollowup,compareSpokenTurns} from './spoken-evidence.js';
import {reportLines} from './student-report.js';
export { SCENARIOS } from './examples.js';
export { COURSES, CRITERIA_FIELDS, SKILLS, PLACEMENT_CRITERIA, canonicalCourse, CASE_CRITERIA_SOURCE } from './criteria.js';

const MARKS = new Set(['demonstrated','developing','not-yet']);
const MAX_TURNS=7;
const clone=value=>JSON.parse(JSON.stringify(value));
const findPrompt=id=>PROMPTS.find(p=>p.id===id);
const cleanText=value=>typeof value==='string'?value.trim().slice(0,4000):'';
const safeMs=value=>typeof value==='number'&&Number.isFinite(value)?Math.max(0,Math.floor(value)):0;
const record=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};
const string=value=>typeof value==='string'?value:'';
const validScore=value=>Number.isInteger(value)&&value>=1&&value<=4;
const DEFAULT_CONDITIONS={promptDisplay:'text',questionTextVisible:true,localAudioPlayed:false,captionsRevealed:false,maxDurationMs:240000};

/** Adds the current schema without rewriting saved answers, notes or manual decisions. */
export function normalizeSession(session) {
  const next=clone(record(session));
  const learner=record(next.learner), coursework=record(learner.coursework), review=record(next.review);
  const context=record(review.context), criteria=record(review.criteria), sources=record(review.criteriaSources);
  next.schemaVersion=2;
  next.learner={...learner,coursework:{...coursework,
    years:typeof coursework.years==='number'&&Number.isFinite(coursework.years)&&coursework.years>=0&&coursework.years<=20?coursework.years:null,
    priorCourses:string(coursework.priorCourses),highestCourse:canonicalCourse(coursework.highestCourse),
    learningSetting:string(coursework.learningSetting),transcriptSummary:string(coursework.transcriptSummary)
  }};
  const normalizedCriteria={}, normalizedSources={};
  for(const field of CRITERIA_FIELDS) {
    const value=field.options.some(o=>o.value===criteria[field.id])?criteria[field.id]:'unassessed';
    normalizedCriteria[field.id]=value;
    normalizedSources[field.id]=value!=='unassessed'&&['teacher','authored-example'].includes(sources[field.id])?sources[field.id]:'unassessed';
  }
  next.review={...review,marks:{...record(review.marks)},scores:{...Object.fromEntries(SKILLS.map(s=>[s.id,null])),...record(review.scores)},
    placement:canonicalCourse(review.placement),notes:string(review.notes),
    context:{...context,status:['pending','reviewed','unavailable'].includes(context.status)?context.status:'pending',repeatRationale:string(context.repeatRationale)},
    criteria:normalizedCriteria,criteriaSources:normalizedSources,noPriorExperienceConfirmed:review.noPriorExperienceConfirmed===true
  };
  if(Object.hasOwn(review,'proposedPlacement'))next.review.proposedPlacement=canonicalCourse(review.proposedPlacement);
  next.conditions={...DEFAULT_CONDITIONS,...record(next.conditions)};
  return next;
}

function promptSnapshot(id,reason) {
  const p=findPrompt(id);
  if(!p)return null;
  const snapshot={id:p.id,es:p.es,en:p.en,focus:p.focus,level:p.level,reason};
  if(p.activityId){snapshot.listening=clone(listeningActivity(p.activityId));snapshot.listeningSupport=emptyListeningSupport();}
  return snapshot;
}

export function newSession({mode='demo',scenarioId='maya',name,coursework={},conditions={}}={}) {
  if(!['demo','practice'].includes(mode)) throw new Error('Choose demo or practice mode.');
  const scenario=SCENARIOS.find(s=>s.id===scenarioId)||SCENARIOS[0];
  return normalizeSession({
    id:`h-${globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`}`,
    createdAt:new Date().toISOString(), mode,scenarioId:scenario.id,conversationVersion:'listening-v1',
    learner:{name:cleanText(name)||(mode==='demo'?scenario.name:'Practice learner'),background:mode==='demo'?scenario.background:'Local practice · teacher review required',coursework},conditions,
    turns:[],currentPrompt:promptSnapshot('opening','Begin with a familiar topic and a personal answer.'),
    complete:false,reason:null,
    review:{marks:{},scores:{},placement:'',notes:''}
  });
}

export function getResponseOptions(session) {
  if(session.complete||session.mode!=='demo') return [];
  const p=findPrompt(session.currentPrompt?.id);
  return p?p.responses.map(({id,text,label})=>({id,text,label})):[];
}

export function getSuggestedOption(session) {
  return session.mode==='demo'&&!session.complete?preferredResponse(session.currentPrompt?.id,session.scenarioId):null;
}

function neutralFollowup(promptId) {
  const next={opening:'routine-detail','routine-detail':'past-event','past-event':'past-support','past-context':'past-support','past-support':'preference',preference:'future',opinion:'opinion-support','opinion-support':'future',hypothesis:'future',interpretation:'future','listen-garden':'routine-detail','listen-story':'story-context','story-context':'past-support','listen-viewpoints':'future',future:null};
  return next[promptId]??null;
}

export function respond(session,{kind='typed',sampleId,text,atMs,speech}={}) {
  if(session.complete) return clone(session);
  const current=session.currentPrompt;
  const p=findPrompt(current?.id);
  if(!p) throw new Error('This question is unavailable. Start a new conversation.');
  if(!['sample','typed','unknown','not-learned','recorded'].includes(kind)) throw new Error('Choose a valid response type.');
  if(session.conditions?.responseMode==='recording' && !['recorded','unknown','not-learned'].includes(kind)) {
    throw new Error('Submit a spoken response or choose a no-answer option for this recording.');
  }
  const withListening=session.conversationVersion==='listening-v1';
  const answerText=cleanText(text);
  if(kind==='typed'&&!answerText) throw new Error('Enter an answer or choose one of the no-answer options.');
  const selected=p.responses.find(r=>r.id===sampleId);
  // A known sample id never lends its observation to changed text or to practice input.
  const validSample=session.mode==='demo'&&kind==='sample'&&selected&&
    (text===undefined||text===selected.text);
  let observation={source:'unassessed',status:'unassessed',note:'This response has not been assessed. A teacher must review its language.'};
  let answer=answerText;
  let nextId;
  let reason;
  if(validSample) {
    observation={source:'authored-example',status:selected.status,note:selected.note};
    answer=selected.text;
    nextId=selected.next;
    reason=selected.status==='demonstrated'
      ?'This authored example demonstrated the target. The next prompt explores a new feature.'
      :'This authored example needs a more focused follow-up. The next prompt narrows the task.';
  } else if(kind==='unknown'||kind==='not-learned') {
    answer=kind==='unknown'?"I don't know.":"I haven't learned this yet.";
    observation.note=kind==='unknown'?'The learner chose not to answer. This supplies no language evidence.':'The learner reports this is unfamiliar. This supplies no language evidence.';
    nextId=neutralFollowup(p.id);
    reason='A neutral no-answer choice leads to a more focused or different question; it is not a score.';
  } else {
    answer=answer||(kind==='recorded'?'Spoken response · review the recording.':'Unrecognized example · teacher review required.');
    const sequence=withListening?LISTENING_SEQUENCE:PRACTICE_SEQUENCE;
    const index=sequence.indexOf(p.id);
    nextId=index>=0?sequence[index+1]||null:neutralFollowup(p.id);
    reason='This response is unassessed. Continue the fixed practice sequence; no understanding has been inferred.';
  }
  if(withListening && (validSample || kind==='unknown' || kind==='not-learned')) {
    if(p.id==='opening') nextId=nextId==='past-event'?'listen-story':'listen-garden';
    else if(nextId==='interpretation') nextId='listen-viewpoints';
  }
  const hasSpeech=kind==='recorded' && session.conditions?.responseMode==='recording' && validSpeech(speech);
  if(hasSpeech){
    const follow=spokenFollowup({kind,promptId:p.id,question:current.es,speech,listeningSupport:current.listeningSupport});
    if(follow){nextId=follow.next;reason=follow.reason;}
  }
  const next=clone(session);
  const start=safeMs(next.turns.at(-1)?.endedAtMs);
  const end=Math.max(start,safeMs(atMs??start+25000));
  next.turns.push({
    id:`${session.id}-t${next.turns.length+1}`,promptId:p.id,
    question:current.es,translation:current.en,focus:current.focus,level:current.level,
    answer,kind:validSample?'sample':kind==='sample'?'typed':kind,
    ...(hasSpeech?{speech:clone(speech)}:{}),
    ...(current.listening?{listening:clone(current.listening),listeningSupport:clone(current.listeningSupport)}:{}),
    observation,startedAtMs:start,endedAtMs:end
  });
  // Preserve a useful final simple question and cap every path, including mixed inputs.
  if(next.turns.length>=MAX_TURNS) nextId=null;
  if(next.turns.length===MAX_TURNS-1&&nextId&&nextId!=='future') nextId='future';
  // Kind early finish: two "unfamiliar" answers in a row end the conversation, so a student
  // who hasn't learned a tense isn't then asked the harder questions that build on it.
  // Only when another question was still coming: on the last question it is a normal finish.
  const earlyFinish=nextId?unfamiliarRun(next.turns):null;
  if(earlyFinish){nextId=null;next.earlyFinish=earlyFinish;}
  next.complete=!nextId;
  next.reason=next.complete?'finished':null;
  next.currentPrompt=nextId?promptSnapshot(nextId,reason):null;
  return next;
}

const UNFAMILIAR=new Set(['unknown','not-learned']);
// Returns the early-finish record when the last two answers were both "unfamiliar".
// Question numbers count from 1, the way the student and the teacher see them.
export function unfamiliarRun(turns) {
  const last=turns.at(-1), before=turns.at(-2);
  if(!last||!before||!UNFAMILIAR.has(last.kind)||!UNFAMILIAR.has(before.kind)) return null;
  return {reason:'two-unfamiliar',questions:[turns.length-1,turns.length],promptIds:[before.promptId,last.promptId]};
}

// One plain sentence for the teacher's record, or '' when the conversation didn't end early.
export function earlyFinishNote(session) {
  const early=session?.earlyFinish;
  if(early?.reason!=='two-unfamiliar'||!Array.isArray(early.questions)) return '';
  const [first,second]=early.questions;
  const focus=early.questions.map(n=>session.turns?.[n-1]?.focus).filter(Boolean);
  return `The conversation ended early: the student said questions ${first} and ${second} were unfamiliar${focus.length?` (${focus.join(' · ')})`:''}, so the guide thanked them and finished. Later, harder questions were not asked.`;
}

export function finishSession(session,reason='ended') {
  const next=clone(session);
  next.complete=true;
  next.reason=session.complete?session.reason:String(reason).slice(0,100);
  retainUnansweredListening(next);
  next.currentPrompt=null;
  return next;
}

function courseLevel(value) {
  const course=canonicalCourse(value);
  const numbered=/^Spanish ([1-5])(?: Honors)?$/.exec(course);
  if(numbered)return Number(numbered[1]);
  if(course==='Advanced Spanish Language and Culture')return 5;
  if(course==='Advanced Spanish Literature and Culture')return 6;
  return null;
}

/** Coursework fields that still hold only the student's own "About you" answers, because no
 *  teacher has edited them since (session-write.js keeps learner.reportedCoursework). */
export const COURSEWORK_FIELDS=['years','priorCourses','highestCourse','learningSetting','transcriptSummary'];
export function reportedCoursework(session) {
  const list=session?.learner?.reportedCoursework;
  return Array.isArray(list)?COURSEWORK_FIELDS.filter(key=>list.includes(key)):[];
}

/** Checks a proposed human decision; never saves or replaces that decision. */
export function getDecisionIssues(session,proposedCourse,{saving=false}={}) {
  const s=normalizeSession(session), course=canonicalCourse(proposedCourse);
  if(!course)return [];
  if(!COURSES.includes(course))return ['Choose a course from the current department catalog.'];
  // A highest prior course that only the student reported is not a course to explain a lower
  // placement against: the reason is needed once a teacher has entered or confirmed it.
  const reportedOnly=reportedCoursework(s).includes('highestCourse');
  const issues=oralDecisionIssues(s), selectedLevel=courseLevel(course), priorLevel=reportedOnly?null:courseLevel(s.learner.coursework.highestCourse);
  if(saving && !s.conditions.responseMode && s.mode==='practice' && !s.hasRecording && !s.recordingAttemptId && !s.benchmark?.synthetic) {
    issues.push('A saved recording is needed for a spoken placement decision.');
  }
  const offeringIssue=literatureOfferingIssue(s,course,{saving});
  if(offeringIssue)issues.push(offeringIssue);
  if(selectedLevel>=2) {
    if(s.review.context.status==='pending')issues.push('Review prior coursework and transcript context before saving Spanish 2 or higher.');
    if(s.review.context.status==='unavailable'&&!s.review.notes.trim())issues.push('Explain in teacher notes why coursework or transcript context is unavailable.');
  }
  if(priorLevel!==null&&priorLevel>=selectedLevel&&!s.review.context.repeatRationale.trim()) {
    issues.push('Record a reason for repeating a prior course or choosing a lower course.');
  }
  return issues;
}

function comparisonRows(review) {
  return CRITERIA_FIELDS.map(field=>({id:field.id,label:field.label,value:review.criteria[field.id],
    valueLabel:field.options.find(o=>o.value===review.criteria[field.id]).label,source:review.criteriaSources[field.id]}));
}

export function assessSession(session) {
  const s=normalizeSession(session), turns=Array.isArray(s.turns)?s.turns:[], review=s.review;
  const evidence=turns.map(turn=>{
    const hasResponse=!['unknown','not-learned'].includes(turn.kind);
    const mark=hasResponse&&MARKS.has(review.marks[turn.id])?review.marks[turn.id]:null;
    const authored=s.mode==='demo'&&turn.kind==='sample'&&turn.observation?.source==='authored-example';
    const source=mark?'teacher':authored?'authored-example':'unassessed';
    return {turnId:turn.id,focus:turn.focus,quote:turn.answer,level:turn.level,
      ...(turn.listening?{listeningPresentation:listeningPresentation(turn.listeningSupport)}:{}),
      status:mark||(authored?turn.observation.status:'unassessed'),source,
      note:mark?'Marked by the teacher. Per-answer marks do not determine a course.':turn.observation?.note||'Teacher review required.'};
  });
  const criteriaComparison=comparisonRows(review);
  const criteriaSources=new Set(criteriaComparison.map(c=>c.source));
  const criteriaSource=criteriaSources.size===1?[...criteriaSources][0]:'mixed';
  const hasCriteria=criteriaComparison.some(c=>c.value!=='unassessed');
  const sources=new Set(hasCriteria?criteriaComparison.map(c=>c.source):evidence.map(e=>e.source));
  if(hasCriteria)for(const item of evidence)if(item.source!=='unassessed')sources.add(item.source);
  if(review.noPriorExperienceConfirmed) {
    // A teacher can confirm experience without needing answers from a complete beginner.
    if(!hasCriteria&&evidence.every(e=>e.source==='unassessed'))sources.clear();
    sources.add('teacher');
  }
  const source=sources.size===0?'unassessed':sources.size===1?[...sources][0]:'mixed';
  // Per-answer provenance remains visible, but does not replace an explicit
  // teacher's review of these four criteria or silently change their source.
  const consistentCriteria=criteriaComparison.every(c=>c.value!=='unassessed'&&c.source===criteriaSource)&&
    (criteriaSource==='teacher'||criteriaSource==='authored-example'&&s.mode==='demo');
  const coursework=s.learner.coursework;
  const experienceConflict=review.noPriorExperienceConfirmed&&(coursework.years>0||courseLevel(coursework.highestCourse)!==null||
    criteriaComparison.some(c=>['comfortable','good','some','consistent'].includes(c.value)));
  let suggestedCourse=null;
  if(!experienceConflict&&review.noPriorExperienceConfirmed&&source==='teacher')suggestedCourse='Spanish 1';
  else if(!experienceConflict&&consistentCriteria) {
    const {present,past,future,subjunctive}=review.criteria;
    if(present==='comfortable'&&past==='good'&&future==='good'&&subjunctive==='consistent')suggestedCourse='Spanish 4–5 review';
    else if(present==='comfortable'&&past==='good'&&future==='good'&&subjunctive==='some')suggestedCourse='Spanish 3';
    else if(['basic','comfortable'].includes(present)&&['basic','good'].includes(past)&&['basic','good'].includes(future))suggestedCourse='Spanish 2';
  }
  const label={teacher:'Teacher-entered criteria and observations','authored-example':'Simulated example observations',mixed:'Mixed evidence · review incomplete',unassessed:'Awaiting teacher review'}[source];
  const gaps=[
    'Pablo’s qualitative criteria are available; this comparison is not a validated assessment or numeric scoring scale.',
    'Upper-course syllabi describe classroom expectations. The department still needs to confirm incoming honors and Spanish 4 versus 5 distinctions.'
  ];
  for(const skill of ['reading','writing'])if(!validScore(review.scores[skill]))gaps.unshift(`${skill[0].toUpperCase()+skill.slice(1)} has no teacher observation. ${s.written?'Submitted written work remains unassessed until teacher review.':'The conversation alone does not establish this skill.'}`);
  if(evidence.some(e=>e.source==='authored-example')||criteriaComparison.some(c=>c.source==='authored-example'))gaps.unshift('Sample observations are authored illustrations, not live AI analysis.');
  if(evidence.some(e=>e.source==='unassessed'))gaps.unshift('Some answers have no assessed language evidence.');
  if(!consistentCriteria&&!review.noPriorExperienceConfirmed)gaps.unshift('All four language criteria need explicit, consistently sourced observations; unknown is not low ability.');
  if(!s.complete||s.reason!=='finished')gaps.unshift('The conversation did not finish its full question sequence. Any criteria below are separately entered observations.');
  if(earlyFinishNote(s))gaps.unshift(earlyFinishNote(s));
  let summary='No course comparison yet. Add explicit qualitative criteria; missing observations do not imply Spanish 1.';
  if(suggestedCourse==='Spanish 1')summary='Spanish 1 matches the teacher’s explicit confirmation of no previous experience. This is a qualitative starting point, not a validated placement.';
  else if(suggestedCourse)summary=`${suggestedCourse} matches ${criteriaSource==='teacher'?'the teacher-entered':'the authored example'} qualitative criteria. ${suggestedCourse==='Spanish 4–5 review'?'The supplied language descriptions cannot select Spanish 4 versus Spanish 5. ':''}This is a comparison, not a validated placement; review prior coursework and other skills before a final decision.`;
  const contextFlags=[];
  if(experienceConflict)contextFlags.push('The no-previous-experience confirmation conflicts with recorded coursework or established language criteria. Reconcile the context before using a comparison.');
  if(review.context.status==='pending')contextFlags.push('Prior coursework and transcript context have not yet been reviewed.');
  if(review.context.status==='unavailable')contextFlags.push('Prior coursework or transcript context was marked unavailable; the teacher must explain the gap in notes.');
  if(!coursework.priorCourses.trim()&&!coursework.highestCourse.trim()&&!coursework.transcriptSummary.trim())contextFlags.push('No prior-course or transcript details have been recorded. Years of study alone are not placement evidence.');
  const decisionCourse=review.proposedPlacement||review.placement||(COURSES.includes(suggestedCourse)?suggestedCourse:'');
  for(const issue of getDecisionIssues(s,decisionCourse))if(!contextFlags.includes(issue))contextFlags.push(issue);
  const coverage=criteriaComparison.map(c=>({label:c.label,status:c.valueLabel}));
  coverage.push({label:'Reading and writing',status:s.conditions.responseMode?'Outside the oral assessment':validScore(review.scores.reading)&&validScore(review.scores.writing)?'Teacher observations recorded':'Teacher review needed'});
  const spoken=s.conditions.responseMode==='recording' && s.turns.some(t=>t.speech)?compareSpokenTurns(s.turns):null;
  if(spoken){
    const status=recordingReviewStatus(s);
    if(!s.complete||s.reason!=='finished')spoken.hold='The interview ended before the full question sequence was submitted.';
    else if(!['Recording to review','Recording reviewed'].includes(status))spoken.hold='A complete, audible recording is needed for faculty review.';
    if(spoken.hold)spoken.course=null;
  }
  return {source,label,suggestedCourse,spoken,summary,evidence,gaps,coverage,criteriaComparison,criteriaSource,contextFlags,
    needsReview:!COURSES.includes(review.placement)||getDecisionIssues(s,review.placement).length>0};
}

export function makeDemoSession(scenarioId='maya') {
  let session=newSession({mode:'demo',scenarioId});
  while(!session.complete)session=respond(session,{kind:'sample',sampleId:getSuggestedOption(session),atMs:(session.turns.length+1)*28000});
  const fixtures={
    maya:{criteria:{present:'basic',past:'not-yet',future:'basic',subjunctive:'not-yet'},coursework:{years:1,priorCourses:'Spanish 1',highestCourse:'Spanish 1',learningSetting:'School',transcriptSummary:'Invented example: one introductory Spanish course.'}},
    leo:{criteria:{present:'comfortable',past:'basic',future:'basic',subjunctive:'not-yet'},coursework:{years:2,priorCourses:'Spanish 1 and Spanish 2',highestCourse:'Spanish 2',learningSetting:'School',transcriptSummary:'Invented example: two years of school Spanish.'}},
    ines:{criteria:{present:'comfortable',past:'good',future:'good',subjunctive:'consistent'},coursework:{years:4,priorCourses:'Spanish 1–3 and Spanish spoken at home',highestCourse:'Spanish 3',learningSetting:'School and home',transcriptSummary:'Invented example: previous Spanish 3 plus home-language experience; literacy needs separate review.'}}
  };
  const fixture=fixtures[session.scenarioId];
  session.learner.coursework=clone(fixture.coursework);
  session.review.criteria=clone(fixture.criteria);
  session.review.criteriaSources=Object.fromEntries(CRITERIA_FIELDS.map(f=>[f.id,'authored-example']));
  return session;
}

function conditionLines(conditions) {
  return [
    `Prompt display: ${conditions.promptDisplay||'Not recorded'}`,
    `Question text marked visible: ${conditions.questionTextVisible?'Yes':'No'}`,
    `Local audio marked as played: ${conditions.localAudioPlayed?'Yes':'No'}`,
    `Captions marked revealed: ${conditions.captionsRevealed?'Yes':'No'}`,
    ...(conditions.maxDurationMs?[`Conversation limit: ${conditions.maxDurationMs/60000} minutes`]:[]),
    ...(Number.isFinite(conditions.repeatCount)?[`Question repeats recorded: ${conditions.repeatCount}`]:[])
  ];
}

function listeningReportLines(turn) {
  if(!turn.listening||!validListeningSnapshot(turn))return [];
  const a=turn.listening;
  return [`Original listening activity: ${a.title} (${a.id})`, `Outcome: ${a.outcome}`,
    ...a.lines.map(line=>`${line.speaker}: ${line.text}`),`Presentation: ${listeningConditions(turn.listeningSupport)}`,`Faculty listening cue: ${a.cue}`];
}

export function exportReport(session) {
  const s=normalizeSession(session), a=assessSession(s), review=s.review, coursework=s.learner.coursework;
  const reported=reportedCoursework(s), from=(key,text)=>reported.includes(key)&&!/reported by the student/i.test(text)?' (reported by the student)':'';
  const final=COURSES.includes(review.placement)?review.placement:'Not recorded';
  const rubric=SKILLS.filter(skill=>validScore(review.scores[skill.id]))
    .map(skill=>`${skill.label}: ${review.scores[skill.id]} / 4 (teacher-entered observation)`);
  const written=s.written;
  const writtenSnapshot=record(written?.taskSnapshot);
  const recovery=record(s.recordingRecovery),unmergedTurns=Array.isArray(recovery.unmergedTurns)?recovery.unmergedTurns:[];
  return [
    'Case H · Conversation review',
    `Learner: ${s.learner?.name||'Practice learner'}`,`Date: ${s.createdAt}`,
    `Mode: ${s.mode==='demo'?'Guided simulated example':'Local practice'}`,`Evidence: ${a.label}`,'',
    ...(reportLines(s.learner.studentReport).length?['Reported by the student',...reportLines(s.learner.studentReport).map(([label,value])=>`${label}: ${value}`),'']:[]),
    'Prior coursework and context',`Years of study: ${coursework.years??'Not recorded'}${from('years','')}`,
    `Prior courses: ${coursework.priorCourses||'Not recorded'}${from('priorCourses',coursework.priorCourses)}`,`Highest prior course: ${coursework.highestCourse||'Not recorded'}${from('highestCourse','')}`,
    `Learning setting: ${coursework.learningSetting||'Not recorded'}${from('learningSetting','')}`,`Transcript/coursework summary: ${coursework.transcriptSummary||'Not recorded'}${from('transcriptSummary',coursework.transcriptSummary)}`,
    `Context review status: ${review.context.status}`,`No previous experience confirmed by teacher: ${review.noPriorExperienceConfirmed?'Yes':'No'}`,
    `Repeat/lower-course rationale: ${review.context.repeatRationale||'Not recorded'}`,...a.contextFlags.map(flag=>`- ${flag}`),'',
    ...(earlyFinishNote(s)?[earlyFinishNote(s),'']:[]),
    'Assessment conditions',...conditionLines(s.conditions),
    ...(a.spoken?['Independent local speech comparison: '+(a.spoken.course||'More evidence needed'),
      'Provisional phrase rules. A faculty member must review the original recording.',
      ...s.turns.flatMap((turn,i)=>turn.speech?[`Question ${i+1} · ${turn.speech.status}: ${turn.speech.text||'No usable transcript'}`]:[])]:[]),
    ...(s.conditions.responseMode?[`Session type: ${s.conditions.responseMode}`,`Recording review: ${recordingReviewStatus(s)}`]:[]),
    ...recordingClips(s).map((clip,index)=>`Clip ${index+1}: ${({reviewed:'Reviewer confirmed audible response',unclear:'Audio unclear, follow-up needed'})[review.clipChecks?.[clip.key]]||'Awaiting faculty review'}`),
    ...(s.conditions.entry==='sundial-demo'?['Entry: simulated Pomfret account and completed Sundial registration']:[]),
    ...(s.conditions.entry==='student-placement'?['Entry: student placement website on this computer']:[]),
    ...(review.intakeStartYear?[`Intake starting year: ${review.intakeStartYear}`,...(review.literatureConfirmedFor===review.intakeStartYear?['Department offering confirmed by reviewer for this intake.']:[])]:[]),
    'Conditions are recorded settings and events, not proof of listening comprehension or test integrity. Older sessions may lack playback history.','',
    `Criteria reference: ${CASE_CRITERIA_SOURCE}`,...a.criteriaComparison.map(c=>`${c.label}: ${c.valueLabel} (${c.source})`),'',a.summary,'',
    ...a.evidence.flatMap((e,i)=>{
      const turn=s.turns[i];
      return [`${i+1}. ${e.focus||'Conversation response'}`,...listeningReportLines(turn),`Question: ${turn.question}`,`Reply: ${e.quote}`,
        ...(typeof turn.transcript==='string'&&turn.transcript.trim()?[`Manual transcript (teacher-entered, not automatic): ${turn.transcript}`]:[]),
        ...(turn.conditions?conditionLines(turn.conditions):[]),`Observation: ${e.status} (${e.source})`,e.note,''];
    }),
    ...(s.unansweredListening?['Listening activity left without a submitted reply',...listeningReportLines(s.unansweredListening),
      `Question: ${s.unansweredListening.listening.question}`,'This activity contributes no assessed answer.','']:[]),
    ...(unmergedTurns.length?[
      'Unmerged checkpoint answers retained during recovery',
      string(recovery.conflictNotice)||'These checkpoint answers differ from the saved conversation and are retained separately for review.',
      'They are not part of the saved conversation assessment and have not replaced newer answers or teacher work.',
      ...unmergedTurns.flatMap((turn,index)=>[
        `Retained checkpoint answer ${index+1} · ${string(turn.id)}`,
        ...listeningReportLines(turn),`Question: ${string(turn.question)}`,`Reply: ${string(turn.answer)}`,
        ...(typeof turn.transcript==='string'&&turn.transcript.trim()?[`Manual transcript from checkpoint: ${turn.transcript}`]:[]),
        ...(turn.conditions?conditionLines(turn.conditions):[]),''])
    ]:[]),
    ...(typeof recovery.unsubmittedDraft==='string'&&recovery.unsubmittedDraft?[
      'Unsubmitted draft retained during recovery',recovery.unsubmittedDraft,
      'This text was not submitted as an answer and is not assessed language evidence.',''
    ]:[]),
    ...(written?['Historical written practice · original invented tasks',
      `Task: ${written.taskId||'Not recorded'}`,
      ...(Object.keys(writtenSnapshot).length?[
        'Task snapshot: Saved with these responses',
        `Task title: ${string(writtenSnapshot.title)||'Not recorded'}`,
        `Passage: ${string(writtenSnapshot.passage)||'Not recorded'}`,
        `Reading prompt: ${string(writtenSnapshot.readingPrompt)||'Not recorded'}`,
        `Writing prompt: ${string(writtenSnapshot.writingPrompt)||'Not recorded'}`
      ]:['Task snapshot: Not recorded']),
      `Response source: ${string(written.source)||'Not recorded'}`,
      `Submitted: ${written.submittedAt||'Not recorded'}`,
      `Reading response: ${string(written.readingAnswer)||'No response'}`,
      `Writing response: ${string(written.writingAnswer)||'No response'}`
    ]:[]),
    'The placement activity is a spoken conversation. Reading and writing require separate evidence.','',
    'Unassessed and unresolved',...a.gaps.map(g=>`- ${g}`),'',
    'Teacher rubric observations',...(rubric.length?rubric:['No rubric observations recorded.']),
    'These are teacher-entered observations, not AI scores. They do not change the qualitative criteria comparison.','',
    `Final teacher decision: ${final}`,`Teacher notes and final rationale: ${review.notes||'None recorded'}`,
    ...getDecisionIssues(s,review.placement).map(issue=>`Saved decision needs review: ${issue}`),
    '', 'This prototype is not validated for student placement. Pablo and the department make the final decision.'
  ].join('\n');
}
