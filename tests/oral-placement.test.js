import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createLocalStore} from '../local-store.mjs';
import {assessSession, exportReport, finishSession, getDecisionIssues, newSession, respond} from '../src/domain.js';
import {LITERATURE_COURSE, recordingClips, recordingReviewStatus} from '../src/oral-review.js';
import {withRecordingMetadata} from '../src/recording-state.js';
import {intakeView, skillReview} from '../src/placement-view.js';
import {validateSession} from '../src/storage.js';
import {createWrittenWork} from '../src/written.js';

function practice(responseMode = 'recording') {
  return newSession({mode:'practice', name:'Invented learner', conditions:{responseMode,entry:'sundial-demo'}});
}
function completed() {
  return finishSession(respond(practice(), {kind:'recorded',atMs:1000}));
}
function reviewed(session) {
  session.review.clipChecks = Object.fromEntries(recordingClips(session).map(clip => [clip.key,'reviewed']));
  return session;
}
async function storeFor(t) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'habla-oral-test-'));
  t.after(() => rm(dataDir, {recursive:true, force:true}));
  return createLocalStore({dataDir});
}

test('registration controls the local invitation and only five of the seven rubric areas take oral observations', () => {
  assert.match(intakeView(false), /data-action="start-intake" disabled/);
  assert.doesNotMatch(intakeView(true), /data-action="start-intake" disabled/);
  const session=practice();
  const html=skillReview(session, () => '', String);
  assert.deepEqual([...html.matchAll(/data-skill="(\w+)"/g)].map(match=>match[1]).sort(),
    ['content','grammar','listening','speaking','vocabulary']);
  assert.match(html,/reading and writing/i);
  assert.equal(assessSession(session).coverage.at(-1).status,'Outside the oral assessment');
});

test('recording accepts spoken or skipped turns, while typed rehearsal and missing audio cannot supply a decision', () => {
  assert.throws(()=>respond(practice(),{kind:'typed',text:'Una respuesta inventada.'}),/spoken/);
  const rehearsal=finishSession(respond(practice('rehearsal'),{kind:'typed',text:'Un ensayo.'}));
  assert.match(getDecisionIssues(rehearsal,'Spanish 1').join(' '),/text rehearsal/i);
  const session=completed();
  assert.equal(recordingReviewStatus(session),'Recording missing');
  assert.match(getDecisionIssues(session,'Spanish 1').join(' '),/saved recording/i);
  session.turns[0].kind='typed';
  assert.equal(validateSession(session),false);
});

test('unclear and changed clips require follow-up or renewed review without changing proficiency', () => {
  const session=completed();
  session.hasRecording=true;
  session.recordingAttemptId='attempt';
  session.recordingSegments=['one','two'].map((id,i)=>({id,chunkCount:1,endOffsetMs:(i+1)*500,state:'sealed',partial:i===0}));
  const [first,second]=recordingClips(session);
  session.review.clipChecks={[first.key]:'reviewed'};
  assert.equal(recordingReviewStatus(session),'Recording to review');
  session.review.clipChecks[second.key]='unclear';
  assert.equal(recordingReviewStatus(session),'Follow-up needed');
  assert.equal(assessSession(session).suggestedCourse,null);
  assert.match(exportReport(session),/Clip 2: Audio unclear/);
  session.review.clipChecks[second.key]='reviewed';
  assert.deepEqual(getDecisionIssues(session,'Spanish 1'),[]);
  session.turns[0].kind='unknown';
  assert.match(getDecisionIssues(session,'Spanish 1').join(' '),/spoken response/);
  session.recordingSegments[1].endOffsetMs++;
  assert.equal(recordingReviewStatus(session),'Recording to review');
});

test('course availability refers to the precise intake year and preserves historical decisions', () => {
  const session=newSession({mode:'demo',conditions:{responseMode:'example'}});
  session.complete=true;session.review.context.status='reviewed';
  session.review.intakeStartYear=2026;session.review.literatureConfirmedFor=2026;
  assert.match(getDecisionIssues(session,LITERATURE_COURSE).join(' '),/unavailable/);
  session.review.intakeStartYear=2027;
  assert.match(getDecisionIssues(session,LITERATURE_COURSE).join(' '),/confirm/);
  session.review.literatureConfirmedFor=2027;
  assert.deepEqual(getDecisionIssues(session,LITERATURE_COURSE),[]);
  const earlier=newSession({mode:'demo'});earlier.review.context.status='reviewed';
  assert.match(getDecisionIssues(earlier,LITERATURE_COURSE).join(' '),/confirm/);
  earlier.review.placement=LITERATURE_COURSE;
  assert.deepEqual(getDecisionIssues(earlier,LITERATURE_COURSE),[]);
  assert.match(getDecisionIssues(earlier,LITERATURE_COURSE,{saving:true}).join(' '),/confirm/);
});

test('earlier written evidence remains readable, and new oral sessions cannot attach written work', () => {
  const historical=newSession();
  historical.written=createWrittenWork({taskId:'beginner',readingAnswer:'Una respuesta.',writingAnswer:'En el parque.'});
  assert.equal(validateSession(historical),true);
  assert.match(exportReport(historical),/En el parque/);
  const session=practice();session.written=structuredClone(historical.written);
  assert.equal(validateSession(session),false);
  delete session.written;
  session.review.scores.reading=4;
  assert.equal(validateSession(session),false);
});

test('the local service requires every durable recording clip before accepting a new final decision', async t => {
  const store=await storeFor(t);
  const draft=await store.save(practice());
  const attemptId='mock-attempt';
  await store.beginRecovery(draft.id,{attemptId,sessionCreatedAt:draft.createdAt});
  for(const [index,id] of ['first','second'].entries()) {
    const startOffsetMs=index*500,endOffsetMs=startOffsetMs+500;
    const mimeType='video/webm',buffer=Buffer.from('invented media bytes '+id);
    await store.createSegment(draft.id,attemptId,id,{mimeType,startOffsetMs});
    await store.appendChunk(draft.id,attemptId,id,0,{mimeType,buffer,endOffsetMs,sha256:createHash('sha256').update(buffer).digest('hex')});
    await store.sealSegment(draft.id,attemptId,id,{chunkCount:1,endOffsetMs,partial:index===0});
  }
  const manifest=await store.getRecovery(draft.id);
  const finished=finishSession(respond(draft,{kind:'recorded',atMs:900}));
  const session=withRecordingMetadata(finished,{id:draft.id,attemptId,segments:manifest.segments,persistent:true});
  session.review.placement='Spanish 1';
  await assert.rejects(store.save(session),/review every saved clip/i);
  const omitted=structuredClone(session);
  omitted.recordingSegments.pop();
  await assert.rejects(store.save(reviewed(omitted)),/current clips/i);
  assert.equal((await store.list())[0].review.placement,'');
  const saved=await store.save(reviewed(session));
  assert.equal(saved.review.placement,'Spanish 1');
  assert.equal(recordingReviewStatus((await store.list())[0]),'Recording reviewed');
});

test('changing an existing unrecorded practice, a rehearsal mode, or a nonexistent recording cannot create a placement', async t => {
  const store=await storeFor(t);
  const old=await store.save(newSession({mode:'practice'}));
  old.review.placement='Spanish 1';
  await assert.rejects(store.save(old),/saved recording/i);
  const rehearsal=await store.save(practice('rehearsal'));
  delete rehearsal.conditions.responseMode;
  await assert.rejects(store.save(rehearsal),/original conversation/i);
  const missing=completed();
  missing.hasRecording=true;
  missing.review.placement='Spanish 1';
  await assert.rejects(store.save(reviewed(missing)),/has not reached local storage/i);
});

test('a legacy single-file recording decision refers to the exact media the reviewer heard', async t => {
  const store=await storeFor(t);
  const session=completed();
  delete session.conditions.responseMode;
  const saved=await store.save(session);
  const bytes=Buffer.from('fictional recording bytes');
  await store.saveRecording(saved.id,bytes,'video/webm');
  saved.hasRecording=true;
  saved.review.placement='Spanish 1';
  saved.review.wholeMediaHash='a'.repeat(64);
  await assert.rejects(store.save(reviewed(saved)),/current recording/);
  saved.review.wholeMediaHash=createHash('sha256').update(bytes).digest('hex');
  await store.save(reviewed(saved));
  await store.saveRecording(saved.id,bytes,'video/webm');
  await assert.rejects(store.saveRecording(saved.id,Buffer.from('changed media'),'video/webm'),/clear the review/i);
  assert.deepEqual((await store.getRecording(saved.id)).buffer,bytes);
});
