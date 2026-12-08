import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession,respond,exportReport} from '../src/domain.js';
import {recoveryResumeIssue,withRecordingMetadata,locateRecordingSegment} from '../src/recording-state.js';
import * as recordingState from '../src/recording-state.js';
const session=()=>({...newSession({mode:'practice',name:'Invented recovery'}),revision:2});
const summary=s=>({id:s.id,attemptId:'attempt-one',persistent:true,lastDurableMs:12000,segments:[{id:'clip-one',mimeType:'video/webm',startOffsetMs:0,endOffsetMs:12000,partial:true,state:'sealed',chunkCount:3}]});
test('resume requires the same unfinished current revision and remaining time',()=>{const s=session(),d={id:s.id,sessionCreatedAt:s.createdAt,checkpoint:{session:s,baseRevision:2,elapsedMs:12000}};assert.equal(recoveryResumeIssue(d,s),'');assert.match(recoveryResumeIssue(d,{...s,revision:3}),/changed/);assert.match(recoveryResumeIssue(d,{...s,complete:true}),/finished/);assert.match(recoveryResumeIssue(d,null),/not available/);assert.match(recoveryResumeIssue({...d,checkpoint:{...d.checkpoint,elapsedMs:240000}},s),/time/);});
test('recovering clips preserves newer teacher work and never submits the old answer draft',()=>{const s=session();s.review.notes='Newer teacher note';s.review.placement='Spanish 3';const copy=withRecordingMetadata(s,summary(s),{finishRecovered:true,checkpoint:{draft:'Unsubmitted draft',elapsedMs:13000}});assert.equal(s.complete,false);assert.equal(copy.complete,true);assert.equal(copy.review.notes,'Newer teacher note');assert.equal(copy.review.placement,'Spanish 3');assert.equal(copy.turns.length,0);assert.equal(copy.recordingRecovery.unsubmittedDraft,'Unsubmitted draft');assert.equal(copy.recordingAttemptId,'attempt-one');assert.equal(copy.recordingRecovery.partial,true);});
test('another attempt cannot replace existing published clips or a legacy video',()=>{const s=session();s.recordingAttemptId='other';s.hasRecording=true;assert.throws(()=>withRecordingMetadata(s,summary(s)),/another/i);delete s.recordingAttemptId;assert.throws(()=>withRecordingMetadata(s,summary(s)),/existing/);});
test('question timestamps select independent clips and expose recording gaps',()=>{const clips=[{id:'a',startOffsetMs:0,endOffsetMs:10000,chunkCount:2},{id:'b',startOffsetMs:15000,endOffsetMs:22000,chunkCount:2}];assert.equal(locateRecordingSegment(clips,17000).segment.id,'b');assert.equal(locateRecordingSegment(clips,17000).localMs,2000);assert.equal(locateRecordingSegment(clips,12000).inGap,true);assert.equal(locateRecordingSegment([],0),null);});

test('same-revision finish preserves journaled submitted answers and conditions before clearing recovery',()=>{
 const current=session(),local=respond(current,{kind:'typed',text:'La respuesta guardada en el diario.',atMs:12000});
 local.conditions.localAudioPlayed=true;local.turns[0].conditions={questionTextVisible:false,localAudioPlayed:true};
 const checkpoint={session:local,baseRevision:2,elapsedMs:13000,draft:'A separate unsubmitted draft'};
 assert.equal(typeof recordingState.finishRecoveredSession,'function');
 const before=JSON.stringify({current,checkpoint});
 const result=recordingState.finishRecoveredSession(current,summary(current),checkpoint);
 assert.deepEqual(result.turns,local.turns);assert.deepEqual(result.conditions,local.conditions);
 assert.equal(result.revision,2);assert.equal(result.complete,true);assert.equal(result.currentPrompt,null);
 assert.equal(result.recordingRecovery.unsubmittedDraft,'A separate unsubmitted draft');
 assert.equal(result.turns.some(t=>t.answer===checkpoint.draft),false);
 assert.equal(JSON.stringify({current,checkpoint}),before);
});

test('newer server work wins while missing or conflicting checkpoint turns remain separately reviewable',()=>{
 const base=session(),local=respond(base,{kind:'typed',text:'Checkpoint answer before a failed metadata save.',atMs:12000});
 const current=structuredClone(local);current.revision=3;current.turns[0].answer='Newer server answer';current.review.notes='Newer teacher notes';current.review.placement='Spanish 3';
 const another={...structuredClone(local.turns[0]),id:`${base.id}-t2`,answer:'A second checkpoint-only answer'};
 local.turns.push(another);
 const checkpoint={session:local,baseRevision:2,elapsedMs:13000,draft:'Not submitted: separate draft'};
 assert.equal(typeof recordingState.finishRecoveredSession,'function');
 const result=recordingState.finishRecoveredSession(current,summary(current),checkpoint);
 assert.deepEqual(result.turns,current.turns);assert.deepEqual(result.review,current.review);assert.equal(result.revision,3);
 assert.deepEqual(result.recordingRecovery.unmergedTurns,local.turns);
 assert.match(result.recordingRecovery.conflictNotice,/newer|conflict/i);
 const again=recordingState.finishRecoveredSession(result,summary(current),checkpoint);
 assert.equal(again.recordingRecovery.unmergedTurns.length,2);
 const report=exportReport(result);
 for(const text of ['Newer server answer','Checkpoint answer before a failed metadata save.','A second checkpoint-only answer','Not submitted: separate draft'])assert.ok(report.includes(text),text);
 assert.match(report,/unmerged checkpoint|checkpoint answers retained/i);
 assert.match(report,/unsubmitted draft/i);
 assert.equal(result.turns.some(t=>t.answer===checkpoint.draft),false);
});

test('recovery cannot finish against a different identity or an older server revision',()=>{
 const current=session(),checkpoint={session:structuredClone(current),baseRevision:2,elapsedMs:1000,draft:''};
 assert.equal(typeof recordingState.finishRecoveredSession,'function');
 assert.throws(()=>recordingState.finishRecoveredSession({...current,createdAt:'2026-10-29T00:00:00.000Z'},summary(current),checkpoint),/identity|match/i);
 assert.throws(()=>recordingState.finishRecoveredSession({...current,revision:1},summary(current),checkpoint),/revision|older/i);
 assert.throws(()=>recordingState.finishRecoveredSession(current,{...summary(current),id:'different'},checkpoint),/identif|match/i);
});

test('resume blocks a completed or promptless checkpoint even when the server copy is unfinished',()=>{
 const current=session(),draft={id:current.id,sessionCreatedAt:current.createdAt,checkpoint:{session:structuredClone(current),baseRevision:2,elapsedMs:1000}};
 draft.checkpoint.session.complete=true;
 assert.match(recoveryResumeIssue(draft,current),/checkpoint|finished|complete/i);
 draft.checkpoint.session.complete=false;draft.checkpoint.session.currentPrompt=null;
 assert.match(recoveryResumeIssue(draft,current),/question|prompt|checkpoint/i);
});
