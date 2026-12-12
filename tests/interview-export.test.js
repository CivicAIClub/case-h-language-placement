import test from 'node:test';
import assert from 'node:assert/strict';
import {newSession,respond,finishSession} from '../src/domain.js';
import {canExportInterview,buildInterviewArchive} from '../src/interview-export.js';

function example(){
  const start=newSession({mode:'practice',name:'Invented <review>',conditions:{responseMode:'recording'}});
  const s=finishSession(respond(start,{kind:'recorded'}),'finished');
  return {...s,revision:3,hasRecording:true,recordingPersistent:true,recordingAttemptId:'attempt',
    recordingSegments:[{id:'one',chunkCount:2,startOffsetMs:0,endOffsetMs:1000,partial:true},{id:'two',chunkCount:1,startOffsetMs:1050,endOffsetMs:3100,partial:false}]};
}
function unzipStored(bytes){
  const entries=new Map();let offset=0;
  while(bytes.readUInt32LE(offset)===0x04034b50){
    assert.equal(bytes.readUInt16LE(offset+8),0);
    const size=bytes.readUInt32LE(offset+18),nameLen=bytes.readUInt16LE(offset+26),start=offset+30+nameLen;
    entries.set(bytes.toString('utf8',offset+30,start),bytes.subarray(start,start+size));offset=start+size;
  }
  assert.equal(bytes.readUInt32LE(offset),0x02014b50);
  assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
  assert.equal(bytes.readUInt16LE(bytes.length-12),entries.size);
  return entries;
}
test('offline interview ZIP preserves both recovered clips, plain report and an unfilled faculty response',async()=>{
  const s=example(),seen=[];
  const archive=await buildInterviewArchive(s,{getCurrent:async()=>s,getSegment:async(id,attempt,seg)=>{
    assert.equal(id,s.id);assert.equal(attempt,'attempt');seen.push(seg);return new Blob([seg],{type:'video/webm'});
  }});
  const out=unzipStored(Buffer.from(await archive.arrayBuffer()));assert.deepEqual(seen,['one','two']);
  assert.equal(out.get('clip-01.webm').toString(),'one');assert.equal(out.get('clip-02.webm').toString(),'two');
  assert.match(out.get('index.html').toString(),/Invented &lt;review&gt;/);assert.doesNotMatch(out.get('index.html').toString(),/autoplay|<script/);
  assert.match(out.get('index.html').toString(),/partial capture/);assert.match(out.get('review.txt').toString(),/Final teacher decision: Not recorded/);
  assert.match(out.get('faculty-response.txt').toString(),/Course or further evidence needed:\n\n/);
});
test('a resumed interview exports its original video and microphone-only clip with separate offline controls',async()=>{
  const s=example();
  const archive=await buildInterviewArchive(s,{getCurrent:async()=>s,getSegment:async(id,attempt,clip)=>
    new Blob([clip],{type:clip==='one'?'video/mp4':'audio/mp4; codecs=mp4a.40.2'})});
  const out=unzipStored(Buffer.from(await archive.arrayBuffer()));
  assert.equal(out.get('clip-01.mp4').toString(),'one');
  assert.equal(out.get('clip-02.m4a').toString(),'two');
  const page=out.get('index.html').toString();
  assert.match(page,/<video [^>]*src="clip-01.mp4"/);
  assert.match(page,/<audio [^>]*src="clip-02.m4a"/);
  assert.match(page,/Audio only/);
  assert.doesNotMatch(page,/autoplay/);
});

test('offline export holds an incomplete recording, a missing clip or a changed revision',async()=>{
  const s=example(),blob=new Blob(['recorded'],{type:'video/mp4'});
  for(const patch of [{hasRecording:false},{complete:false},{mode:'demo'},{recordingPersistent:false}])assert.equal(canExportInterview({...s,...patch}),false);
  await assert.rejects(buildInterviewArchive(s,{getCurrent:async()=>s,getSegment:async()=>null}),/missing/);
  await assert.rejects(buildInterviewArchive(s,{getCurrent:async()=>({...s,revision:4}),getSegment:async()=>blob}),/changed/);
  delete s.recordingAttemptId;s.recordingSegments=[];
  const old=await buildInterviewArchive(s,{getCurrent:async()=>s,getWhole:async()=>blob});
  assert.equal(unzipStored(Buffer.from(await old.arrayBuffer())).get('clip-01.mp4').toString(),'recorded');
  const wav=await buildInterviewArchive(s,{getCurrent:async()=>s,getWhole:async()=>new Blob(['pcm'],{type:'audio/x-wav'})});
  assert.equal(unzipStored(Buffer.from(await wav.arrayBuffer())).get('clip-01.wav').toString(),'pcm');
  const mp3=await buildInterviewArchive(s,{getCurrent:async()=>s,getWhole:async()=>new Blob(['mp3'],{type:'audio/mpeg'})});
  assert.equal(unzipStored(Buffer.from(await mp3.arrayBuffer())).get('clip-01.mp3').toString(),'mp3');
});
