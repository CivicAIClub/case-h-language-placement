import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,chmod,readdir,rename,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import http from 'node:http';
import {createAppServer} from '../server.mjs';
import {createLocalStore} from '../local-store.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const fixture=(id='recover-me')=>({id,createdAt:'2026-10-30T20:00:00.000Z',mode:'practice',learner:{name:'Invented learner',background:''},turns:[],currentPrompt:{id:'intro',es:'¿Qué haces?'},complete:false,review:{marks:{},scores:{},placement:'',notes:''}});
const request=(base,route,method='GET',body)=>fetch(base+route,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
const prefix='/api/recovery/recover-me';
const clip=prefix+'/attempt-one/segments/clip-one';
const chunk=(base,index,bytes='first bytes',endMs=1000,headers={})=>fetch(base+clip+'/chunks/'+index,{method:'PUT',headers:{'Content-Type':'video/webm','X-Chunk-SHA256':digest(bytes),'X-Chunk-End-Ms':String(endMs),...headers},body:bytes});
async function running(t){
  const dataDir=await mkdtemp(path.join(tmpdir(),'case-h-recovery-'));
  const servers=[];
  t.after(async()=>{for(const server of servers)await new Promise(resolve=>server.close(resolve));await rm(dataDir,{recursive:true,force:true});});
  async function start(){
    const server=createAppServer({dataDir});servers.push(server);
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    return {server,base:`http://127.0.0.1:${server.address().port}`};
  }
  return {...await start(),dataDir,start};
}
async function begin(base){
  assert.equal((await request(base,'/api/sessions/recover-me','PUT',fixture())).status,200);
  const response=await request(base,prefix,'POST',{attemptId:'attempt-one',sessionCreatedAt:fixture().createdAt});
  assert.equal(response.status,200);return (await response.json()).attempt;
}
async function segment(base){
  assert.equal((await request(base,clip,'PUT',{mimeType:'video/webm',startOffsetMs:0})).status,200);
}

test('progressive chunks survive restart, retry idempotently, and play only one segment prefix',async t=>{
  const {base,server,start}=await running(t);
  const attempt=await begin(base);assert.equal(attempt.attemptId,'attempt-one');
  await segment(base);
  const first=await chunk(base,0);assert.equal(first.status,200);
  assert.deepEqual(await first.json(),{saved:true,index:0,size:11,sha256:digest('first bytes')});
  assert.equal((await chunk(base,0)).status,200);
  await new Promise(resolve=>server.close(resolve));
  const next=await start();
  const recovered=(await (await request(next.base,prefix)).json()).attempt;
  assert.equal(recovered.segments[0].chunkCount,1);assert.equal(recovered.segments[0].state,'open');
  const partial=await request(next.base,clip+'/media');
  assert.equal(partial.headers.get('x-recording-partial'),'true');assert.equal(await partial.text(),'first bytes');
  assert.equal((await chunk(next.base,1,' second bytes',2000)).status,200);
  assert.equal((await request(next.base,clip+'/seal','POST',{chunkCount:2,endOffsetMs:2000,partial:false})).status,200);
  const complete=await request(next.base,clip+'/media');
  assert.equal(complete.headers.get('content-type'),'video/webm');assert.equal(complete.headers.get('x-recording-partial'),'false');
  assert.equal(await complete.text(),'first bytes second bytes');
  assert.equal((await request(next.base,prefix+'/attempt-one/segments/clip-two','PUT',{mimeType:'audio/webm',startOffsetMs:2000})).status,200);
  assert.equal(await (await request(next.base,clip+'/media')).text(),'first bytes second bytes');
});

test('digest, sequence, retry, sealing and creation identity conflicts cannot alter committed bytes',async t=>{
  const {base}=await running(t);await begin(base);await segment(base);
  assert.equal((await chunk(base,1)).status,409);
  assert.equal((await chunk(base,0,'first bytes',1000,{'X-Chunk-SHA256':'0'.repeat(64)})).status,400);
  assert.equal((await chunk(base,0)).status,200);
  assert.equal((await chunk(base,0,'different bytes')).status,409);
  assert.equal((await request(base,clip+'/seal','POST',{chunkCount:2,endOffsetMs:1000,partial:false})).status,409);
  assert.equal((await request(base,clip+'/seal','POST',{chunkCount:1,endOffsetMs:1000,partial:true})).status,200);
  assert.equal((await chunk(base,0)).status,200);
  assert.equal((await chunk(base,1,'late bytes',1100)).status,409);
  assert.equal((await request(base,prefix,'POST',{attemptId:'attempt-one',sessionCreatedAt:'2026-10-31T20:00:00.000Z'})).status,409);
  assert.equal(await (await request(base,clip+'/media')).text(),'first bytes');
});

test('recovery routes enforce local origin, safe identifiers, MIME, methods and chunk/body limits',async t=>{
  const {base,server}=await running(t);await begin(base);await segment(base);
  assert.equal((await chunk(base,0,'first bytes',1000,{Origin:'https://elsewhere.example'})).status,403);
  assert.equal((await request(base,'/api/recovery/..%2Foutside')).status,400);
  assert.equal((await request(base,prefix+'/bad%20attempt/segments/a','PUT',{mimeType:'video/webm',startOffsetMs:0})).status,400);
  assert.equal((await chunk(base,0,'x',1000,{'Content-Type':'text/html'})).status,415);
  assert.equal((await chunk(base,0,'x',1000,{'X-Chunk-SHA256':'not-a-digest'})).status,400);
  assert.equal((await chunk(base,0,'x',1000,{'X-Chunk-End-Ms':'NaN'})).status,400);
  assert.equal((await request(base,clip+'/chunks/-1','PUT',{})).status,400);
  assert.equal((await request(base,clip,'DELETE')).status,405);
  assert.equal((await request(base,prefix,'POST',{attemptId:'other',sessionCreatedAt:fixture().createdAt,extra:'x'.repeat(20000)})).status,413);
  const status=await new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port:server.address().port,path:clip+'/chunks/0',method:'PUT',headers:{'Content-Type':'video/webm','X-Chunk-SHA256':'0'.repeat(64),'X-Chunk-End-Ms':'1000','Content-Length':8*1024*1024+1}},res=>{res.resume();res.on('end',()=>{resolve(res.statusCode);req.destroy();});});
    req.on('error',error=>{if(error.code!=='ECONNRESET')reject(error);});req.flushHeaders();
  });
  assert.equal(status,413);
  assert.equal((await (await request(base,prefix)).json()).attempt.segments[0].chunkCount,0);
});

test('discard retires the attempt while deletion rejects all late uploads and recreated identities',async t=>{
  const {base}=await running(t);await begin(base);await segment(base);await chunk(base,0);
  assert.equal((await request(base,prefix+'?attemptId=attempt-one','DELETE')).status,200);
  assert.equal((await (await request(base,prefix)).json()).attempt,null);
  assert.equal((await request(base,prefix,'POST',{attemptId:'attempt-one',sessionCreatedAt:fixture().createdAt})).status,410);
  assert.equal((await chunk(base,0)).status,410);
  assert.equal((await request(base,prefix,'POST',{attemptId:'attempt-two',sessionCreatedAt:fixture().createdAt})).status,200);
  assert.equal((await request(base,'/api/sessions/recover-me?revision=1','DELETE')).status,200);
  assert.equal((await chunk(base,0)).status,404);
  assert.equal((await request(base,prefix,'POST',{attemptId:'attempt-two',sessionCreatedAt:fixture().createdAt})).status,404);
  assert.equal((await request(base,'/api/sessions/recover-me','PUT',{...fixture(),createdAt:'2026-11-01T20:00:00.000Z'})).status,200);
  assert.equal((await request(base,prefix,'POST',{attemptId:'attempt-two',sessionCreatedAt:fixture().createdAt})).status,409);
});

test('discard before the first upload permanently rejects a delayed begin for that attempt',async t=>{
  const {base}=await running(t);
  await request(base,'/api/sessions/recover-me','PUT',fixture());
  assert.equal((await request(base,prefix+'?attemptId=offline-attempt','DELETE')).status,200);
  assert.equal((await request(base,prefix,'POST',{attemptId:'offline-attempt',sessionCreatedAt:fixture().createdAt})).status,410);
  assert.equal((await request(base,prefix,'POST',{attemptId:'current-attempt',sessionCreatedAt:fixture().createdAt})).status,200);
  assert.equal((await request(base,prefix+'?attemptId=another-old-attempt','DELETE')).status,200);
  assert.equal((await (await request(base,prefix)).json()).attempt.attemptId,'current-attempt');
});

test('failed deletion preserves full and progressive recording bytes and both recover across restart',async t=>{
  if(process.getuid?.()===0){t.skip('Permission failure cannot be reproduced as root.');return;}
  const {base,dataDir}=await running(t);await begin(base);await segment(base);await chunk(base,0);
  const store=createLocalStore({dataDir});
  await store.saveRecording('recover-me',Buffer.from('legacy full bytes'),'audio/webm');
  await chmod(dataDir,0o500);
  try{
    await assert.rejects(store.remove('recover-me',1),error=>error.status===503);
    assert.equal((await store.list()).length,1);
    assert.equal((await store.getRecording('recover-me')).buffer.toString(),'legacy full bytes');
    assert.equal((await store.getSegmentMedia('recover-me','attempt-one','clip-one')).buffer.toString(),'first bytes');
  }finally{await chmod(dataDir,0o700);}
  // Simulate interruption after both media locations were staged, before metadata commit.
  const hash=digest('recover-me');
  const full=path.join(dataDir,'recordings',hash+'.recording');
  const recovery=path.join(dataDir,'recovery',hash);
  await rename(full,full+'.deleting');await rename(recovery,recovery+'.deleting');
  const reopened=createLocalStore({dataDir});
  assert.equal((await reopened.list()).length,1);
  assert.equal((await reopened.getSegmentMedia('recover-me','attempt-one','clip-one')).buffer.toString(),'first bytes');
  assert.equal((await reopened.getRecording('recover-me')).buffer.toString(),'legacy full bytes');
  // Simulate the other side of the commit boundary; restart finishes both deletions.
  await rename(full,full+'.deleting');await rename(recovery,recovery+'.deleting');
  await writeFile(path.join(dataDir,'sessions.json'),JSON.stringify({version:1,sessions:[]}));
  assert.deepEqual(await createLocalStore({dataDir}).list(),[]);
  assert.deepEqual(await readdir(path.join(dataDir,'recovery')),[]);
  assert.deepEqual(await readdir(path.join(dataDir,'recordings')),[]);
});
