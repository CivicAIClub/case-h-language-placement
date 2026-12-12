import test from 'node:test';
import assert from 'node:assert/strict';
import {assessSession, exportReport, finishSession, getDecisionIssues, newSession} from '../src/domain.js';
import {listeningActivity} from '../src/listening.js';
import {compareSpokenTurns, spokenFollowup} from '../src/spoken-evidence.js';
import {recordingClips, recordingReviewStatus} from '../src/oral-review.js';

const heard = (promptId,text) => ({
  id:promptId, promptId, kind:'recorded', question:'¿Qué piensas?', answer:'Recorded response',
  speech:{source:'local-whisper',version:1,status:'heard',text}
});
const start = heard('opening','Juego al fútbol con mi familia.');
const past = heard('past-event','Ayer fui al parque porque tenía un partido.');
const end = heard('future','El próximo año practicaré español cada semana.');
const passage = listeningActivity('bread-v1');
const story = {
  ...heard('listen-story','Se fue la luz cuando la masa estaba lista. Por eso usaron el horno de una vecina.'),
  question:passage.question, listening:passage,
  listeningSupport:{starts:1,completions:1,transcriptShown:false,audioIssue:false}
};

function completed(turns=[start,past,end]) {
  const s = finishSession(newSession({mode:'practice',conditions:{responseMode:'recording'}}),'finished');
  s.turns = structuredClone(turns);
  s.hasRecording = true;
  s.recordingPersistent = true;
  s.review.clipChecks = {whole:'reviewed'};
  return s;
}

test('a listening reply needs complete unaided audio to contribute any machine cue',()=>{
  const valid = compareSpokenTurns([start,story,end]);
  assert.equal(valid.course,'Spanish 2');
  assert.deepEqual(valid.evidence[1].features,['past','listening']);
  assert.equal(spokenFollowup(story).next,'opinion');
  assert.doesNotMatch(exportReport(completed([start,story,end])),/Check listening separately/);
  for(const patch of [{transcriptShown:true},{audioIssue:true},{completions:0},{starts:0}]) {
    const supported = {...story,listeningSupport:{...story.listeningSupport,...patch}};
    const session = completed([start,supported,end]);
    session.review.marks[story.id]='developing';
    const assessment = assessSession(session);
    assert.equal(assessment.spoken.course,null);
    assert.deepEqual(assessment.spoken.missing,['Past event']);
    assert.equal(assessment.evidence[1].source,'teacher');
    assert.notEqual(spokenFollowup(supported)?.next,'opinion');
    assert.match(exportReport(session),/Question 2 excluded from the speech comparison/i);
    assert.match(exportReport(session),/Check listening separately/);
  }
  const wrongPassage = {...story,listening:listeningActivity('garden-v1')};
  assert.equal(compareSpokenTurns([start,wrongPassage,end]).course,null);
});

test('a follow-up based on a displayed story cannot reintroduce its tense evidence',()=>{
  const supported={...story,listeningSupport:{...story.listeningSupport,transcriptShown:true}};
  const followup=heard('story-context','El sábado fui a casa cuando se fue la luz.');
  assert.equal(compareSpokenTurns([start,supported,followup,end]).course,null);
  const echo=heard('story-context',passage.lines[0].text);
  assert.equal(compareSpokenTurns([start,echo,end]).course,null);
  assert.match(spokenFollowup(supported).reason,/text was shown/i);
});

test('one speaker telling stories at home does not establish both viewpoints',()=>{
  const reply = text=>({...heard('listen-viewpoints',text),listeningSupport:{completions:1}});
  const one=reply('Me gusta escuchar historias con mi abuela en casa.');
  const two=reply('Alba quiere grabar historias y a Clara le importa la privacidad.');
  assert.equal(compareSpokenTurns([one]).evidence.length,0);
  assert.deepEqual(compareSpokenTurns([two]).evidence[0].features,['listening']);
});

test('repeating a listening script or a prompt never supplies independent language evidence',()=>{
  for(const text of [passage.lines[0].text,'Ya teníamos la masa lista cuando se fue la luz.',story.question+' '+passage.lines[0].text]) {
    const echo = {...story,speech:{...story.speech,text}};
    const comparison = compareSpokenTurns([start,echo,end]);
    assert.equal(comparison.course,null);
    assert.deepEqual(comparison.evidence.map(item=>item.turn),[1,3]);
    assert.match(exportReport(completed([start,echo,end])),/repeats the passage/i);
  }
  const repeated = {...end,speech:{...end.speech,text:end.question+' '+end.speech.text}};
  const misplaced = heard('preference',end.speech.text);
  assert.equal(compareSpokenTurns([start,past,misplaced,repeated]).course,null);
});

test('a negated account of the story is not counted as recalling both details',()=>{
  for(const text of ['No se fue la luz y usaron el horno de la vecina.',
    'Se fue la luz pero la vecina no les prestó el horno.']) {
    const reply={...story,speech:{...story.speech,text}};
    assert.equal(compareSpokenTurns([reply]).evidence.some(e=>e.features.includes('listening')),false);
    assert.equal(spokenFollowup(reply).next,'story-context');
  }
  const negativeForm={...story,speech:{...story.speech,text:'No había luz y usaron el horno de una vecina.'}};
  assert.equal(spokenFollowup(negativeForm).next,'opinion');
});

test('temporary media and stale clip metadata cannot support a decision or speech comparison',()=>{
  for(const changes of [{recordingPersistent:false},{hasRecording:false},{recordingSegments:[{id:'one',chunkCount:1,state:'open'}]}]) {
    const session = Object.assign(completed(),{
      recordingAttemptId:'attempt',recordingSegments:[{id:'one',chunkCount:1,state:'sealed'}]
    },changes);
    session.review.clipChecks=Object.fromEntries(recordingClips(session).map(clip=>[clip.key,'reviewed']));
    session.review.placement='Spanish 1';
    assert.notEqual(recordingReviewStatus(session),'Recording reviewed');
    assert.ok(getDecisionIssues(session,'Spanish 1',{saving:true}).length);
    assert.equal(assessSession(session).needsReview,true);
    assert.equal(assessSession(session).spoken.course,null);
    assert.match(exportReport(session),/Speech comparison withheld/i);
  }
});

test('recovery holds the machine comparison and leaves reviewed clips available to faculty',()=>{
  for(const recovery of [{partial:true},{unmergedTurns:[past]}]) {
    const session=completed();
    session.recordingRecovery=recovery;
    const a=assessSession(session);
    assert.equal(a.spoken.course,null);
    assert.match(a.spoken.hold,/partial|recovered|checkpoint/i);
    assert.equal(a.spoken.evidence.length,3);
    assert.deepEqual(getDecisionIssues(session,'Spanish 1',{saving:true}),[]);
  }
});

test('a legacy recording of skipped prompts still needs a spoken response',()=>{
  const session=completed([{kind:'unknown'},{kind:'not-learned'}]);
  delete session.conditions.responseMode;
  assert.match(getDecisionIssues(session,'Spanish 1',{saving:true}).join(' '),/spoken response/i);
});

test('a no-experience confirmation cannot override basic language observations',()=>{
  const s=completed();
  s.review.noPriorExperienceConfirmed=true;
  s.review.placement='Spanish 1';
  s.review.criteria={present:'basic',past:'basic',future:'basic',subjunctive:'not-yet'};
  s.review.criteriaSources=Object.fromEntries(Object.keys(s.review.criteria).map(id=>[id,'teacher']));
  assert.equal(assessSession(s).suggestedCourse,null);
  assert.equal(assessSession(s).needsReview,true);
  assert.match(getDecisionIssues(s,'Spanish 1',{saving:true}).join(' '),/conflicts/i);
  assert.equal(s.review.placement,'Spanish 1');
  s.review.noPriorExperienceConfirmed=false;
  assert.equal(assessSession(s).suggestedCourse,'Spanish 2');
  assert.deepEqual(getDecisionIssues(s,'Spanish 1',{saving:true}),[]);
});

test('an exact course name in the invitation still requires repeat or lower placement rationale',()=>{
  const s=completed();
  s.learner.coursework.priorCourses='Spanish 3 Honors';
  s.review.context.status='reviewed';
  s.review.noPriorExperienceConfirmed=true;
  assert.equal(assessSession(s).suggestedCourse,null);
  assert.match(getDecisionIssues(s,'Spanish 1').join(' '),/conflicts/i);
  s.review.noPriorExperienceConfirmed=false;
  assert.match(getDecisionIssues(s,'Spanish 3').join(' '),/repeating/i);
  assert.deepEqual(getDecisionIssues(s,'Spanish 4'),[]);
  s.learner.coursework.priorCourses='No previous Spanish courses';
  s.review.noPriorExperienceConfirmed=true;
  assert.equal(assessSession(s).suggestedCourse,'Spanish 1');
});
