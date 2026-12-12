import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, symlink, unlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createAppServer} from '../server.mjs';
import {createVoiceRouting, solAudioUrl} from '../src/student-audio.js';
import {listeningAudioUrl} from '../src/listening.js';

const prefix = '/assets/local-voice/';
const prompts = ['greeting','story-context','opening','routine-detail','past-event','past-context',
  'past-support','preference','opinion','opinion-support','hypothesis','interpretation','future'];
const mixes = ['garden-v1','bread-v1','voices-v1'];

async function site(t) {
  const root = await mkdtemp(path.join(tmpdir(),'case-h-local-voice-'));
  const voicePackDir = path.join(root,'pack');
  const dataDir = path.join(root,'student-storage');
  const server = createAppServer({dataDir,voicePackDir});
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(root,{recursive:true,force:true});
  });
  await new Promise((resolve,reject) => {
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  const base = 'http://127.0.0.1:'+server.address().port;
  const get = (route, options) => fetch(base+route,options);
  const page = async (route='/') => {
    const response = await get(route);
    assert.equal(response.status,200,route);
    return response.text();
  };
  return {root,dataDir,voicePackDir,get,page};
}

test('missing and partial packs use the bundled fallback and only advertise present clips on interview pages', async t => {
  const {dataDir,voicePackDir,page,get} = await site(t);
  const unrelated = path.join(dataDir,'voices','elevenlabs-v1');
  await mkdir(unrelated,{recursive:true});
  await writeFile(path.join(unrelated,'sol-opening.mp3'),'unrelated fixture');
  assert.doesNotMatch(await page(), /habla-voice/);
  assert.equal((await get(prefix+'sol-opening.mp3')).status,404);
  await mkdir(voicePackDir);
  await writeFile(path.join(voicePackDir,'sol-opening.mp3'),'');
  await writeFile(path.join(voicePackDir,'sol-unknown.mp3'),'unlisted');
  assert.doesNotMatch(await page('/practice.html'), /habla-voice/);
  await writeFile(path.join(voicePackDir,'sol-greeting.mp3'),'welcome');
  await writeFile(path.join(voicePackDir,'listening-garden-v1.mp3'),'garden');
  for (const route of ['/','/index.html','/studio','/studio/','/practice.html','/?entry=sundial']) {
    const html = await page(route);
    const head = html.slice(0,html.indexOf('</head>'));
    const meta = [...head.matchAll(/<meta name="(habla-voice(?:-clips)?)" content="([^"]+)">/g)];
    assert.deepEqual(meta.map(match => match.slice(1)), [
      ['habla-voice','elevenlabs-v1'],['habla-voice-clips','greeting,garden-v1']
    ], route);
    const voice = createVoiceRouting({querySelector:selector => {
      const match = meta.find(item => selector === 'meta[name="'+item[1]+'"]');
      return match ? {content:match[2]} : null;
    }});
    assert.equal(voice.url('greeting'),prefix+'sol-greeting.mp3');
    assert.equal(voice.url('opening'),solAudioUrl('opening'));
    assert.equal(voice.url('garden-v1'),prefix+'listening-garden-v1.mp3');
    assert.equal(voice.url('bread-v1'),listeningAudioUrl('bread-v1'));
  }
  assert.doesNotMatch(await page('/faculty-review.html'),/habla-voice/);
  await unlink(path.join(voicePackDir,'sol-greeting.mp3'));
  assert.match(await page(),/name="habla-voice-clips" content="garden-v1"/);
  assert.equal((await get(prefix+'sol-greeting.mp3')).status,404);
});

test('all 13 Sol prompts and three listening mixes support local GET, HEAD and byte ranges', async t => {
  const {voicePackDir,page,get} = await site(t);
  await mkdir(voicePackDir);
  const filenames = [...prompts.map(id => 'sol-'+id+'.mp3'), ...mixes.map(id => 'listening-'+id+'.mp3')];
  for (const filename of filenames) await writeFile(path.join(voicePackDir,filename),filename);
  const html = await page();
  const ids = /name="habla-voice-clips" content="([^"]+)"/.exec(html)[1].split(',');
  assert.deepEqual(ids.sort(),[...prompts,...mixes].sort());
  for (const filename of filenames) {
    const result = await get(prefix+filename,{headers:{Range:'bytes=1-4'}});
    assert.equal(result.status,206);
    assert.equal(result.headers.get('Content-Type'),'audio/mpeg');
    assert.equal(result.headers.get('Accept-Ranges'),'bytes');
    assert.equal(result.headers.get('Content-Range'),'bytes 1-4/'+filename.length);
    assert.equal(result.headers.get('Cache-Control'),'no-store');
    assert.equal(await result.text(),filename.slice(1,5));
  }
  const name = filenames[0], route = prefix+name;
  assert.equal(await (await get(route)).text(),name);
  const head = await get(route,{method:'HEAD'});
  assert.equal(head.status,200);
  assert.equal(head.headers.get('Content-Length'),String(name.length));
  assert.equal(await head.text(),'');
  assert.equal(await (await get(route,{headers:{Range:'bytes=-4'}})).text(),'.mp3');
  assert.equal((await get(route,{headers:{Range:'bytes=900-'}})).status,416);
  assert.equal((await get(route,{method:'POST'})).status,405);
  assert.equal((await get(route,{headers:{Origin:'https://external.invalid'}})).status,403);
});

test('unlisted paths, empty files, directories and symbolic links cannot serve local voice data', async t => {
  const {root,voicePackDir,page,get} = await site(t);
  await mkdir(voicePackDir);
  const outside = path.join(root,'outside');
  await mkdir(outside);
  await writeFile(path.join(outside,'sol-opening.mp3'),'outside fixture');
  await symlink(path.join(outside,'sol-opening.mp3'),path.join(voicePackDir,'sol-opening.mp3'));
  await mkdir(path.join(voicePackDir,'sol-greeting.mp3'));
  await writeFile(path.join(voicePackDir,'sol-future.mp3'),'');
  for (const file of ['sol-hidden.mp3','sol-opening-v1.mp3','listening-opening.mp3','sol-garden-v1.mp3','voices.json']) {
    await writeFile(path.join(voicePackDir,file),'not in the pack');
    assert.equal((await get(prefix+file)).status,404,file);
  }
  assert.doesNotMatch(await page(),/habla-voice/);
  for (const name of ['sol-opening.mp3','sol-greeting.mp3','sol-future.mp3','%2e%2e%2foutside%2fsol-opening.mp3']) {
    assert.equal((await get(prefix+name)).status,404,name);
  }
  assert.equal((await get('/local-data/voices/elevenlabs-v1/sol-opening.mp3')).status,404);
  await rm(voicePackDir,{recursive:true});
  await symlink(outside,voicePackDir,'dir');
  assert.doesNotMatch(await page(),/habla-voice/);
  assert.equal((await get(prefix+'sol-opening.mp3')).status,404);
});
