import http from 'node:http';
import {constants} from 'node:fs';
import {lstat, open, readFile, realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createLocalStore, validSessionId, validRecordingMime, MAX_RECORDING_BYTES} from './local-store.mjs';
import {GARDEN_COMPARISON_AUDIO,LISTENING_ACTIVITIES,listeningAudioUrl} from './src/listening.js';
import {MAX_CHUNK_BYTES} from './recording-store.mjs';
import {createOfflineSpeech,MAX_SPEECH_BYTES} from './offline-speech.mjs';
import {FACULTY_CASES,facultyAudioPath} from './src/faculty-cases.js';
import {STUDENT_PROMPTS,solAudioUrl} from './src/student-audio.js';
import {isStudentId} from './src/student-attempt.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const voiceEdition = 'elevenlabs-v1';
const defaultVoicePack = path.join(root,'local-data','voices',voiceEdition);
const localVoices = new Map([
  ...['greeting',...STUDENT_PROMPTS.keys()].map(id => ['sol',id]),
  ...LISTENING_ACTIVITIES.map(({id}) => ['listening',id])
].map(([kind,id]) => {
  const filename = `${kind}-${id}.mp3`;
  return ['/assets/local-voice/'+filename, {id,filename}];
}));
const listeningPaths=new Set([...LISTENING_ACTIVITIES.map(activity=>listeningAudioUrl(activity.id)),GARDEN_COMPARISON_AUDIO,...FACULTY_CASES.map(c=>facultyAudioPath(c.id)),...['greeting',...STUDENT_PROMPTS.keys()].map(solAudioUrl)]);
const facultyFiles=new Set(['/practice.html','/practice.css','/faculty-review.html','/faculty-review.css','/exports/pablo-placement-review.html']);
const JSON_LIMIT = 1024 * 1024;
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2'};

// Keep private clips outside the static tree. The request never supplies a filename.
async function voiceDirectory(pack) {
  try {
    if (!(await lstat(pack)).isDirectory()) return null;
    const directory = await realpath(pack);
    // A symlink in local-data or voices must not move the default pack outside this app.
    if (pack === defaultVoicePack && directory !== defaultVoicePack) return null;
    return directory;
  } catch { return null; }
}

async function voiceFile(directory, clip, readBytes = false) {
  if (!directory) return null;
  let file;
  try {
    file = await open(path.join(directory,clip.filename), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await file.stat();
    if (!info.isFile() || !info.size) return null;
    return readBytes ? await file.readFile() : clip.id;
  } catch { return null; }
  finally { await file?.close(); }
}

async function withLocalVoices(html, pack) {
  const directory = await voiceDirectory(pack);
  if (!directory) return html;
  const ids = (await Promise.all([...localVoices.values()].map(clip => voiceFile(directory,clip)))).filter(Boolean);
  if (!ids.length) return html;
  const tags = `<meta name="habla-voice" content="${voiceEdition}"><meta name="habla-voice-clips" content="${ids.join(',')}">`;
  return html.toString('utf8').replace('</head>', '  '+tags+'\n</head>');
}

function sendListeningAudio(req,res,content){
  const size=content.length;
  const headers={'Content-Type':'audio/mpeg','Accept-Ranges':'bytes'};
  const range=req.headers.range;
  if(range===undefined){res.writeHead(200,{...headers,'Content-Length':size});res.end(req.method==='HEAD'?undefined:content);return;}
  const match=/^bytes=(\d*)-(\d*)$/.exec(range);
  if(match && (match[1]||match[2])){
    const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
    const end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
    if(Number.isSafeInteger(start)&&start>=0&&start<=end&&end<size){
      res.writeHead(206,{...headers,'Content-Length':end-start+1,'Content-Range':`bytes ${start}-${end}/${size}`});
      res.end(req.method==='HEAD'?undefined:content.subarray(start,end+1));return;
    }
  }
  res.writeHead(416,{...headers,'Content-Range':`bytes */${size}`});res.end();
}

function problem(status, message) { return Object.assign(new Error(message), {status}); }
function json(res, status, value) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}
function allowedMethod(req, res, methods) {
  if (methods.includes(req.method)) return true;
  res.setHeader('Allow', methods.join(', '));
  json(res, 405, {error:'Method not allowed.'});
  return false;
}

// Browser pages on another origin cannot use this unauthenticated local demo.
// Local command-line callers can use it without an Origin header.
function sameComputer(req, server) {
  const address = req.socket.remoteAddress;
  if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address)) return false;
  const port = server.address()?.port;
  const hosts = ['127.0.0.1','localhost','[::1]'].flatMap(host => port === 80 ? [host, `${host}:80`] : [`${host}:${port}`]);
  const host = req.headers.host?.toLowerCase();
  if (!hosts.includes(host)) return false;
  if (req.headers.origin !== undefined && req.headers.origin !== `http://${host}`) return false;
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  return true;
}

function readBody(req, limit) {
  if (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity') {
    req.resume();
    return Promise.reject(problem(415, 'Compressed request bodies are not supported.'));
  }
  const declared = req.headers['content-length'];
  if (declared !== undefined && (!/^\d+$/.test(declared) || Number(declared) > limit)) {
    req.resume();
    return Promise.reject(problem(413, 'The request exceeds the local saving limit.'));
  }
  return new Promise((resolve,reject) => {
    let bytes = 0;
    let settled = false;
    const chunks = [];
    const fail = error => {
      if (settled) return;
      settled = true;
      chunks.length = 0;
      reject(error);
    };
    req.on('data', chunk => {
      if (settled) return;
      bytes += chunk.length;
      if (bytes > limit) { fail(problem(413,'The request exceeds the local saving limit.')); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('aborted', () => fail(problem(400,'The upload was interrupted.')));
    req.on('error', () => fail(problem(400,'The upload could not be read.')));
  });
}

async function readRecoveryJSON(req) {
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))throw problem(415,'Recovery changes require application/json.');
  const body=await readBody(req,8192);
  try {
    const value=JSON.parse(body.toString('utf8'));
    if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Not an object');
    return value;
  }catch{throw problem(400,'The recovery request is not valid JSON.');}
}

export function createAppServer({dataDir = path.join(root,'local-data'),voicePackDir = defaultVoicePack,speech=createOfflineSpeech({model:process.env.HABLA_WHISPER_MODEL||path.join(dataDir,'models/ggml-base.bin')})} = {}) {
  const voicePack = path.resolve(voicePackDir);
  const store = createLocalStore({dataDir});
  const server = http.createServer(async (req,res) => {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    try {
      if (!sameComputer(req,server)) throw problem(403,'This demo accepts requests only from its own local address.');
      let name, url;
      try {
        url = new URL(req.url, `http://${req.headers.host}`);
        name = decodeURIComponent(req.url.split('?')[0]);
      } catch { throw problem(400,'Invalid path.'); }
      if (!name.startsWith('/') || name.includes('\\')) throw problem(400,'Invalid path.');
      if (name === '/api/status') {
        if (!allowedMethod(req,res,['GET','HEAD'])) return;
        res.setHeader('Content-Type','application/json; charset=utf-8');
        res.end(req.method === 'HEAD' ? '' : JSON.stringify({mode:'local',liveAI:false,storage:'local-server'}));
        return;
      }
      if (name === '/api/speech/status') {
        if (!allowedMethod(req,res,['GET'])) return;
        json(res,200,await speech.status());return;
      }
      if (name === '/api/speech/answer') {
        if (!allowedMethod(req,res,['POST'])) return;
        if(req.headers['content-type']!=='audio/wav')throw problem(415,'Send a local PCM answer.');
        json(res,200,await speech.transcribe(await readBody(req,MAX_SPEECH_BYTES)));return;
      }
      if (name === '/api/sessions') {
        if (!allowedMethod(req,res,['GET'])) return;
        if (url.search) throw problem(400,'Unexpected query parameters.');
        json(res,200,{sessions:await store.list()});
        return;
      }
      if (name.startsWith('/api/student-attempts/')) {
        const id = name.slice('/api/student-attempts/'.length);
        if (!isStudentId(id) || url.search) throw problem(400,'Invalid placement reference.');
        if (!allowedMethod(req,res,['GET','PUT'])) return;
        if (req.method === 'GET') {
          const session = await store.getStudentAttempt(id);
          if (!session) throw problem(404,'This placement conversation could not be found.');
          json(res,200,{session});
        } else {
          if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) throw problem(415,'Use JSON for a placement conversation.');
          const body = await readBody(req,JSON_LIMIT);
          let session;
          try { session = JSON.parse(body.toString('utf8')); } catch { throw problem(400,'Invalid placement conversation.'); }
          if (session?.id !== id) throw problem(400,'The placement reference does not match.');
          json(res,200,{session:await store.save(session,{student:true})});
        }
        return;
      }
      if(name.startsWith('/api/recovery/')) {
        const parts=name.split('/').slice(1);
        const id=parts[2];
        if(!validSessionId(id))throw problem(400,'Invalid session identifier.');
        if(parts.length===3) {
          if(!allowedMethod(req,res,['GET','POST','DELETE']))return;
          if(req.method==='DELETE') {
            const ids=url.searchParams.getAll('attemptId');
            if(ids.length!==1||!validSessionId(ids[0])||[...url.searchParams.keys()].some(key=>key!=='attemptId'))throw problem(400,'Choose the recording attempt to discard.');
            await store.discardRecovery(id,ids[0]);json(res,200,{discarded:true});return;
          }
          if(url.search)throw problem(400,'Unexpected query parameters.');
          const attempt=req.method==='GET'?await store.getRecovery(id):await store.beginRecovery(id,await readRecoveryJSON(req));
          json(res,200,{attempt});return;
        }
        const attemptId=parts[3],segmentId=parts[5];
        if(parts[4]!=='segments'||!validSessionId(attemptId)||!validSessionId(segmentId))throw problem(400,'Invalid recording attempt or segment identifier.');
        if(url.search)throw problem(400,'Unexpected query parameters.');
        if(parts.length===6) {
          if(!allowedMethod(req,res,['PUT']))return;
          json(res,200,{segment:await store.createSegment(id,attemptId,segmentId,await readRecoveryJSON(req))});return;
        }
        if(parts.length===8&&parts[6]==='chunks') {
          if(!allowedMethod(req,res,['PUT']))return;
          if(!/^(0|[1-9]\d*)$/.test(parts[7])||!Number.isSafeInteger(Number(parts[7])))throw problem(400,'Invalid recording chunk index.');
          const mimeType=req.headers['content-type']||'';
          if(!validRecordingMime(mimeType))throw problem(415,'Choose a supported audio or video recording.');
          const sha256=req.headers['x-chunk-sha256'];
          const end=req.headers['x-chunk-end-ms'];
          if(typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256)||typeof end!=='string'||!/^(0|[1-9]\d*)$/.test(end)||!Number.isSafeInteger(Number(end)))throw problem(400,'Each recording chunk needs a valid SHA-256 digest and end offset.');
          const buffer=await readBody(req,MAX_CHUNK_BYTES);
          json(res,200,await store.appendChunk(id,attemptId,segmentId,Number(parts[7]),{buffer,mimeType,sha256,endOffsetMs:Number(end)}));return;
        }
        if(parts.length===7&&parts[6]==='seal') {
          if(!allowedMethod(req,res,['POST']))return;
          json(res,200,{segment:await store.sealSegment(id,attemptId,segmentId,await readRecoveryJSON(req))});return;
        }
        if(parts.length===7&&parts[6]==='media') {
          if(!allowedMethod(req,res,['GET']))return;
          const media=await store.getSegmentMedia(id,attemptId,segmentId);
          res.writeHead(200,{'Content-Type':media.mimeType,'Content-Length':media.buffer.length,'X-Recording-Partial':String(media.partial)});
          res.end(media.buffer);return;
        }
        throw problem(400,'Invalid recording recovery path.');
      }
      const route = name.match(/^\/api\/(sessions|recordings)\/(.*)$/);
      if (route) {
        const [,resource,id] = route;
        if (!validSessionId(id)) throw problem(400,'Invalid session identifier.');
        if (resource === 'sessions') {
          if (!allowedMethod(req,res,['PUT','DELETE'])) return;
          if (req.method === 'DELETE') {
            const revisions = url.searchParams.getAll('revision');
            if ([...url.searchParams.keys()].some(key => key !== 'revision') || revisions.length > 1 || (revisions.length && !/^\d+$/.test(revisions[0]))) throw problem(400,'Invalid revision.');
            const revision = revisions.length ? Number(revisions[0]) : undefined;
            if (revision !== undefined && !Number.isSafeInteger(revision)) throw problem(400,'Invalid revision.');
            await store.remove(id,revision);
            json(res,200,{deleted:true});
            return;
          }
          if (url.search) throw problem(400,'Unexpected query parameters.');
          if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) throw problem(415,'Session saves require application/json.');
          const body = await readBody(req,JSON_LIMIT);
          let session;
          try { session = JSON.parse(body.toString('utf8')); }
          catch { throw problem(400,'The session is not valid JSON.'); }
          if (!session || session.id !== id) throw problem(400,'The session identifier does not match its path.');
          json(res,200,{session:await store.save(session)});
          return;
        }
        if (!allowedMethod(req,res,['GET','PUT'])) return;
        if (url.search) throw problem(400,'Unexpected query parameters.');
        if (req.method === 'PUT') {
          const type = req.headers['content-type'] || '';
          if (!validRecordingMime(type)) throw problem(415,'Choose a supported audio or video recording.');
          const body = await readBody(req,MAX_RECORDING_BYTES);
          if (!body.length) throw problem(400,'An empty recording cannot be saved.');
          await store.saveRecording(id,body,type);
          json(res,200,{saved:true});
          return;
        }
        const recording = await store.getRecording(id);
        if (!recording) throw problem(404,'No recording was saved for this session.');
        res.writeHead(200,{'Content-Type':recording.mimeType,'Content-Length':recording.buffer.length});
        res.end(recording.buffer);
        return;
      }
      if (!allowedMethod(req,res,['GET','HEAD'])) return;
      if (['/','/studio','/studio/'].includes(name)) name = '/index.html';
      const localClip = localVoices.get(name);
      if (localClip) {
        const content = await voiceFile(await voiceDirectory(voicePack), localClip, true);
        if (!content?.length) throw problem(404,'Not found.');
        sendListeningAudio(req,res,content);
        return;
      }
      if (!facultyFiles.has(name) && !listeningPaths.has(name) && !(/^\/(index\.html|styles\.css|student\.css|src\/[a-z0-9-]+\.js|assets\/[a-z0-9-]+\.(svg|woff2))$/i.test(name))) throw problem(404,'Not found.');
      try {
        const filename = await realpath(path.join(root,name));
        if (!filename.startsWith(root+path.sep)) throw new Error('Outside app');
        let content = await readFile(filename);
        if (name === '/index.html' || name === '/practice.html') content = await withLocalVoices(content,voicePack);
        if(listeningPaths.has(name)){sendListeningAudio(req,res,content);return;}
        if(name==='/exports/pablo-placement-review.html')res.setHeader('Content-Disposition','attachment; filename="Pablo-Spanish-placement-review.html"');
        res.writeHead(200,{'Content-Type':mime[path.extname(filename)] || 'application/octet-stream'});
        res.end(req.method === 'HEAD' ? '' : content);
      } catch { throw problem(404,'Not found.'); }
    } catch (error) {
      if (res.destroyed || res.headersSent) { res.destroy(); return; }
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
      json(res,status,{error:status === 500 ? 'The local service could not complete this request. Your changes were not confirmed saved.' : error.message, ...(error.code ? {code:error.code} : {})});
    }
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 10000;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4371;
  createAppServer().listen(port,'127.0.0.1',() => console.log(`Case H studio: http://127.0.0.1:${port}`));
}
