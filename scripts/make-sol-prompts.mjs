// Render to files only. No command here plays audio through the host speakers.
import {execFileSync} from 'node:child_process';
import {mkdtemp, rm, rename, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {SOL_GREETING, STUDENT_PROMPTS, solAudioUrl} from '../src/student-audio.js';

const temp = await mkdtemp(join(tmpdir(), 'sol-prompts-'));
try {
  for (const [id, text] of [['greeting', SOL_GREETING], ...STUDENT_PROMPTS]) {
    const source = join(temp, id + '.aiff');
    const output = fileURLToPath(new URL('..' + solAudioUrl(id), import.meta.url));
    execFileSync('say', ['-v','Mónica','-r','165','-o',source,text]);
    if ((await stat(source)).size < 8192) throw Error('The local Spanish voice did not produce speech for ' + id);
    execFileSync('ffmpeg', ['-nostdin','-loglevel','error','-y','-i',source,'-af','loudnorm=I=-17:TP=-2:LRA=7','-ar','24000','-ac','1','-b:a','64k','-f','mp3',output+'.tmp']);
    execFileSync('ffmpeg', ['-nostdin','-loglevel','error','-i',output+'.tmp','-f','null','-']);
    await rename(output+'.tmp',output);
  }
} finally { await rm(temp, {recursive:true,force:true}); }
