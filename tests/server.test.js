import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createAppServer} from '../server.mjs';
import {createServerRepository} from '../src/server-repository.js';

const fixture = id => ({id,createdAt:'2026-10-30T12:00:00.000Z',mode:'practice',learner:{name:'Invented learner',background:''},turns:[],currentPrompt:null,complete:true,review:{marks:{},scores:{},placement:'',notes:''}});
async function running(t) {
  const dataDir = await mkdtemp(path.join(tmpdir(),'case-h-server-'));
  const server = createAppServer({dataDir});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await rm(dataDir,{recursive:true,force:true});});
  return {base:`http://127.0.0.1:${server.address().port}`,server,dataDir};
}
const put = (base,id,session,headers={})=>fetch(`${base}/api/sessions/${id}`,{method:'PUT',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(session)});

test('local server serves the app and never serves private or traversal paths', async (t) => {
    const {base}=await running(t);
    const status=await fetch(base+'/api/status');
    assert.deepEqual(await status.json(),{mode:'local',liveAI:false,storage:'local-server'});
    for(const path of ['/.env','/package.json','/../AGENTS.md','/%2e%2e%2fAGENTS.md','/.git/config','/local-data/sessions.json','/server.mjs','/local-store.mjs']) {
      assert.equal((await fetch(base+path)).status,404,path);
    }
    assert.equal((await fetch(base+'/api/status',{method:'POST'})).status,405);
    assert.equal((await fetch(base+'/bad%ZZ')).status,400);
});

test('session API saves canonical revisions, rejects stale edits and guarded deletes', async t=>{
  const {base}=await running(t);
  const created=await put(base,'learner-one',fixture('learner-one'));
  assert.equal(created.status,200);
  const first=(await created.json()).session;
  assert.equal(first.revision,1);
  const second=await put(base,'learner-one',{...first,review:{...first.review,notes:'Teacher observation'}});
  assert.equal((await second.json()).session.revision,2);
  assert.equal((await put(base,'learner-one',first)).status,409);
  const list=await (await fetch(base+'/api/sessions')).json();
  assert.equal(list.sessions[0].review.notes,'Teacher observation');
  assert.equal((await fetch(base+'/api/sessions/learner-one?revision=1',{method:'DELETE'})).status,409);
  assert.equal((await fetch(base+'/api/sessions/learner-one?revision=2',{method:'DELETE'})).status,200);
  assert.deepEqual((await (await fetch(base+'/api/sessions')).json()).sessions,[]);
});

test('recording API requires a session, preserves MIME and removes media with session', async t=>{
  const {base}=await running(t);
  const recording=()=>fetch(base+'/api/recordings/practice-one',{method:'PUT',headers:{'Content-Type':'video/webm;codecs=vp8,opus'},body:'synthetic recording bytes'});
  assert.equal((await recording()).status,404);
  await put(base,'practice-one',fixture('practice-one'));
  assert.equal((await recording()).status,200);
  const result=await fetch(base+'/api/recordings/practice-one');
  assert.equal(result.status,200);
  assert.match(result.headers.get('content-type'),/^video\/webm/);
  assert.equal(await result.text(),'synthetic recording bytes');
  await fetch(base+'/api/sessions/practice-one?revision=1',{method:'DELETE'});
  assert.equal((await fetch(base+'/api/recordings/practice-one')).status,404);
});

test('API rejects other origins, rebinding hosts and unsafe path ids',async t=>{
  const {base,server}=await running(t);
  assert.equal((await put(base,'one',fixture('one'),{Origin:'https://other.example'})).status,403);
  assert.equal((await put(base,'one',fixture('one'),{Origin:'null'})).status,403);
  assert.equal((await put(base,'one',fixture('one'),{'Sec-Fetch-Site':'cross-site'})).status,403);
  assert.equal((await put(base,'one',fixture('one'),{Origin:base})).status,200);
  const rebinding=await new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port:server.address().port,path:'/api/sessions',headers:{host:'evil.example'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});
    req.on('error',reject);req.end();
  });
  assert.equal(rebinding,403);
  for(const name of ['..%2Fescape','%00','unsafe%20id']) assert.equal((await put(base,name,fixture('one'))).status,400);
});

test('API bounds JSON and media bodies and rejects invalid structure or methods',async t=>{
  const {base}=await running(t);
  assert.equal((await put(base,'one',fixture('different'))).status,400);
  assert.equal((await put(base,'one',{...fixture('one'),revision:-1})).status,400);
  assert.equal((await fetch(base+'/api/sessions/one',{method:'PUT',headers:{'Content-Type':'application/json'},body:'{broken'})).status,400);
  assert.equal((await fetch(base+'/api/sessions/one',{method:'PUT',headers:{'Content-Type':'text/plain'},body:'{}'})).status,415);
  assert.equal((await fetch(base+'/api/sessions/one',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:'a'.repeat(1024*1024)})})).status,413);
  await put(base,'one',fixture('one'));
  assert.equal((await fetch(base+'/api/recordings/one',{method:'PUT',headers:{'Content-Type':'text/html'},body:'html'})).status,415);
  assert.equal((await fetch(base+'/api/recordings/one',{method:'PUT',headers:{'Content-Type':'video/webm'},body:''})).status,400);
  assert.equal((await fetch(base+'/api/sessions',{method:'POST'})).status,405);
  assert.equal((await fetch(base+'/api/recordings/one',{method:'DELETE'})).status,405);
  assert.equal((await fetch(base+'/api/sessions/one?revision=bad',{method:'DELETE'})).status,400);
  const unsafe=JSON.stringify(fixture('one')).replace('"marks":{}','"marks":{"__proto__":"bad"}');
  assert.equal((await fetch(base+'/api/sessions/one',{method:'PUT',headers:{'Content-Type':'application/json'},body:unsafe})).status,400);
});

test('an oversized declared recording upload is rejected before consuming its body',async t=>{
  const {base,server}=await running(t);
  await put(base,'one',fixture('one'));
  const response=await new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port:server.address().port,path:'/api/recordings/one',method:'PUT',headers:{'Content-Type':'video/webm','Content-Length':100*1024*1024+1}},res=>{
      res.resume();res.on('end',()=>{resolve(res.statusCode);req.destroy();});
    });
    req.on('error',error=>{if(error.code!=='ECONNRESET')reject(error);});
    req.flushHeaders();
  });
  assert.equal(response,413);
  assert.equal((await fetch(base+'/api/recordings/one')).status,404);
});

test('independent browser adapters share persisted sessions and media after the server restarts',async t=>{
  const {base,server,dataDir}=await running(t);
  const learner=createServerRepository({baseUrl:base});
  const saved=(await learner.save(fixture('shared'))).session;
  await learner.saveRecording(saved.id,new Blob(['invented media bytes'],{type:'audio/webm'}));
  const teacher=createServerRepository({baseUrl:base});
  const observed=(await teacher.list())[0];
  assert.equal(observed.revision,1);
  await teacher.save({...observed,review:{...observed.review,notes:'Teacher recorded this observation'}});
  await assert.rejects(learner.save(saved),error=>error.status===409);
  await new Promise(resolve=>server.close(resolve));
  const restarted=createAppServer({dataDir});
  await new Promise((resolve,reject)=>{restarted.once('error',reject);restarted.listen(0,'127.0.0.1',resolve);});
  t.after(()=>new Promise(resolve=>restarted.close(resolve)));
  const after=createServerRepository({baseUrl:`http://127.0.0.1:${restarted.address().port}`});
  assert.equal((await after.list())[0].review.notes,'Teacher recorded this observation');
  assert.equal(await (await after.getRecording('shared')).text(),'invented media bytes');
  await after.remove('shared',2);
  assert.deepEqual(await after.list(),[]);
  assert.equal(await after.getRecording('shared'),null);
});

test('the placement and comparison recordings serve valid byte ranges and never expose arbitrary audio',async t=>{
  const {base}=await running(t);
  for(const id of ['garden-v1','bread-v1','voices-v1','garden-elevenlabs-v1']){
    const url=base+'/assets/listening-'+id+'.mp3';
    const head=await fetch(url,{method:'HEAD'}),size=Number(head.headers.get('content-length'));
    assert.equal(head.status,200);assert.equal(head.headers.get('content-type'),'audio/mpeg');assert.ok(size>60000);
    assert.equal(head.headers.get('accept-ranges'),'bytes');assert.equal((await head.arrayBuffer()).byteLength,0);
    const full=new Uint8Array(await (await fetch(url)).arrayBuffer());
    for(const [range,start,end] of [['bytes=0-31',0,31],['bytes=-24',size-24,size-1],[`bytes=${size-7}-`,size-7,size-1]]){
      const res=await fetch(url,{headers:{range}});assert.equal(res.status,206);
      assert.equal(res.headers.get('content-range'),`bytes ${start}-${end}/${size}`);
      assert.deepEqual(new Uint8Array(await res.arrayBuffer()),full.slice(start,end+1));
    }
    const bad=await fetch(url,{headers:{range:`bytes=${size}-`}});assert.equal(bad.status,416);assert.equal(bad.headers.get('content-range'),`bytes */${size}`);
  }
  assert.equal((await fetch(base+'/assets/unlisted.mp3')).status,404);
});
