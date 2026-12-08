// Regenerate the six invented excerpts on a Mac with the local Spanish voices.
// All speech commands write files. No command in this script plays audio.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,writeFile,rm,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {FACULTY_CASES,facultyAudioPath} from '../src/faculty-cases.js';
import {createOfflineSpeech} from '../offline-speech.mjs';
import {listeningAudioUrl} from '../src/listening.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const run=promisify(execFile);
const scratch=await mkdtemp(path.join(tmpdir(),'habla-fiction-'));
const engine=createOfflineSpeech({model:process.env.HABLA_WHISPER_MODEL||path.join(root,'local-data/models/ggml-base.bin')});
const recognized={};
const wavArgs=['-ar','16000','-ac','1','-c:a','pcm_s16le','-fflags','+bitexact'];
async function pcm(file){
  const {stdout}=await run('ffmpeg',['-nostdin','-v','error','-i',file,'-ac','1','-ar','44100','-f','s16le','-'],{encoding:'buffer',maxBuffer:12*1024*1024});
  if(stdout.length<44100/2)throw Error('A local voice produced an empty file.');
  return stdout;
}
async function synth(voice,words){
  const file=path.join(scratch,'voice.aiff');
  await run('/usr/bin/say',['-v',voice,'-r','155','-o',file,words]);
  return file;
}
try {
  if(!(await engine.status()).available)throw Error('The local Spanish recognizer must be available to generate the comparison evidence.');
  for(const item of FACULTY_CASES){
    const pieces=[],matches=[];
    const pause=s=>pieces.push(Buffer.alloc(Math.round(44100*s)*2));
    for(const t of item.turns){
      const q=t.activityId?path.join(root,listeningAudioUrl(t.activityId)):await synth('Mónica',t.question);
      pieces.push(await pcm(q));pause(.40);
      if(t.answer){
        const a=await synth('Paulina',t.answer);
        pieces.push(await pcm(a));
        const wav=path.join(scratch,'answer.wav');
        await run('ffmpeg',['-nostdin','-v','error','-y','-i',a,...wavArgs,wav]);
        matches.push(await engine.transcribe(await readFile(wav)));
      } else {pause(1.3);matches.push(null);}
      pause(.65);
    }
    recognized[item.id]=matches;
    const raw=path.join(scratch,'mix.pcm'),mp3=path.join(scratch,'case-'+item.id+'.mp3');
    await writeFile(raw,Buffer.concat(pieces));
    await run('ffmpeg',['-nostdin','-v','error','-y','-f','s16le','-ar','44100','-ac','1','-i',raw,'-af','loudnorm=I=-18:TP=-2:LRA=9','-ar','44100','-c:a','libmp3lame','-b:a','80k',mp3]);
    console.log('Rendered and transcribed fictional case '+item.id);
  }
  const edition=createHash('sha256').update(JSON.stringify(FACULTY_CASES)).update(JSON.stringify(recognized));
  for(const item of FACULTY_CASES){
    const source=path.join(scratch,'case-'+item.id+'.mp3');edition.update(await readFile(source));
    await rename(source,path.join(root,facultyAudioPath(item.id)));
  }
  await writeFile(path.join(root,'src/faculty-recognition.js'),'// Offline recognition of each synthetic reply in the versioned review packet.\nexport const facultyRecognition='+JSON.stringify(recognized,null,2)+';\nexport const facultyEdition='+JSON.stringify(edition.digest('hex'))+';\n');
} finally {await rm(scratch,{recursive:true,force:true});}
