import test from 'node:test';
import assert from 'node:assert/strict';
import {recoveryView, resumeView} from '../src/recovery-view.js';

const draft = {
  id:'practice', lastDurableMs:245000,
  checkpoint:{elapsedMs:245000, speechWaitMs:10000, session:{learner:{name:'Invented learner'}, conditions:{maxDurationMs:240000}, turns:[]}},
  segments:[{id:'clip', mimeType:'audio/webm', startOffsetMs:0, endOffsetMs:245000, state:'sealed', chunkCount:1}]
};
const props = {draft, icon:()=>'', esc:value=>value};

test('studio resume offers separate recording choices and requires fresh consent for each preview', () => {
  const initial = resumeView({...props, ready:false});
  assert.match(initial,/data-action="enable-audio"/);
  assert.match(initial,/data-action="enable-media"/);
  assert.match(initial,/id="record-consent" disabled/);
  const audio = resumeView({...props, ready:true, audioOnly:true});
  assert.doesNotMatch(audio,/<video|checked/);
  assert.match(audio,/my voice only/);
  assert.match(audio,/0:05 left/);
  const video = resumeView({...props, ready:true, audioOnly:false});
  assert.match(video,/id="camera-preview" muted/);
  assert.match(video,/my voice and video/);
  for (const page of [initial,audio,video]) assert.match(page,/data-action="begin-resume" disabled/);
});

test('studio recovery distinguishes recording offsets from active conversation time', () => {
  const page = recoveryView({...props,drafts:[draft],minsec:String});
  assert.match(page,/Recording saved through<\/dt><dd>245000/);
  assert.match(page,/Conversation time used<\/dt><dd>235000/);
  assert.match(page,/Clip 1 · Audio only/);
});
