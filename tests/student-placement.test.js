import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAppServer} from '../server.mjs';
import {newSession,respond,finishSession} from '../src/domain.js';
import {STUDENT_ENTRY,studentReceipt,studentSnapshot,referenceFor,studentRecoveryNeeded} from '../src/student-attempt.js';
import {STUDENT_PROMPTS,solAudioUrl} from '../src/student-audio.js';
import {createServerRepository} from '../src/server-repository.js';

const attempt=()=>newSession({mode:'practice',conditions:{entry:STUDENT_ENTRY,responseMode:'recording'}});
async function site(t) {
  const dir=await mkdtemp(join(tmpdir(),'placement-student-test-'));
  const server=createAppServer({dataDir:dir});
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  t.after(async()=>{await new Promise(ok=>server.close(ok));await rm(dir,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+server.address().port;
  return {base,student:createServerRepository({baseUrl:base,student:true}),staff:createServerRepository({baseUrl:base})};
}

test('student saves have a private reference and never replace notes or prior coursework entered by faculty',async t=>{
  const {base,student,staff}=await site(t);
  const first=(await student.save(attempt())).session;
  const pretendRecording={...finishSession(first),hasRecording:true,recordingPersistent:true,recordingAttemptId:'undelivered'};
  await assert.rejects(student.save(pretendRecording),e=>e.status===422);
  assert.match(first.learner.name,/^Placement [A-F0-9]{8}$/);
  const second=(await student.save(respond(first,{kind:'recorded',atMs:1000}))).session;
  const annotated=structuredClone(second);
  annotated.learner.coursework.transcriptSummary='Faculty-only prior course';
  annotated.review.notes='Faculty-only teacher note';
  annotated.turns[0].transcript='Faculty-only transcript edit';
  await staff.save(annotated);
  const own=await student.getStudentAttempt(first.id);
  assert.equal(own.id,first.id);assert.doesNotMatch(JSON.stringify(own),/Faculty-only/);
  await assert.rejects(student.save(second),e=>e.status===409);
  own.review.notes='Student form cannot set a teacher note';
  await student.save(own);
  const stored=(await staff.list())[0];
  assert.equal(stored.review.notes,annotated.review.notes);
  assert.equal(stored.learner.coursework.transcriptSummary,annotated.learner.coursework.transcriptSummary);
  assert.equal(stored.turns[0].transcript,annotated.turns[0].transcript);
  const normal=(await staff.save(newSession({mode:'demo'}))).session;
  assert.equal(await student.getStudentAttempt(normal.id),null);
  assert.equal(await student.getStudentAttempt(attempt().id),null);
  assert.equal((await fetch(base+'/api/student-attempts')).status,404);
});

test('a receipt distinguishes a confirmed spoken response, missing evidence and a pending media save',()=>{
  const s=attempt();
  assert.equal(studentReceipt(s,{confirmed:true}).status,'pending');
  const finished=finishSession(respond(s,{kind:'recorded',atMs:1000}));
  assert.equal(studentReceipt(finished,{confirmed:true}).status,'follow-up');
  const draft={id:finished.id,segments:[{chunkCount:0}],checkpoint:{session:finished}};
  assert.equal(studentRecoveryNeeded(finished,draft),false);
  assert.equal(studentRecoveryNeeded(finished,{...draft,segments:[{chunkCount:0,bufferedBytes:100}]}),true);
  finished.hasRecording=true;
  assert.equal(studentReceipt(finished,{confirmed:true}).status,'pending');
  finished.recordingPersistent=true;
  assert.equal(studentReceipt(finished,{confirmed:true,recoveryPending:true}).status,'pending');
  assert.equal(studentReceipt(finished,{confirmed:false}).status,'pending');
  assert.equal(studentReceipt(finished,{confirmed:true}).status,'submitted');
  finished.turns=[{kind:'unknown'}];
  assert.equal(studentReceipt(finished,{confirmed:true}).status,'follow-up');
  assert.equal(studentSnapshot(newSession({mode:'demo'})),null);
  assert.equal(referenceFor('example-maya'),'');
});

test('student and staff addresses work and all authored Sol prompts have local seekable audio',async t=>{
  const {base}=await site(t);
  for(const route of ['/','/?entry=sundial','/studio','/studio/','/student.css']){
    assert.equal((await fetch(base+route)).status,200,route);
  }
  assert.equal(solAudioUrl('other'),null);
  for(const id of ['greeting',...STUDENT_PROMPTS.keys()]){
    const r=await fetch(base+solAudioUrl(id),{headers:{Range:'bytes=0-127'}});
    assert.equal(r.status,206);assert.equal(r.headers.get('content-type'),'audio/mpeg');
    assert.ok(Number(r.headers.get('content-range').split('/')[1])>5000);
    assert.equal((await r.arrayBuffer()).byteLength,128);
  }
});

test('a faculty invitation reuses its original identity, keeps coursework with faculty and rejects a second start at the old revision',async t=>{
  const {student,staff}=await site(t);
  const invitation=attempt();
  invitation.conditions.invited=true;
  invitation.learner.name='Lina Example';
  invitation.learner.coursework.priorCourses='Fictional Spanish 2';
  await assert.rejects(student.save(invitation),e=>e.status===400);
  await staff.save(invitation);
  const linked=await student.getStudentAttempt(invitation.id);
  assert.equal(linked.learner.name,'Lina');assert.equal(linked.learner.coursework.priorCourses,'');
  linked.conditions.studentStarted=true;
  const [a,b]=await Promise.allSettled([student.save(linked),student.save(linked)]);
  assert.deepEqual([a.status,b.status].sort(),['fulfilled','rejected']);
  const current=await student.getStudentAttempt(invitation.id);
  assert.equal(current.conditions.studentStarted,true);
  await assert.rejects(student.save({...current,conditions:{...current.conditions,invited:false}}),e=>e.status===409);
  const rows=await staff.list();
  assert.equal(rows.length,1);assert.equal(rows[0].id,invitation.id);
  assert.equal(rows[0].learner.name,'Lina Example');assert.equal(rows[0].learner.coursework.priorCourses,'Fictional Spanish 2');
  // Faculty can reset an unused zero-turn invitation while keeping the learner's identity and prior coursework.
  const reset=structuredClone(rows[0]);reset.conditions.studentStarted=false;
  await staff.save(reset);
  const reopened=await student.getStudentAttempt(invitation.id);
  assert.equal(reopened.conditions.studentStarted,false);
  assert.equal((await staff.list())[0].learner.coursework.priorCourses,'Fictional Spanish 2');
});
