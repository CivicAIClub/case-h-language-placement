import {activeRecordingMs, conversationLimitMs} from './recording-time.js';

export function recoveryView({drafts,selected,blockReason,busy,esc,icon,minsec}){
 const d=selected||drafts[0],cp=d?.checkpoint,s=cp?.session;
 const active=cp ? activeRecordingMs(cp,d.lastDurableMs) : 0;
 const guided=s?.conditions?.interviewFlow==='guided-v1';
 const playback=guided && Number.isFinite(active) ? `<div><dt>Sol playback excluded</dt><dd>${minsec(cp.playbackMs??0)}</dd></div>` : '';
 return `<div class="page-heading"><div><h1>Recording recovery</h1><p>Recover saved clips and continue an unfinished conversation.</p></div><button class="button secondary" data-action="refresh-recoveries">${icon('repeat')}Check saved recordings</button></div><div class="notice">Recovery uses saved data in this browser and the local service. The last saved point is shown below; an interruption can lose media after that point. Recording never restarts without your device permission.</div>${!d?'<section class="surface"><h2>No recordings need recovery</h2><p>Finished recordings remain in teacher review. New practice recordings save progressively.</p><button class="button primary spaced" data-action="practice-setup">Start local practice</button></section>':`<div class="recovery-layout"><aside class="recovery-list">${drafts.map(item=>`<button class="queue-row ${item.id===d.id?'selected':''}" data-action="open-recovery" data-id="${esc(item.id)}"><span><strong>${esc(item.checkpoint?.session?.learner?.name||'Practice recording')}</strong><small>Saved through ${minsec(item.lastDurableMs)}</small><span class="queue-type">${item.segments?.filter(s=>s.chunkCount>0).length||0} saved ${item.segments?.filter(s=>s.chunkCount>0).length===1?'clip':'clips'}</span></span></button>`).join('')}</aside><article class="recovery-detail"><h2>${esc(s?.learner?.name||'Practice recording')}</h2><dl class="recovery-facts"><div><dt>Recording saved through</dt><dd>${minsec(d.lastDurableMs)}</dd></div><div><dt>${guided?'Response time used':'Conversation time used'}</dt><dd>${Number.isFinite(active)?minsec(active):'Unavailable'}</dd></div>${playback}<div><dt>Submitted answers</dt><dd>${s?.turns?.length||0}</dd></div></dl>${blockReason?`<div class="notice warn">${esc(blockReason)}</div>`:''}<h3>Question at the checkpoint</h3><p lang="es" class="recovered-question">${esc(s?.currentPrompt?.es||'The question path was finished.')}</p>${cp?.draft?`<label class="spaced">Unsubmitted answer draft<textarea rows="3" readonly>${esc(cp.draft)}</textarea></label><p class="field-help">This remains a draft. It is not added to the submitted answers automatically.</p>`:''}<div class="recovery-actions"><button class="button primary" data-action="prepare-resume" data-id="${esc(d.id)}" ${blockReason||busy?'disabled':''}>Resume conversation ${icon('arrow')}</button><button class="button secondary" data-action="retry-recovery" data-id="${esc(d.id)}" ${busy?'disabled':''}>Retry local upload</button><button class="button secondary" data-action="finish-recovery" data-id="${esc(d.id)}" ${busy?'disabled':''}>Finish with saved clips</button></div><p class="fineprint">Finishing preserves submitted checkpoint answers. Newer server work is kept, and conflicting checkpoint answers are retained separately for review. Unsubmitted drafts remain separate.</p><section class="review-section"><h3>Saved clips</h3>${d.segments.filter(seg=>seg.chunkCount>0||seg.bufferedBytes>0).map((seg,i)=>`<div class="recovery-clip"><div><strong>Clip ${i+1}${seg.mimeType?.startsWith('audio/')?' · Audio only':''}</strong><span>${minsec(seg.startOffsetMs)}–${minsec(seg.endOffsetMs)} · ${seg.partial||seg.state!=='sealed'?'partial capture':'closed capture'} · ${seg.uploadedCount||0}/${seg.chunkCount} chunks acknowledged${seg.bufferedBytes?' · includes a temporary unsaved tail; download before closing this tab':''}</span></div><button class="text-button" data-action="download-recovery-clip" data-id="${esc(d.id)}" data-segment="${esc(seg.id)}">${icon('download')}Download clip</button></div>`).join('')||'<p class="muted">No media chunks were committed before the interruption. The checkpoint may still be usable.</p>'}</section><button class="text-button danger spaced" data-action="discard-recovery" data-id="${esc(d.id)}" ${busy?'disabled':''}>Discard this recovery copy</button></article></div>`}`;
}
export function resumeView({draft,esc,icon,ready,error,audioOnly=false}){
 const cp=draft.checkpoint,s=cp.session;
 const remaining=Math.max(0,Math.ceil((conversationLimitMs(s)-activeRecordingMs(cp,draft.lastDurableMs))/1000));
 const clock=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
 return `<div class="page-heading"><div>
   <h1>Resume ${esc(s.learner.name.split(' ')[0])}’s conversation</h1>
   <p>Your saved answers and any unsent draft will be restored.</p>
 </div></div>
 <div class="setup-grid"><section class="surface">
   <h2>Check your devices</h2>
   <p>Choose what to record for the next clip. You can use just your microphone if the camera is unavailable.</p>
   ${ready && !audioOnly ? '<div class="camera-check"><video id="camera-preview" muted playsinline autoplay aria-label="Camera preview"></video></div>' : ''}
   <div class="recovery-actions device-options">
     <button class="button secondary" data-action="enable-media">${icon('camera')}${ready&&!audioOnly?'Reconnect devices':'Use camera and microphone'}</button>
     <button class="text-button" data-action="enable-audio">${icon('mic')}${ready&&audioOnly?'Reconnect microphone':'Use microphone only'}</button>
   </div>
   <p role="status">${!ready?'Devices are off.':audioOnly?'Microphone on. Camera off. Preview only.':'Camera and microphone on. Preview only.'}</p>
   ${error?`<div class="notice warn" role="alert">${esc(error)}</div>`:''}
   <label class="check-label"><input type="checkbox" id="record-consent" ${ready?'':'disabled'} aria-describedby="resume-privacy">
     <span>I agree to record ${audioOnly?'my voice only':'my voice and video'} for this practice interview.</span></label>
   <p class="fineprint" id="resume-privacy">Adults only. Use fictional answers. Anyone with access to this studio can review or delete the recording. Nothing goes to the school.</p>
   <div class="recovery-actions">
     <button class="button primary" data-action="begin-resume" disabled>Resume recording ${icon('arrow')}</button>
     <button class="text-button" data-action="open-recovery" data-id="${esc(draft.id)}">Back to recovery</button>
   </div>
 </section><aside class="setup-guide">
   <h2>${clock} left${s.conditions?.interviewFlow==='guided-v1'?' to think and respond':''}</h2>
   <p>Time away from the interview doesn’t count. Your next answer starts a new clip and your earlier clips stay saved.</p>
   <p class="spaced">If a teacher changed the session since your last save, return to recovery to keep the newer work.</p>
 </aside></div>`;
}
