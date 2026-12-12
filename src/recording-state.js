import {retainUnansweredListening} from './listening.js';
import {activeRecordingMs, conversationLimitMs, recordingLimitMs} from './recording-time.js';

/** Pure recovery decisions: old drafts never replace newer server work. */
export function recoveryResumeIssue(draft,current){
 if(!draft?.checkpoint?.session)return 'This recovery checkpoint is unavailable.';
 if(!current||current.id!==draft.id)return 'The original session is not available in the local queue. Saved clips can still be downloaded.';
 if(current.createdAt!==draft.sessionCreatedAt)return 'The original session identity changed. The old checkpoint will not replace it.';
 if(draft.checkpoint.session.id!==current.id||draft.checkpoint.session.createdAt!==current.createdAt)return 'This checkpoint belongs to a different session identity.';
 if(draft.checkpoint.session.complete)return 'This recovery checkpoint is already complete. Finish with the saved clips instead of resuming.';
 if(!draft.checkpoint.session.currentPrompt)return 'This recovery checkpoint has no current question. Finish with the saved clips instead of resuming.';
 if(current.complete)return 'This conversation is already finished. Recover its clips without restoring the old answer draft.';
 if(current.revision!==draft.checkpoint.baseRevision)return 'This session changed after the checkpoint. Saved clips can be recovered without overwriting newer work.';
 if(recordingLimitMs(current)!==recordingLimitMs(draft.checkpoint.session))return 'The saved timing rules differ from this interview. Finish with the saved clips.';
 const elapsed=activeRecordingMs(draft.checkpoint,draft.lastDurableMs),limit=conversationLimitMs(draft.checkpoint.session);
 if(!Number.isFinite(elapsed))return 'The saved recording time is invalid. Finish with the saved clips.';
 if(elapsed>=limit)return 'The conversation time limit has been reached. Finish with the saved clips.';
 return '';
}
export function withRecordingMetadata(session,summary,{finishRecovered=false,checkpoint={}}={}){
 if(summary.id!==session.id)throw new Error('Recording and session identifiers do not match.');
 if(session.recordingAttemptId&&session.recordingAttemptId!==summary.attemptId)throw new Error('Another recording attempt is already attached to this session.');
 if(session.hasRecording&&!session.recordingAttemptId)throw new Error('An existing recording must not be replaced by recovered clips.');
 const next=structuredClone(session),segments=summary.segments.filter(s=>s.chunkCount>0).map(s=>({...s}));
 next.recordingAttemptId=summary.attemptId;next.recordingSegments=segments;next.hasRecording=segments.length>0;next.recordingPersistent=summary.persistent===true;
 if(segments.length)next.recordingType=segments[0].mimeType;
 next.recordingRecovery={...(next.recordingRecovery||{}),partial:segments.some(s=>s.partial)||finishRecovered,lastDurableMs:summary.lastDurableMs||0};
 if(finishRecovered){
  if(!next.complete){retainUnansweredListening(next);next.complete=true;next.currentPrompt=null;next.reason='recovered-partial';}
  next.durationMs=Math.max(next.durationMs||0,checkpoint.elapsedMs||0,summary.lastDurableMs||0);
  if(checkpoint.draft)next.recordingRecovery.unsubmittedDraft=checkpoint.draft;
  // A chunk can outlast the last UI checkpoint. Keep only the credits that
  // were saved and never replace an already finalized timing summary.
  if(next.conditions?.interviewFlow==='guided-v1' && !next.conditions.timing && checkpoint.session?.conditions?.interviewFlow==='guided-v1'){
   const responseMs=activeRecordingMs(checkpoint,next.durationMs);
   if(Number.isFinite(responseMs)){
    const playbackMs=checkpoint.playbackMs??0;
    const listened=checkpoint.conditions?.listenedMs;
    const listenedMs=Number.isSafeInteger(listened)&&listened>=playbackMs&&listened<=next.durationMs?listened:playbackMs;
    next.conditions.timing={playbackMs,...(listenedMs>playbackMs?{listenedMs}:{}),responseMs,speechWaitMs:checkpoint.speechWaitMs??0};
   }
  }
 }
 return next;
}
const stable=value=>JSON.stringify(sortValue(value));
function sortValue(value){if(Array.isArray(value))return value.map(sortValue);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,sortValue(value[key])]));return value;}
/** Retain journaled submissions before the caller confirms and removes recovery. */
export function finishRecoveredSession(current,summary,checkpoint){
 const saved=checkpoint?.session;
 if(!current||!saved||current.id!==saved.id||summary?.id!==current.id||current.createdAt!==saved.createdAt)throw new Error('Recovered checkpoint and current session identities do not match.');
 if(!Number.isSafeInteger(checkpoint.baseRevision)||checkpoint.baseRevision<1||saved.revision!==checkpoint.baseRevision||!Number.isSafeInteger(current.revision)||current.revision<checkpoint.baseRevision)throw new Error('The checkpoint revision cannot replace an older or incompatible server revision.');
 if(!Array.isArray(saved.turns)||!Array.isArray(current.turns))throw new Error('Recovered conversation answers are unavailable. Keep the browser recovery copy.');
 // Check the current server attachment even when the checkpoint has older media metadata.
 withRecordingMetadata(current,summary);
 const sameRevision=current.revision===checkpoint.baseRevision;
 const base=sameRevision?{...structuredClone(saved),revision:current.revision}:structuredClone(current);
 const next=withRecordingMetadata(base,summary,{finishRecovered:true,checkpoint});
 if(!sameRevision){
  const retained=structuredClone(current.recordingRecovery?.unmergedTurns||[]),seen=new Set(retained.map(stable));
  for(const turn of saved.turns){const serverTurn=current.turns.find(item=>item.id===turn.id);if(!serverTurn||stable(serverTurn)!==stable(turn)){const key=stable(turn);if(!seen.has(key)){retained.push(structuredClone(turn));seen.add(key);}}}
  if(retained.length){next.recordingRecovery.unmergedTurns=retained;next.recordingRecovery.conflictNotice='The server has newer work. Checkpoint answers that were missing or different are retained separately for review and have not replaced the saved conversation.';}
 }
 return next;
}
export function locateRecordingSegment(segments,timeMs){
 const clips=segments.filter(s=>s.chunkCount>0).slice().sort((a,b)=>a.startOffsetMs-b.startOffsetMs);if(!clips.length)return null;
 const time=Math.max(0,Number(timeMs)||0);let segment=clips.find(s=>time>=s.startOffsetMs&&time<s.endOffsetMs),inGap=false;
 if(!segment){inGap=true;segment=clips.find(s=>s.startOffsetMs>=time)||clips.at(-1);}
 const duration=Math.max(0,(segment.endOffsetMs||segment.startOffsetMs)-segment.startOffsetMs);
 return {segment,localMs:Math.min(Math.max(0,time-segment.startOffsetMs),Math.max(0,duration-50)),inGap};
}
