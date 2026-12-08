import {execFile} from 'node:child_process';
import {constants} from 'node:fs';
import {access, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';

const run = promisify(execFile);
export const MAX_SPEECH_BYTES = 44 + 16000 * 2 * 45;
const problem = (status, message) => Object.assign(new Error(message), {status});
const result = (status, text = '') => ({source:'local-whisper', version:1, status, text});

// Accept only the canonical, mono PCM file written by the answer recorder.
export function inspectAnswerWav(wav) {
  if (wav.length < 46 || wav.length > MAX_SPEECH_BYTES || wav.length % 2 ||
      wav.toString('ascii',0,4) !== 'RIFF' || wav.readUInt32LE(4) !== wav.length-8 ||
      wav.toString('ascii',8,16) !== 'WAVEfmt ' || wav.readUInt32LE(16) !== 16 ||
      wav.readUInt16LE(20) !== 1 || wav.readUInt16LE(22) !== 1 || wav.readUInt32LE(24) !== 16000 ||
      wav.readUInt32LE(28) !== 32000 || wav.readUInt16LE(32) !== 2 || wav.readUInt16LE(34) !== 16 ||
      wav.toString('ascii',36,40) !== 'data' || wav.readUInt32LE(40) !== wav.length-44)
    throw problem(400,'Expected a mono, 16 kHz PCM answer of up to 45 seconds.');
  let voicedFrames = 0;
  for (let start = 44; start < wav.length; start += 640) {
    let squares = 0;
    const end = Math.min(wav.length,start+640);
    for (let i = start; i < end; i += 2) squares += wav.readInt16LE(i) ** 2;
    if (Math.sqrt(squares / ((end-start)/2)) >= 130) voicedFrames++;
  }
  return {hasSignal:voicedFrames >= 12};
}

export function readWhisperResult(data) {
  if (!Array.isArray(data?.transcription)) throw Error('Missing transcription.');
  const text = data.transcription.map(s=>String(s.text || '').trim()).join(' ').trim().slice(0,1800);
  const words = data.transcription.flatMap(s=>s.tokens || []).filter(t=>/\p{L}/u.test(t.text) && !/^\s*\[/.test(t.text));
  if (!text || !words.length) return result('uncertain');
  const quality = words.reduce((sum,t)=>sum+(Number.isFinite(t.p)?t.p:0),0)/words.length;
  const uncertain = quality < 0.70 || words.filter(t=>t.p<0.38).length > words.length/4 ||
    /\[|\]|subt[ií]tulos|gracias por ver el v[ií]deo/i.test(text);
  return result(uncertain?'uncertain':'heard',text);
}

export function createOfflineSpeech({model, binary = process.env.HABLA_WHISPER_BIN || 'whisper-cli'}) {
  let executable;
  let working = false;
  async function status() {
    try {
      const file = await stat(model);
      if (!file.isFile() || file.size < 1_000_000) return {available:false};
      const paths = binary.includes('/') ? [binary] : (process.env.PATH||'').split(path.delimiter).filter(Boolean).map(p=>path.join(p,binary));
      if (!executable) for (const candidate of paths) {
        try { await access(candidate,constants.X_OK); executable=candidate; break; } catch { /* Try the next local executable. */ }
      }
      return {available:Boolean(executable)};
    } catch { return {available:false}; }
  }
  async function transcribe(wav) {
    const {hasSignal}=inspectAnswerWav(wav);
    if (!hasSignal) return result('quiet');
    if (!(await status()).available) throw problem(503,'Offline speech recognition is unavailable on this computer.');
    if (working) throw problem(429,'The local recognizer is processing another answer.');
    working=true;
    let directory;
    try {
      directory=await mkdtemp(path.join(tmpdir(),'habla-answer-'));
      const audio=path.join(directory,'answer.wav'), out=path.join(directory,'result');
      await writeFile(audio,wav,{mode:0o600});
      await run(executable,['-ng','-t','4','-l','es','-m',model,'-ojf','-of',out,'-f',audio],{timeout:24000,killSignal:'SIGKILL',maxBuffer:1024*1024});
      return readWhisperResult(JSON.parse(await readFile(out+'.json','utf8')));
    } catch { throw problem(503,'The local recognizer could not finish this answer. The interview recording is still available.'); }
    finally {
      try { if(directory) await rm(directory,{recursive:true,force:true}); } finally { working=false; }
    }
  }
  return {status,transcribe};
}
