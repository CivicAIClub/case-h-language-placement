import test from 'node:test';
import assert from 'node:assert/strict';
import {activeRecordingMs, clockSnapshot, recordingLimitMs, validCheckpointTime} from '../src/recording-time.js';
import {reviewSessionWrite} from '../src/session-write.js';
import {newSession} from '../src/domain.js';
import {recoveryView, resumeView} from '../src/recovery-view.js';
import {finishRecoveredSession} from '../src/recording-state.js';

const guided = {conditions:{interviewFlow:'guided-v1',maxDurationMs:240000}};
const legacy = {conditions:{maxDurationMs:240000}};

test('actual prompt playback and transcription consume separate allowances on one media timeline', () => {
  const snapshot = clockSnapshot(guided, 303696, 20000, 83696);
  assert.deepEqual(snapshot, {elapsedMs:303696, playbackMs:83696, speechWaitMs:20000, activeMs:200000, remainingMs:40000});
  assert.equal(activeRecordingMs({session:guided,...snapshot}, 305000), 201304);
  assert.equal(activeRecordingMs({session:guided,...snapshot}, 300000), 200000);
  assert.equal(recordingLimitMs(guided), 450000);
  assert.deepEqual(clockSnapshot(guided, 455000, 61000, 162000), {
    elapsedMs:450000, speechWaitMs:60000, playbackMs:150000, activeMs:240000, remainingMs:0
  });
  // Additional replays beyond the allowance consume the response budget.
  assert.equal(clockSnapshot(guided, 160000, 0, 160000).remainingMs, 230000);
  assert.equal(clockSnapshot({...guided,conditions:{...guided.conditions,maxDurationMs:120000}}, 50000, 0, 10000).remainingMs, 80000);
});

test('rounding at the clock boundary never invents time or a negative countdown', () => {
  const sample = clockSnapshot(guided, 1.4, 0.6, 0.8);
  assert.equal(sample.activeMs, 0);
  assert.ok(validCheckpointTime({session:guided, ...sample}));
  assert.equal(clockSnapshot(guided,-30,-100,-10).remainingMs, 240000);
  assert.equal(clockSnapshot(guided,301000,0,0).remainingMs, 0);
  assert.equal(clockSnapshot(guided,50000,5000,4000).activeMs, 41000);
});

test('old drafts cannot claim a playback credit or extend the previous wall clock', () => {
  assert.equal(recordingLimitMs(legacy), 300000);
  assert.equal(activeRecordingMs({elapsedMs:1234}), 1234);
  assert.equal(clockSnapshot(legacy,300001,80000,100000).activeMs, 240000);
  assert.equal(validCheckpointTime({session:legacy,elapsedMs:299999,playbackMs:1}), false);
  assert.equal(activeRecordingMs({session:legacy,elapsedMs:300000},300001), Infinity);
  assert.equal(activeRecordingMs({session:guided,elapsedMs:450001}), Infinity);
  assert.equal(activeRecordingMs({session:guided,elapsedMs:100,playbackMs:20,speechWaitMs:81}), Infinity);
  for (const playbackMs of ['100', null, -1, 4.5, NaN, Infinity, 150001]) {
    assert.equal(validCheckpointTime({session:guided, elapsedMs:200000, playbackMs}), false);
  }
});

test('recovery displays the media position separately from response time and credited playback', () => {
  const session = {...guided,learner:{name:'Fictional'},turns:[]};
  const draft = {id:'example', lastDurableMs:330000, segments:[],
    checkpoint:{session, elapsedMs:327000, playbackMs:100000, speechWaitMs:10000}};
  const view = {drafts:[draft], draft, icon:()=>'', esc:String, minsec:String};
  assert.match(resumeView(view),/0:20 left to think and respond/);
  const page = recoveryView(view);
  assert.match(page,/Response time used<\/dt><dd>220000/);
  assert.match(page,/Sol playback excluded<\/dt><dd>100000/);
  assert.match(page,/Recording saved through<\/dt><dd>330000/);
});

test('finishing with saved clips retains the last known credits, including a later durable chunk', () => {
  const session={...newSession({mode:'practice',conditions:{...guided.conditions,responseMode:'recording'}}),revision:1};
  const checkpoint={session,baseRevision:1,elapsedMs:320000,playbackMs:100000,speechWaitMs:25000};
  const summary={id:session.id,attemptId:'example',persistent:true,lastDurableMs:321500,
    segments:[{id:'clip',mimeType:'audio/webm',chunkCount:1,startOffsetMs:0,endOffsetMs:321500}]};
  const saved=finishRecoveredSession(session,summary,checkpoint);
  assert.equal(saved.durationMs,321500);
  assert.deepEqual(saved.conditions.timing,{responseMs:196500,playbackMs:100000,speechWaitMs:25000});
  assert.equal(session.conditions.timing,undefined);
  const malformed=finishRecoveredSession(session,summary,{...checkpoint,playbackMs:190000});
  assert.equal(malformed.conditions.timing,undefined);
  assert.equal(malformed.hasRecording,true);
});

test('only an unused invitation may switch to guided timing when its student starts', async () => {
  const invited = {...newSession({mode:'practice', conditions:{entry:'student-placement',responseMode:'recording',invited:true}}), revision:1};
  const start = {...invited,conditions:{...invited.conditions,interviewFlow:'guided-v1',studentStarted:true}};
  const options = {student:true, getManifest:async()=>null};
  const timingConflict = error => error.status===409 && error.code==='SESSION_FORMAT_CHANGED';
  const saved = await reviewSessionWrite(structuredClone(start), invited, options);
  assert.equal(saved.conditions.interviewFlow, 'guided-v1');
  assert.equal(saved.revision, 2);
  await assert.rejects(reviewSessionWrite(start,invited,{...options,getManifest:async()=>({segments:[]})}),timingConflict);
  const legacyStarted = {...invited,conditions:{...invited.conditions,studentStarted:true}};
  await assert.rejects(reviewSessionWrite(start,legacyStarted,options),timingConflict);
  for (const student of [true,false]) {
    await assert.rejects(reviewSessionWrite({...legacyStarted,revision:saved.revision},saved,{...options,student}),timingConflict);
    const next = await reviewSessionWrite(structuredClone(saved),saved,{...options,student});
    assert.equal(next.conditions.interviewFlow,'guided-v1');
  }
});
