import {exportReport} from './domain.js';
import {recordingExtension,validRecordingMime} from './recording-format.js';

const crcTable=Array.from({length:256},(_,n)=>{
  let v=n;for(let bit=0;bit<8;bit++)v=(v>>>1)^((v&1)?0xedb88320:0);return v>>>0;
});
async function crc32(blob){
  let crc=0xffffffff;
  for(let i=0;i<blob.size;i+=65536){
    const bytes=new Uint8Array(await blob.slice(i,i+65536).arrayBuffer());
    for(const b of bytes)crc=(crc>>>8)^crcTable[(crc^b)&255];
  }
  return (crc^0xffffffff)>>>0;
}
// Media is already compressed. ZIP's stored method also preserves each original clip byte-for-byte.
async function zip(files){
  const contents=[],directory=[],enc=new TextEncoder();let offset=0,dirSize=0;
  for(const {name,blob} of files){
    const filename=enc.encode(name),sum=await crc32(blob);
    const local=new Uint8Array(30+filename.length),l=new DataView(local.buffer);
    l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x0800,true);l.setUint16(12,33,true);
    l.setUint32(14,sum,true);l.setUint32(18,blob.size,true);l.setUint32(22,blob.size,true);l.setUint16(26,filename.length,true);local.set(filename,30);
    const entry=new Uint8Array(46+filename.length),c=new DataView(entry.buffer);
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);entry.set(local.subarray(4,28),6);
    c.setUint32(42,offset,true);entry.set(filename,46);
    contents.push(local,blob);directory.push(entry);offset+=local.length+blob.size;dirSize+=entry.length;
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,dirSize,true);e.setUint32(16,offset,true);
  return new Blob([...contents,...directory,end],{type:'application/zip'});
}
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const seconds=ms=>(ms/1000).toFixed(1)+' s';
export function canExportInterview(session){
  return !!session && session.mode==='practice' && session.conditions?.responseMode==='recording' &&
    session.complete && session.hasRecording && session.recordingPersistent!==false;
}
export async function buildInterviewArchive(session,{getSegment,getWhole,getCurrent}){
  if(!canExportInterview(session))throw Error('Choose a completed adult practice session with a saved recording.');
  const files=[],players=[];
  const progressive=Boolean(session.recordingAttemptId);
  const clips=progressive?(session.recordingSegments||[]).filter(c=>c.chunkCount>0):[null];
  if(!clips.length)throw Error('No saved recording clips are available.');
  for(const [i,clip] of clips.entries()){
    const blob=clip?await getSegment(session.id,session.recordingAttemptId,clip.id):await getWhole(session.id);
    if(!validRecordingMime(blob?.type)||!blob.size)throw Error('A recording clip is missing. A complete download could not be prepared.');
    const name='clip-'+String(i+1).padStart(2,'0')+'.'+recordingExtension(blob.type);
    const tag=blob.type.toLowerCase().startsWith('audio/')?'audio':'video';
    files.push({name,blob});
    const times=clip&&Number.isFinite(clip.startOffsetMs)&&Number.isFinite(clip.endOffsetMs)?' · '+seconds(clip.startOffsetMs)+' to '+seconds(clip.endOffsetMs):'';
    const format=tag==='audio'?'Audio only':'Video with audio';
    players.push(`<h2>Clip ${i+1} · ${format}${times}${clip?.partial?' · partial capture':''}</h2><${tag} aria-label="Clip ${i+1}, ${format}" controls preload="none" src="${name}"></${tag}><p><a href="${name}">Open original clip ${i+1}</a></p>`);
  }
  const current=await getCurrent(session.id);
  if(!current||current.createdAt!==session.createdAt||current.revision!==session.revision||current.recordingAttemptId!==session.recordingAttemptId)throw Error('The saved interview changed. Refresh faculty review and export it again.');
  const cw=session.learner.coursework||{};
  const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; media-src 'self' file:; base-uri 'none'; form-action 'none'">
    <title>Adult practice interview</title><style>body{max-width:52rem;margin:2rem auto;padding:0 1rem;font:1rem/1.6 system-ui;color:#20392c}video,audio{width:100%;max-height:28rem}h1,h2{font-family:Georgia,serif}a{color:#245c42}</style>
    <h1>${escape(session.learner.name)} · Practice interview</h1><p>Review each original clip and the learner’s prior coursework. Record your decision in <a href="faculty-response.txt">faculty-response.txt</a>. The <a href="review.txt">review report</a> contains the provisional comparison, available transcripts and any earlier faculty observations.</p>
    <h2>Previous coursework</h2><p>${escape([cw.priorCourses,cw.transcriptSummary].filter(Boolean).join(' · ')||'No prior coursework was supplied.')}</p>${players.join('')}
    <h2>Interview questions</h2><ol>${session.turns.map(t=>`<li lang="es">${escape(t.question)}</li>`).join('')}</ol></html>`;
  files.push({name:'index.html',blob:new Blob([html])},{name:'review.txt',blob:new Blob([exportReport(session)])},
    {name:'faculty-response.txt',blob:new Blob([`Adult practice interview: ${session.learner.name}\nSession: ${session.id}\n\nCourse or further evidence needed:\n\nWords or moments that informed your decision:\n\nEffect of prior coursework:\n\nQuestions or evidence still needed:\n`])});
  return zip(files);
}
