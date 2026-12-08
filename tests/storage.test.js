import test from 'node:test';
import assert from 'node:assert/strict';
import { createRepository } from '../src/storage.js';
import {createWrittenWork} from '../src/written.js';

const fixture = (id = 'practice-one') => ({
  id, createdAt: '2026-10-26T17:00:00.000Z', mode: 'practice', scenarioId: null,
  learner: { name: 'Invented learner', background: 'Practice' }, turns: [],
  currentPrompt: { id: 'intro', es: '¿Qué haces después de clase?', en: 'What do you do?', focus: 'Present', level: 1, reason: 'Start' },
  complete: false, reason: null, review: { marks: {}, scores: {}, placement: '', notes: '' },
});
function localStore() {
  const data = new Map();
  return {
    data, blocked: false,
    getItem(key) { return data.get(key) ?? null; },
    setItem(key, value) { if (this.blocked) throw new Error('Quota exceeded'); data.set(key, value); },
    removeItem(key) { if (this.blocked) throw new Error('Blocked'); data.delete(key); },
  };
}

test('metadata survives a new repository instance in the same path', async () => {
  const storage = localStore();
  const repo = createRepository({ storage, indexedDB: null, scope: '/case-h/' });
  assert.deepEqual(await repo.save(fixture()), { persistent: true });
  const after = createRepository({ storage, indexedDB: null, scope: '/case-h/' });
  assert.equal((await after.list())[0].learner.name, 'Invented learner');
});

test('path scopes do not expose or clear each other’s records', async () => {
  const storage = localStore();
  const one = createRepository({ storage, indexedDB: null, scope: '/one/' });
  const two = createRepository({ storage, indexedDB: null, scope: '/two/' });
  await one.save(fixture('one'));
  await two.save(fixture('two'));
  await one.clear();
  assert.deepEqual(await one.list(), []);
  assert.equal((await two.list())[0].id, 'two');
  assert.equal((await createRepository({ storage, indexedDB: null, scope: '/two/' }).list())[0].id, 'two');
});

test('quota failure keeps a temporary copy and reports that it was not saved persistently', async () => {
  const storage = localStore();
  const repo = createRepository({ storage, indexedDB: null });
  storage.blocked = true;
  assert.deepEqual(await repo.save(fixture()), { persistent: false });
  assert.equal(repo.persistent, false);
  assert.match(repo.lastError, /temporary|browser/i);
  assert.equal((await repo.list()).length, 1);
  assert.deepEqual(await createRepository({ storage, indexedDB: null }).list(), []);
});

test('a later successful metadata save clears the temporary-saving state', async () => {
  const storage = localStore();
  const repo = createRepository({ storage, indexedDB: null });
  storage.blocked = true;
  await repo.save(fixture());
  storage.blocked = false;
  assert.deepEqual(await repo.save(fixture('second')), { persistent: true });
  assert.equal(repo.persistent, true);
  assert.equal((await createRepository({ storage, indexedDB: null }).list()).length, 2);
});

test('corrupt metadata is preserved until explicit reset rather than silently overwritten', async () => {
  const storage = localStore();
  const good = createRepository({ storage, indexedDB: null });
  await good.save(fixture());
  const key = [...storage.data.keys()][0];
  storage.data.set(key, '{broken');
  const repo = createRepository({ storage, indexedDB: null });
  assert.deepEqual(await repo.list(), []);
  assert.match(repo.lastError, /damaged|invalid/i);
  assert.deepEqual(await repo.save(fixture('new')), { persistent: false });
  assert.equal(storage.data.get(key), '{broken');
  await repo.clear();
  assert.deepEqual(await repo.save(fixture('reset')), { persistent: true });
});

test('one malformed stored session invalidates the whole envelope', async () => {
  const storage = localStore();
  const first = createRepository({ storage, indexedDB: null });
  await first.save(fixture());
  const key = [...storage.data.keys()][0];
  storage.data.set(key, JSON.stringify({ version: 1, sessions: [fixture(), { id: 'bad' }] }));
  const repo = createRepository({ storage, indexedDB: null });
  assert.deepEqual(await repo.list(), []);
  assert.equal(repo.persistent, false);
});

test('an unsupported envelope version and extra unsafe keys are preserved without accepting records', async () => {
  const storage = localStore();
  await createRepository({ storage, indexedDB: null }).save(fixture());
  const key = [...storage.data.keys()][0];
  for (const raw of [
    JSON.stringify({ version: 2, sessions: [fixture()] }),
    JSON.stringify({ version: 1, sessions: [fixture()] }).replace('"version":1', '"version":1,"__proto__":{}'),
  ]) {
    storage.data.set(key, raw);
    const repo = createRepository({ storage, indexedDB: null });
    assert.deepEqual(await repo.list(), []);
    assert.equal(repo.persistent, false);
    assert.equal(storage.data.get(key), raw);
  }
});

test('invalid input is rejected before modifying any existing session', async () => {
  const repo = createRepository({ storage: localStore(), indexedDB: null });
  await repo.save(fixture());
  await assert.rejects(repo.save({ ...fixture(), turns: 'not-an-array' }), /invalid/i);
  assert.equal((await repo.list())[0].turns.length, 0);
});

test('stored and returned objects cannot mutate repository data without save', async () => {
  const repo = createRepository({ storage: null, indexedDB: null });
  const input = fixture();
  await repo.save(input);
  input.learner.name = 'Changed input';
  const result = await repo.list();
  result[0].learner.name = 'Changed result';
  assert.equal((await repo.list())[0].learner.name, 'Invented learner');
});

test('recordings fall back to memory honestly and are removed with their own session', async () => {
  const repo = createRepository({ storage: localStore(), indexedDB: null });
  const blob = new Blob(['synthetic bytes'], { type: 'video/webm' });
  await repo.save(fixture());
  assert.deepEqual(await repo.saveRecording('practice-one', blob), { persistent: false });
  assert.equal(repo.recordingPersistent, false);
  assert.equal(await (await repo.getRecording('practice-one')).text(), 'synthetic bytes');
  await repo.remove('practice-one');
  assert.equal(await repo.getRecording('practice-one'), null);
});

test('empty or non-media recording payloads are rejected', async () => {
  const repo = createRepository({ storage: null, indexedDB: null });
  await assert.rejects(repo.saveRecording('a', new Blob([])), /empty|recording/i);
  await assert.rejects(repo.saveRecording('a', 'not a Blob'), /recording/i);
});

test('stored versions and unsafe prototype keys are not accepted as sessions', async () => {
  const repo = createRepository({ storage: null, indexedDB: null });
  const unsafe = JSON.parse(JSON.stringify(fixture()).replace('"marks":{}', '"marks":{"__proto__":"bad"}'));
  await assert.rejects(repo.save(unsafe), /invalid/i);
});

// A controlled IndexedDB boundary: requests succeed before the transaction
// either commits or aborts. This catches premature “saved” status.
function fakeIDB({ abortWrites = false, shouldAbort = () => false } = {}) {
  const databases = new Map();
  return {
    open(name) {
      const request = {};
      queueMicrotask(() => {
        if (!databases.has(name)) databases.set(name, new Map());
        const data = databases.get(name);
        request.result = {
          objectStoreNames: { contains: () => true }, close() {},
          transaction(_store, mode) {
            const tx = { error: null, abort() { tx.onabort?.(); } };
            tx.objectStore = () => Object.fromEntries(['put', 'get', 'delete', 'clear'].map(operation => [operation, value => {
              const req = {};
              queueMicrotask(() => {
                req.result = operation === 'get' ? data.get(value) : undefined;
                req.onsuccess?.();
                queueMicrotask(() => {
                  if ((abortWrites || shouldAbort(operation, value)) && mode === 'readwrite') {
                    tx.error = new Error('Quota after request');
                    tx.onabort?.();
                    return;
                  }
                  if (operation === 'put') data.set(value.id, value);
                  if (operation === 'delete') data.delete(value);
                  if (operation === 'clear') data.clear();
                  tx.oncomplete?.();
                });
              });
              return req;
            }]));
            return tx;
          },
        };
        request.onsuccess?.();
      });
      return request;
    },
  };
}

test('recording persists only after IndexedDB transaction completion', async () => {
  const storage = localStore();
  const indexedDB = fakeIDB();
  const one = createRepository({ storage, indexedDB, scope: '/video/' });
  const blob = new Blob(['synthetic-video'], { type: 'video/webm' });
  assert.deepEqual(await one.saveRecording('video', blob), { persistent: true });
  const two = createRepository({ storage, indexedDB, scope: '/video/' });
  assert.equal(await (await two.getRecording('video')).text(), 'synthetic-video');
  const other = createRepository({ storage, indexedDB, scope: '/other/' });
  assert.equal(await other.getRecording('video'), null);
});

test('a successful IndexedDB request followed by an aborted transaction is not a saved video', async () => {
  const indexedDB = fakeIDB({ abortWrites: true });
  const repo = createRepository({ storage: localStore(), indexedDB });
  const blob = new Blob(['synthetic-video'], { type: 'video/webm' });
  assert.deepEqual(await repo.saveRecording('video', blob), { persistent: false });
  assert.match(repo.lastError, /Download/);
  assert.equal(await repo.getRecording('video'), blob);
  const reopened = createRepository({ storage: localStore(), indexedDB });
  assert.equal(await reopened.getRecording('video'), null);
});

test('session removal and clear remove persisted recordings only in this app scope', async () => {
  const storage = localStore();
  const indexedDB = fakeIDB();
  const repo = createRepository({ storage, indexedDB, scope: '/one/' });
  const other = createRepository({ storage, indexedDB, scope: '/two/' });
  const blob = new Blob(['synthetic-video'], { type: 'video/webm' });
  await repo.saveRecording('delete-me', blob);
  await repo.saveRecording('clear-me', blob);
  await other.saveRecording('keep-me', blob);
  await repo.remove('delete-me');
  assert.equal(await createRepository({ storage, indexedDB, scope: '/one/' }).getRecording('delete-me'), null);
  await repo.clear();
  assert.equal(await createRepository({ storage, indexedDB, scope: '/one/' }).getRecording('clear-me'), null);
  assert.equal(await (await createRepository({ storage, indexedDB, scope: '/two/' }).getRecording('keep-me')).text(), 'synthetic-video');
});

test('failed recording deletion preserves its session and video for a successful retry', async () => {
  const storage = localStore();
  let failDelete = true;
  const indexedDB = fakeIDB({ shouldAbort: operation => failDelete && operation === 'delete' });
  const repo = createRepository({ storage, indexedDB });
  const blob = new Blob(['synthetic video'], { type: 'video/webm' });
  await repo.save(fixture());
  await repo.saveRecording('practice-one', blob);
  assert.deepEqual(await repo.remove('practice-one'), { persistent: false });
  assert.equal((await repo.list())[0].id, 'practice-one');
  assert.equal(await repo.getRecording('practice-one'), blob);
  const reopened = createRepository({ storage, indexedDB });
  assert.equal((await reopened.list())[0].id, 'practice-one');
  assert.equal(await (await reopened.getRecording('practice-one')).text(), 'synthetic video');
  assert.match(repo.lastError, /kept|retry/i);
  failDelete = false;
  assert.deepEqual(await repo.remove('practice-one'), { persistent: true });
  assert.deepEqual(await repo.list(), []);
  assert.equal(await repo.getRecording('practice-one'), null);
  const after = createRepository({ storage, indexedDB });
  assert.deepEqual(await after.list(), []);
  assert.equal(await after.getRecording('practice-one'), null);
});

test('failed metadata deletion also keeps a retryable session in this view', async () => {
  const storage = localStore();
  const indexedDB = fakeIDB();
  const repo = createRepository({ storage, indexedDB });
  await repo.save(fixture());
  storage.blocked = true;
  assert.deepEqual(await repo.remove('practice-one'), { persistent: false });
  assert.equal((await repo.list())[0].id, 'practice-one');
  assert.equal((await createRepository({ storage, indexedDB }).list())[0].id, 'practice-one');
  storage.blocked = false;
  assert.deepEqual(await repo.remove('practice-one'), { persistent: true });
  assert.deepEqual(await repo.list(), []);
});

test('a valid oversize recording remains available for download without attempted persistence', async () => {
  const storage = localStore();
  let opened = 0;
  const indexedDB = { open() { opened++; throw new Error('Must not attempt to persist oversize video'); } };
  const repo = createRepository({ storage, indexedDB });
  // Blob subclasses let the boundary use real Blob semantics without allocating 100 MB.
  class LargeBlob extends Blob { get size() { return 100 * 1024 * 1024 + 1; } }
  const blob = new LargeBlob(['synthetic oversize video'], { type: 'video/webm' });
  assert.deepEqual(await repo.saveRecording('large', blob), { persistent: false });
  assert.equal(await repo.getRecording('large'), blob);
  assert.equal(await (await repo.getRecording('large')).text(), 'synthetic oversize video');
  assert.equal(repo.recordingPersistent, false);
  assert.match(repo.lastError, /100 MB/);
  assert.match(repo.lastError, /Download/i);
  assert.equal(opened, 0);
});

test('optional normalization upgrades legacy sessions without changing stored source until a save', async () => {
  const storage = localStore();
  const old = fixture();
  old.review.placement = 'Spanish 5 Honors';
  await createRepository({storage, indexedDB:null}).save(old);
  const raw = [...storage.data.values()][0];
  const upgraded = createRepository({storage, indexedDB:null, normalize: session => ({...session, review:{...session.review, placement:'Advanced Spanish Language and Culture'}})});
  assert.equal((await upgraded.list())[0].review.placement, 'Advanced Spanish Language and Culture');
  assert.equal([...storage.data.values()][0], raw);
});

test('invalid optional coursework, review criteria, revisions and written evidence are rejected', async () => {
  const repo = createRepository({storage:localStore(),indexedDB:null});
  const invalid = [
    {...fixture(),revision:-1},
    {...fixture(),revision:1.2},
    {...fixture(),learner:{...fixture().learner,coursework:{years:80}}},
    {...fixture(),review:{...fixture().review,criteria:{present:'automatic-pass'}}},
    {...fixture(),review:{...fixture().review,context:{status:'approved',repeatRationale:''}}},
    {...fixture(),written:{responses:'not-an-object'}},
  ];
  for (const session of invalid) await assert.rejects(repo.save(session), /invalid/i);
  assert.equal((await repo.list()).length,0);
});

test('written work retains drafts and code-point bounded responses but rejects invalid submitted evidence', async () => {
  const repo = createRepository({storage:localStore(),indexedDB:null});
  const work=createWrittenWork({taskId:'beginner',readingAnswer:'🙂'.repeat(4000),writingAnswer:'Invented writing'});
  await repo.save({...fixture(),written:work});
  assert.equal(Array.from((await repo.list())[0].written.readingAnswer).length,4000);
  for (const written of [
    {...work,version:2}, {...work,taskId:'unknown'}, {...work,source:'automatically-graded'},
    {...work,readingAnswer:'🙂'.repeat(4001)}, {...work,taskSnapshot:{}},
    {...work,submittedAt:'not-a-date'}, {...work,submittedAt:'2026-10-30T12:00:00.000Z',writingAnswer:''}
  ]) await assert.rejects(repo.save({...fixture(),written}),/invalid/i);
});
