import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS, COURSES, newSession, getResponseOptions, getSuggestedOption, respond, finishSession, assessSession, makeDemoSession, exportReport } from '../src/domain.js';
import * as domain from '../src/domain.js';
import { getWrittenTask } from '../src/written.js';

const sample = (session, option = getSuggestedOption(session)) => respond(session, {kind:'sample', sampleId:option, atMs:(session.turns.length + 1) * 25000});

test('a session starts with a Spanish prompt and no assessment', () => {
  const s = newSession({mode:'demo',scenarioId:'maya'});
  assert.equal(s.turns.length, 0);
  assert.ok(s.currentPrompt.es.includes('¿'));
  assert.equal(assessSession(s).suggestedCourse, null);
});

test('materially different authored answers produce different follow-ups', () => {
  const s = newSession({mode:'demo',scenarioId:'maya'});
  const options = getResponseOptions(s);
  const strong = sample(s, options[0].id);
  const limited = sample(s, options[1].id);
  assert.notEqual(strong.currentPrompt.id, limited.currentPrompt.id);
  assert.match(strong.currentPrompt.reason, /example/i);
});

test('invalid or edited sample responses receive no authored assessment', () => {
  const s = newSession({mode:'demo'});
  const id = getResponseOptions(s)[0].id;
  for (const input of [
    {kind:'sample',sampleId:'invented-id',text:'Soy experto'},
    {kind:'sample',sampleId:id,text:'Not the authored response'},
    {kind:'typed',sampleId:id,text:getResponseOptions(s)[0].text}
  ]) {
    const next = respond(s,input);
    assert.equal(next.turns[0].observation.source,'unassessed');
    assert.equal(next.turns[0].observation.status,'unassessed');
    assert.equal(assessSession(next).suggestedCourse,null);
  }
});

test('a sample id from another prompt cannot transfer evidence', () => {
  const s = newSession({mode:'demo'});
  const id = getResponseOptions(s)[0].id;
  const next = respond(sample(s,id), {kind:'sample',sampleId:id});
  assert.equal(next.turns[1].observation.source,'unassessed');
});

test('practice never grants sample observations, even with a valid sample id', () => {
  const s = newSession({mode:'practice'});
  const next=respond(s,{kind:'sample',sampleId:'opening-detailed'});
  assert.equal(next.turns[0].observation.source,'unassessed');
});

test('unknown and not learned remain neutral and all-unknown has no course', () => {
  for (const kind of ['unknown','not-learned']) {
    let s=newSession({mode:'demo'});
    while(!s.complete) s=respond(s,{kind});
    const analysis=assessSession(s);
    assert.equal(analysis.suggestedCourse,null);
    // Two unfamiliar answers in a row end the conversation kindly (the early finish).
    assert.equal(s.turns.length,2);
    assert.deepEqual(s.earlyFinish?.questions,[1,2]);
    assert.ok(s.turns.every(t=>t.observation.status==='unassessed'));
    assert.doesNotMatch(JSON.stringify(analysis),/cheat|integrity|dishonest/i);
  }
});

test('recorded and typed replies cannot infer proficiency from length or timing', () => {
  for (const kind of ['recorded','typed']) {
    let s=newSession({mode:'practice',name:'Invented practice'});
    while(!s.complete) s=respond(s,{kind,text:'Hablar '.repeat(100),atMs:999999});
    assert.equal(assessSession(s).suggestedCourse,null);
    assert.equal(assessSession(s).source,'unassessed');
  }
});

test('authored scenarios are bounded and expose their simulated provenance', () => {
  assert.equal(SCENARIOS.length,3);
  for (const scenario of SCENARIOS) {
    const s=makeDemoSession(scenario.id), a=assessSession(s);
    assert.equal(s.complete,true);
    assert.ok(s.turns.length>=5 && s.turns.length<=7);
    assert.equal(a.source,'authored-example');
    assert.match(a.label,/simulated/i);
    assert.ok(a.evidence.every(e=>e.quote && e.turnId));
    assert.ok(a.gaps.some(g=>/reading/i.test(g)));
    assert.ok(a.gaps.some(g=>/writing/i.test(g)));
    assert.doesNotMatch(a.suggestedCourse||'', /Honors|Advanced/);
  }
});

test('one teacher mark does not relabel remaining sample evidence or authored criteria', () => {
  const s=makeDemoSession('ines');
  s.review.marks[s.turns[0].id]='demonstrated';
  const a=assessSession(s);
  assert.equal(a.source,'mixed');
  assert.equal(a.suggestedCourse,'Spanish 4–5 review');
  assert.equal(a.criteriaSource,'authored-example');
  assert.match(a.summary,/authored example/);
  assert.match(a.label,/mixed/i);
  assert.ok(a.evidence.some(e=>e.source==='teacher'));
  assert.ok(a.evidence.some(e=>e.source==='authored-example'));
});

test('fully teacher-entered criteria compare independently of unchanged authored turn observations', () => {
  const s=makeDemoSession('ines');
  for(const id of ['present','past','future','subjunctive'])s.review.criteriaSources[id]='teacher';
  const a=assessSession(s);
  assert.equal(a.suggestedCourse,'Spanish 4–5 review');
  assert.equal(a.criteriaSource,'teacher');
  assert.equal(a.source,'mixed');
  assert.match(a.label,/mixed/i);
  assert.match(a.summary,/teacher-entered qualitative criteria/);
  assert.ok(a.evidence.every(e=>e.source==='authored-example'));
  for(const id of ['present','past','future','subjunctive']) {
    const mixed=structuredClone(s);
    mixed.review.criteriaSources[id]='authored-example';
    assert.equal(assessSession(mixed).suggestedCourse,null);
    const partial=structuredClone(s);
    partial.review.criteria[id]='unassessed';
    assert.equal(assessSession(partial).suggestedCourse,null);
  }
});

test('partial review of practice remains unassessed for placement', () => {
  let s=newSession({mode:'practice'});
  while(!s.complete) s=respond(s,{kind:'recorded'});
  s.review.marks[s.turns[0].id]='demonstrated';
  assert.equal(assessSession(s).suggestedCourse,null);
  assert.equal(assessSession(s).source,'mixed');
  assert.ok(assessSession(s).gaps.every(g=>!/sample observations|authored illustrations/i.test(g)));
});

test('turn marks alone do not substitute for Pablo’s explicit criteria', () => {
  let s=newSession({mode:'practice'});
  while(!s.complete) s=respond(s,{kind:'recorded'});
  for(const turn of s.turns) s.review.marks[turn.id]='demonstrated';
  const a=assessSession(s);
  assert.equal(a.source,'teacher');
  assert.equal(a.suggestedCourse,null);
});

test('unknown earlier criteria do not turn a strong subjunctive observation into low placement', () => {
  const s=newSession({mode:'practice'});
  s.review.criteria={present:'unassessed',past:'unassessed',future:'unassessed',subjunctive:'consistent'};
  s.review.criteriaSources={present:'unassessed',past:'unassessed',future:'unassessed',subjunctive:'teacher'};
  assert.equal(assessSession(s).suggestedCourse,null);
});

test('manual final decision is preserved separately and not used as evidence', () => {
  const s=makeDemoSession('maya');
  const before=assessSession(s).suggestedCourse;
  s.review.placement='Advanced Spanish Literature and Culture';
  s.review.notes='Discuss writing separately.';
  assert.equal(assessSession(s).suggestedCourse,before);
  assert.match(exportReport(s),/Final teacher decision: Advanced Spanish Literature/);
});

test('respond and finish keep prior session and prompt snapshots immutable', () => {
  const s=newSession({mode:'demo'}), original=JSON.stringify(s);
  const n=sample(s), question=n.turns[0].question;
  assert.equal(JSON.stringify(s),original);
  const f=finishSession(n,'time-limit');
  assert.equal(n.complete,false);
  assert.equal(f.complete,true);
  assert.equal(f.reason,'time-limit');
  assert.equal(f.turns[0].question,question);
  assert.equal(f.currentPrompt,null);
  assert.equal(assessSession(f).suggestedCourse,null);
});

test('respond after completion does not append or restart', () => {
  const s=makeDemoSession('leo');
  assert.deepEqual(respond(s,{kind:'unknown'}),s);
});

test('blank typed response is rejected instead of silently advancing', () => {
  assert.throws(()=>respond(newSession({mode:'practice'}),{kind:'typed',text:'   '}),/answer/i);
});

test('time boundaries are nonnegative and monotonic', () => {
  let s=newSession({mode:'demo'});
  s=respond(s,{kind:'unknown',atMs:-5});
  s=respond(s,{kind:'typed',text:'Me gusta el fútbol.',atMs:500});
  s=respond(s,{kind:'unknown',atMs:100});
  assert.equal(s.turns[0].startedAtMs,0);
  assert.equal(s.turns[0].endedAtMs,0);
  assert.equal(s.turns[2].endedAtMs,500);
});

test('report states demo provenance, limited scope, and absent final decision', () => {
  const report=exportReport(makeDemoSession('leo'));
  assert.match(report,/simulated/i);
  assert.match(report,/reading/i);
  assert.match(report,/writing/i);
  assert.match(report,/Final teacher decision: Not recorded/);
  assert.match(report,/not validated/i);
});

test('all department courses are available only as explicit teacher decisions', () => {
  assert.equal(COURSES.length,10);
  assert.ok(!COURSES.includes('Spanish 5 Honors'));
  assert.ok(COURSES.includes('Advanced Spanish Literature and Culture'));
});

test('an invalid saved decision still requires teacher review', () => {
  const s=makeDemoSession('maya');
  s.review.placement='Automatic success';
  assert.equal(assessSession(s).needsReview,true);
  assert.match(exportReport(s),/Final teacher decision: Not recorded/);
});

test('marks cannot turn a no-answer choice into language evidence', () => {
  let s=newSession({mode:'demo'});
  while(!s.complete) s=respond(s,{kind:'unknown'});
  for(const turn of s.turns) s.review.marks[turn.id]='demonstrated';
  assert.equal(assessSession(s).suggestedCourse,null);
  assert.ok(assessSession(s).evidence.every(e=>e.status==='unassessed'));
});

test('report preserves oral rubric observations with teacher provenance', () => {
  const s=makeDemoSession('leo');
  const suggestedBefore=assessSession(s).suggestedCourse;
  s.review.scores={speaking:3,listening:2,grammar:2,vocabulary:4};
  const report=exportReport(s);
  for(const [label,value] of [['Speaking',3],['Listening',2],['Grammar',2],['Vocabulary',4]]) {
    assert.ok(report.includes(`${label}: ${value} / 4 (teacher-entered observation)`));
  }
  assert.match(report,/not AI scores/i);
  assert.equal(assessSession(s).suggestedCourse,suggestedBefore);
});

test('report omits unsupported or invalid rubric values rather than asserting evidence', () => {
  const s=makeDemoSession('leo');
  s.review.scores={speaking:null,listening:0,grammar:5,vocabulary:'3',reading:null,writing:5,confidence:4};
  const report=exportReport(s);
  assert.match(report,/No (oral )?rubric observations recorded/);
  assert.doesNotMatch(report,/Reading: null|Writing: 5|confidence:|Speaking: null|Listening: 0|Grammar: 5|Vocabulary: 3/);
});

test('new sessions capture coursework without treating years as proficiency', () => {
  const coursework={years:10,priorCourses:'Spanish 3, Spanish 4',highestCourse:'Spanish 4',learningSetting:'School and home',transcriptSummary:'Invented course summary'};
  const s=newSession({mode:'practice',coursework,conditions:{promptDisplay:'audio-first',questionTextVisible:false,localAudioPlayed:true,captionsRevealed:false,maxDurationMs:180000}});
  assert.deepEqual(s.learner.coursework,coursework);
  assert.equal(s.conditions.promptDisplay,'audio-first');
  assert.equal(assessSession(s).suggestedCourse,null);
  coursework.years=1;
  assert.equal(s.learner.coursework.years,10);
});

test('legacy normalization preserves evidence and notes while migrating the duplicate course', () => {
  assert.equal(typeof domain.normalizeSession,'function');
  const old={id:'legacy',createdAt:'2026-10-26T12:00:00.000Z',mode:'practice',learner:{name:'Invented'},turns:[{id:'t1',question:'¿Qué pasó?',answer:'  fui al parque  ',transcript:'Teacher transcribed: fui al parque'}],complete:true,currentPrompt:null,review:{marks:{t1:'developing'},scores:{speaking:2},placement:'Spanish 5 Honors',notes:'  Keep these notes.\nSecond line.  ',proposedPlacement:'Spanish 5 Honors'}};
  const before=JSON.stringify(old), s=domain.normalizeSession(old);
  assert.equal(JSON.stringify(old),before);
  assert.equal(s.review.placement,'Advanced Spanish Language and Culture');
  assert.equal(s.review.proposedPlacement,'Advanced Spanish Language and Culture');
  assert.deepEqual(s.turns,old.turns);
  assert.equal(s.review.notes,old.review.notes);
  assert.deepEqual(s.learner.coursework,{years:null,priorCourses:'',highestCourse:'',learningSetting:'',transcriptSummary:''});
  assert.deepEqual(s.review.context,{status:'pending',repeatRationale:''});
  assert.equal(s.review.criteria.present,'unassessed');
  assert.equal(s.review.criteriaSources.present,'unassessed');
  assert.equal(s.review.scores.reading,null);
  assert.deepEqual(domain.normalizeSession(JSON.parse(JSON.stringify(s))),s);
});

function withCriteria(values,source='teacher') {
  const s=newSession({mode:'practice'});
  s.review.criteria={...values};
  s.review.criteriaSources={present:source,past:source,future:source,subjunctive:source};
  return s;
}

test('explicit qualitative criteria compare to Pablo’s course descriptions without an automatic final decision', () => {
  for(const [criteria,expected] of [
    [{present:'basic',past:'basic',future:'basic',subjunctive:'not-yet'},'Spanish 2'],
    [{present:'comfortable',past:'good',future:'good',subjunctive:'some'},'Spanish 3'],
    [{present:'comfortable',past:'good',future:'good',subjunctive:'consistent'},'Spanish 4–5 review'],
    [{present:'not-yet',past:'not-yet',future:'not-yet',subjunctive:'not-yet'},null]
  ]) {
    const s=withCriteria(criteria), a=assessSession(s);
    assert.equal(a.suggestedCourse,expected);
    assert.equal(s.review.placement,'');
    assert.equal(a.source,'teacher');
    assert.match(a.summary,/qualitative|criteria/i);
    assert.equal(a.criteriaComparison.length,4);
    assert.ok(a.criteriaComparison.every(c=>c.source==='teacher'));
  }
});

test('partially assessed or mixed-source criteria cannot yield a course comparison', () => {
  const values={present:'comfortable',past:'good',future:'good',subjunctive:'some'};
  for(const key of ['present','past','future','subjunctive']) {
    const partial=withCriteria({...values,[key]:'unassessed'});
    assert.equal(assessSession(partial).suggestedCourse,null);
    const mixed=withCriteria(values);
    mixed.review.criteriaSources[key]='authored-example';
    assert.equal(assessSession(mixed).suggestedCourse,null);
    assert.equal(assessSession(mixed).source,'mixed');
    const unsourced=withCriteria(values);
    unsourced.review.criteriaSources[key]='unassessed';
    assert.equal(assessSession(unsourced).suggestedCourse,null);
  }
});

test('Spanish 1 requires explicit teacher confirmation of no previous experience', () => {
  const s=withCriteria({present:'not-yet',past:'not-yet',future:'not-yet',subjunctive:'not-yet'});
  assert.equal(assessSession(s).suggestedCourse,null);
  s.review.noPriorExperienceConfirmed=true;
  assert.equal(assessSession(s).suggestedCourse,'Spanish 1');
  assert.equal(assessSession(s).source,'teacher');
  const blank=newSession({mode:'practice'});
  blank.review.noPriorExperienceConfirmed=true;
  assert.equal(assessSession(blank).suggestedCourse,'Spanish 1');
});

test('a no-experience checkbox does not override contradictory coursework or established criteria', () => {
  const prior=newSession({mode:'practice',coursework:{years:3,highestCourse:'Spanish 3'}});
  prior.review.noPriorExperienceConfirmed=true;
  assert.equal(assessSession(prior).suggestedCourse,null);
  assert.match(assessSession(prior).contextFlags.join(' '),/conflict|contradict|experience/i);
  const skilled=withCriteria({present:'comfortable',past:'good',future:'good',subjunctive:'some'});
  skilled.review.noPriorExperienceConfirmed=true;
  assert.equal(assessSession(skilled).suggestedCourse,null);
});

test('a saved practice session cannot borrow authored criteria as an assessment', () => {
  const s=withCriteria({present:'comfortable',past:'good',future:'good',subjunctive:'consistent'},'authored-example');
  assert.equal(assessSession(s).suggestedCourse,null);
});

test('expanded session fields round-trip without creating teacher evidence or changing saved work', () => {
  const s=withCriteria({present:'basic',past:'basic',future:'basic',subjunctive:'not-yet'});
  s.review.context={status:'reviewed',repeatRationale:'Reason preserved exactly.  '};
  s.review.notes='  Notes preserved exactly.\n';
  s.review.proposedPlacement='Spanish 3';
  s.review.placement='Spanish 2';
  s.review.scores.reading=2;
  s.learner.coursework={years:2.5,priorCourses:'Local A / B',highestCourse:'Spanish 1',learningSetting:'Invented school',transcriptSummary:'Fictional summary'};
  s.written={taskId:'invented-task',readingAnswer:'Sí.',writingAnswer:'Mi respuesta.',submittedAt:'2026-10-30T12:00:00.000Z'};
  s.conditions={promptDisplay:'audio-first',questionTextVisible:false,localAudioPlayed:true,captionsRevealed:false,maxDurationMs:180000};
  const original=JSON.stringify(s);
  const restored=domain.normalizeSession(JSON.parse(original));
  assert.deepEqual(restored,s);
  assert.equal(JSON.stringify(s),original);
  assert.equal(assessSession(restored).suggestedCourse,'Spanish 2');
});

test('authored criteria are seeded only by the complete fixture helper', () => {
  let s=newSession({mode:'demo',scenarioId:'ines'});
  while(!s.complete)s=sample(s);
  assert.equal(assessSession(s).suggestedCourse,null);
  assert.equal(s.review.criteria.present,'unassessed');
  const seeded=makeDemoSession('ines');
  assert.equal(assessSession(seeded).suggestedCourse,'Spanish 4–5 review');
  assert.equal(seeded.review.criteriaSources.subjunctive,'authored-example');
  assert.equal(seeded.review.noPriorExperienceConfirmed,false);
});

test('context review is required for higher courses and unavailable context needs an explanation', () => {
  assert.equal(typeof domain.getDecisionIssues,'function');
  const s=newSession({mode:'practice'});
  assert.deepEqual(domain.getDecisionIssues(s,'Spanish 1'),[]);
  assert.match(domain.getDecisionIssues(s,'Spanish 2').join(' '),/context|coursework/i);
  s.review.context.status='unavailable';
  assert.match(domain.getDecisionIssues(s,'Spanish 2').join(' '),/notes|explain/i);
  s.review.notes='No earlier course information was available in this invented example.';
  assert.deepEqual(domain.getDecisionIssues(s,'Spanish 2'),[]);
  s.review.context.status='reviewed';
  s.review.notes='';
  assert.deepEqual(domain.getDecisionIssues(s,'Spanish 2'),[]);
  assert.ok(domain.getDecisionIssues(s,'Automatic success').length);
});

test('repeating a prior course or moving lower requires an explicit rationale including honors aliases', () => {
  assert.equal(typeof domain.getDecisionIssues,'function');
  const s=newSession({mode:'practice',coursework:{highestCourse:'Spanish 3 Honors'}});
  s.review.context.status='reviewed';
  assert.match(domain.getDecisionIssues(s,'Spanish 3').join(' '),/repeat|lower|reason/i);
  assert.ok(domain.getDecisionIssues(s,'Spanish 1').length);
  assert.deepEqual(domain.getDecisionIssues(s,'Spanish 4'),[]);
  s.review.context.repeatRationale='Prior course title does not match demonstrated preparation.';
  assert.deepEqual(domain.getDecisionIssues(s,'Spanish 3'),[]);
  s.learner.coursework.highestCourse='Spanish 5 Honors';
  s.review.context.repeatRationale='';
  assert.ok(domain.getDecisionIssues(s,'Advanced Spanish Language and Culture').length);
});

test('report preserves six skills, written work, manual transcript, conditions and contextual rationale', () => {
  const s=withCriteria({present:'comfortable',past:'good',future:'good',subjunctive:'some'});
  s.learner.coursework={years:3,priorCourses:'Spanish 1 and 2',highestCourse:'Spanish 2',learningSetting:'School',transcriptSummary:'Invented transcript review'};
  s.review.context={status:'reviewed',repeatRationale:'Invented reason for the placement'};
  s.review.scores={speaking:3,listening:2,reading:4,writing:3,grammar:2,vocabulary:4};
  s.review.placement='Spanish 3';
  s.written={taskId:'invented-task',readingAnswer:'Fue al museo.',writingAnswer:'Me gustaría visitar el museo.',submittedAt:'2026-10-30T12:00:00.000Z'};
  s.turns=[{id:'t1',question:'¿Qué hiciste?',answer:'Spoken response',focus:'Past',kind:'recorded',transcript:'Fui al museo. (entered by teacher)'}];
  s.conditions={promptDisplay:'audio-first',questionTextVisible:true,localAudioPlayed:true,captionsRevealed:true,maxDurationMs:180000};
  const report=exportReport(s);
  for(const text of ['Reading: 4 / 4 (teacher-entered observation)','Writing: 3 / 4 (teacher-entered observation)','Invented transcript review','Invented reason for the placement','Spanish 1 and 2','Fue al museo.','Me gustaría visitar el museo.','Fui al museo. (entered by teacher)','audio-first','teacher','Final teacher decision: Spanish 3']) assert.ok(report.includes(text),text);
  assert.match(report,/manual transcript|teacher-entered transcript/i);
  assert.match(report,/not AI scores/);
  assert.match(report,/written.*unassessed|written.*not.*automatic/is);
});

test('written report exports the saved task snapshot even when the current task has changed', () => {
  const s=newSession({mode:'practice'});
  const historical={id:'beginner',title:'El club del martes · primera edición',passage:'El martes, Luz lleva tres mapas al club. El grupo compara las rutas antes de salir.',readingPrompt:'Según este texto, ¿qué lleva Luz?',writingPrompt:'Escribe dos frases sobre una ruta inventada.',note:'Original invented task, saved before the later revision.'};
  assert.notEqual(getWrittenTask('beginner').passage,historical.passage);
  s.written={taskId:'beginner',taskSnapshot:historical,source:'learner-authored',readingAnswer:'Lleva tres mapas.',writingAnswer:'La ruta pasa por un parque. Después llega al río.',submittedAt:'2026-10-30T14:00:00.000Z'};
  const before=JSON.stringify(s), report=exportReport(s);
  for(const expected of [historical.title,historical.passage,historical.readingPrompt,historical.writingPrompt,'Response source: learner-authored','Lleva tres mapas.','La ruta pasa por un parque. Después llega al río.'])assert.ok(report.includes(expected),expected);
  assert.ok(!report.includes(getWrittenTask('beginner').passage));
  assert.equal(JSON.stringify(s),before);
});

test('legacy written reports state a missing snapshot instead of substituting current task content', () => {
  const s=newSession({mode:'practice'});
  s.written={taskId:'beginner',readingAnswer:'Saved earlier answer.',writingAnswer:'Saved earlier writing.',submittedAt:null};
  const report=exportReport(s);
  assert.match(report,/Task snapshot: Not recorded/);
  assert.match(report,/Response source: Not recorded/);
  assert.ok(!report.includes(getWrittenTask('beginner').passage));
  assert.ok(report.includes('Saved earlier answer.'));
});
