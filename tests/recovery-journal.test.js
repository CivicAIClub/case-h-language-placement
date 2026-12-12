import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecoveryJournal } from '../src/recovery-journal.js';

const copy = value => value === undefined ? undefined : structuredClone(value);
const tick = () => new Promise(resolve => setImmediate(resolve));

// A transaction owns an isolated view until commit. Requests can succeed before
// a later quota failure; overlapping transactions are queued like real IDB.
function fakeIDB() {
  const databases = new Map();
  const control = { holdWrites: false, abortNextWrite: false, pending: [], names: [] };
  function makeDatabase(data) {
    return {
      objectStoreNames: { contains: name => data.stores.has(name) },
      createObjectStore(name, { keyPath }) {
        data.stores.set(name, { keyPath, indexes: new Map(), rows: new Map() });
        return { createIndex(index, field) { data.stores.get(name).indexes.set(index, field); } };
      },
      close() {},
      transaction(names, mode) {
        names = Array.isArray(names) ? names : [names];
        let local, started = false, stopped = false, pending = 0, checking = false;
        const queued = [];
        const tx = { error: null };
        const end = abort => {
          if (stopped) return;
          stopped = true;
          if (!abort && mode === 'readwrite') for (const name of names) data.stores.get(name).rows = local.get(name);
          (abort ? tx.onabort : tx.oncomplete)?.();
          data.running = false;
          queueMicrotask(runNext);
        };
        const runNext = () => { if (!data.running && data.queue.length) { data.running = true; data.queue.shift()(); } };
        const maybeComplete = () => {
          if (!started || stopped || pending || checking) return;
          checking = true;
          setImmediate(() => {
            checking = false;
            if (pending || stopped) return maybeComplete();
            const commit = () => {
              if (control.abortNextWrite && mode === 'readwrite') {
                control.abortNextWrite = false;
                tx.error = Object.assign(new Error('Quota exceeded after request success.'), { name: 'QuotaExceededError' });
                return end(true);
              }
              end(false);
            };
            if (control.holdWrites && mode === 'readwrite') control.pending.push(commit);
            else commit();
          });
        };
        tx.abort = () => { tx.error ||= new Error('Transaction aborted.'); end(true); };
        const request = operation => {
          const req = {};
          pending++;
          const perform = () => queueMicrotask(() => {
            if (stopped) return;
            try { req.result = operation(); req.onsuccess?.(); }
            catch (error) { req.error = error; tx.error = error; req.onerror?.(); end(true); }
            pending--; maybeComplete();
          });
          if (started) perform(); else queued.push(perform);
          return req;
        };
        tx.objectStore = name => {
          const schema = data.stores.get(name);
          const values = () => [...local.get(name).values()].map(copy);
          return {
            get: key => request(() => copy(local.get(name).get(key))),
            getAll: () => request(values),
            put: value => request(() => { local.get(name).set(value[schema.keyPath], copy(value)); return value[schema.keyPath]; }),
            add: value => request(() => { const key = value[schema.keyPath]; if (local.get(name).has(key)) throw new Error('Constraint'); local.get(name).set(key, copy(value)); return key; }),
            delete: key => request(() => local.get(name).delete(key)),
            index: index => ({
              getAll: query => request(() => values().filter(value => value[schema.indexes.get(index)] === query)),
              getAllKeys: query => request(() => values().filter(value => value[schema.indexes.get(index)] === query).map(value => value[schema.keyPath]))
            })
          };
        };
        data.queue.push(() => {
          local = new Map(names.map(name => [name, new Map([...data.stores.get(name).rows].map(([key, value]) => [key, copy(value)]))]));
          started = true; queued.splice(0).forEach(action => action()); maybeComplete();
        });
        runNext();
        return tx;
      }
    };
  }
  return {
    control,
    open(name) {
      control.names.push(name);
      const request = {};
      queueMicrotask(() => {
        const fresh = !databases.has(name);
        if (fresh) databases.set(name, { stores: new Map(), queue: [], running: false });
        request.result = makeDatabase(databases.get(name));
        if (fresh) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    }
  };
}

function fixture(id = 'session-one') {
  return {
    id, attemptId: 'attempt-one', sessionCreatedAt: '2026-10-30T16:00:00.000Z', createdAt: '2026-10-30T16:00:01.000Z',
    checkpoint: { session: { id, revision: 4, currentPrompt: { id: 'future', es: '¿Qué harás?' }, turns: [] }, baseRevision: 4,
      draft: '  Aún no he enviado esto. 🪴\n', sampleId: null, elapsedMs: 4000, questionStartedMs: 2300,
      conditions: { questionTextVisible: false, localAudioPlayed: true, captionsRevealed: false, repeatCount: 2 } },
    segments: [{ id: 'segment-one', mimeType: '', startOffsetMs: 4000, endOffsetMs: 4000, partial: false, state: 'open', chunkCount: 0 }],
    totalBytes: 0, lastDurableMs: 0
  };
}
async function chunk(text = 'abc', index = 0, endOffsetMs = 5000) {
  const blob = new Blob([text], { type: 'video/webm' });
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return { blob, index, mimeType: blob.type, endOffsetMs, sha256: [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('') };
}

test('unsupported IndexedDB blocks durable capture rather than silently falling back to memory', async () => {
  const journal = createRecoveryJournal({ indexedDB: null });
  await assert.rejects(journal.create(fixture()), /unavailable|IndexedDB/i);
  await assert.rejects(journal.list(), /unavailable|IndexedDB/i);
});

test('creation resolves only after the transaction commits', async () => {
  const indexedDB = fakeIDB();
  indexedDB.control.holdWrites = true;
  const journal = createRecoveryJournal({ indexedDB, ownerId: 'owner-a' });
  let settled = false;
  const saving = journal.create(fixture()).then(value => { settled = true; return value; });
  while (!indexedDB.control.pending.length) await tick();
  assert.equal(settled, false);
  indexedDB.control.pending.shift()();
  const saved = await saving;
  assert.equal(saved.lease.ownerId, 'owner-a');
  assert.equal(settled, true);
});

test('a request followed by quota abort does not create a journal or acknowledge a checkpoint', async () => {
  const indexedDB = fakeIDB();
  const journal = createRecoveryJournal({ indexedDB, ownerId: 'owner-a' });
  indexedDB.control.abortNextWrite = true;
  await assert.rejects(journal.create(fixture()), /quota|storage|save|abort/i);
  assert.equal(await journal.get('session-one'), null);
  await journal.create(fixture());
  indexedDB.control.abortNextWrite = true;
  await assert.rejects(journal.update('session-one', draft => { draft.checkpoint.draft = 'Changed'; return draft; }));
  assert.equal((await journal.get('session-one')).checkpoint.draft, fixture().checkpoint.draft);
});

test('checkpoints and blobs survive reopening without mutating input or saved data', async () => {
  const indexedDB = fakeIDB();
  const journal = createRecoveryJournal({ indexedDB, scope: '/habla/', ownerId: 'owner-a' });
  const input = fixture();
  await journal.create(input);
  const data = await chunk('synthetic video');
  const stored = await journal.appendChunk(input.id, 'segment-one', data);
  assert.equal(stored.lastDurableMs, 5000);
  assert.equal(stored.totalBytes, data.blob.size);
  assert.equal(input.segments[0].chunkCount, 0);
  const reopened = createRecoveryJournal({ indexedDB, scope: '/habla/index.html', ownerId: 'owner-b' });
  const result = await reopened.get(input.id);
  const durableCheckpoint = { ...input.checkpoint, elapsedMs: 5000 };
  assert.deepEqual(result.checkpoint, durableCheckpoint);
  result.checkpoint.draft = 'Mutated return';
  assert.deepEqual((await reopened.get(input.id)).checkpoint, durableCheckpoint);
  const chunks = await reopened.getChunks(input.id, 'segment-one');
  assert.equal(chunks.length, 1);
  assert.equal(await chunks[0].blob.text(), 'synthetic video');
});

test('chunk request success followed by transaction abort preserves the last durable point', async () => {
  const indexedDB = fakeIDB();
  const journal = createRecoveryJournal({ indexedDB, ownerId: 'owner-a' });
  await journal.create(fixture());
  await journal.appendChunk('session-one', 'segment-one', await chunk('first'));
  indexedDB.control.abortNextWrite = true;
  await assert.rejects(journal.appendChunk('session-one', 'segment-one', await chunk('second', 1, 6100)));
  const saved = await journal.get('session-one');
  assert.equal(saved.lastDurableMs, 5000);
  assert.equal(saved.checkpoint.elapsedMs, 5000);
  assert.equal(saved.segments[0].chunkCount, 1);
  assert.equal((await journal.getChunks('session-one', 'segment-one')).length, 1);
});

test('committing a chunk atomically advances the recovery offset without rewriting its draft or prompt', async () => {
  const journal = createRecoveryJournal({ indexedDB: fakeIDB(), ownerId: 'owner-a' });
  const input = fixture();
  await journal.create(input);
  await journal.appendChunk(input.id, 'segment-one', await chunk('next-media', 0, 7200));
  const saved = await journal.get(input.id);
  assert.equal(saved.checkpoint.elapsedMs, 7200);
  assert.equal(saved.lastDurableMs, 7200);
  assert.deepEqual(saved.checkpoint, { ...input.checkpoint, elapsedMs: 7200 });
  await journal.update(input.id, draft => { draft.checkpoint.elapsedMs = 8000; });
  await journal.appendChunk(input.id, 'segment-one', await chunk('later-media', 1, 7500));
  assert.equal((await journal.get(input.id)).checkpoint.elapsedMs, 8000);
});

test('atomic leases exclude another tab, allow expired takeover, and reject the prior owner', async () => {
  let clock = 1000;
  const indexedDB = fakeIDB();
  const one = createRecoveryJournal({ indexedDB, ownerId: 'owner-a', now: () => clock, leaseMs: 100 });
  const two = createRecoveryJournal({ indexedDB, ownerId: 'owner-b', now: () => clock, leaseMs: 100 });
  await one.create(fixture());
  await assert.rejects(two.claim('session-one'), /another|lease/i);
  clock = 1050;
  assert.equal((await one.heartbeat('session-one')).lease.expiresAt, 1150);
  clock = 1151;
  assert.equal((await two.claim('session-one')).lease.ownerId, 'owner-b');
  await assert.rejects(one.update('session-one', draft => draft), /lease|another/i);
  await assert.rejects(one.appendChunk('session-one', 'segment-one', await chunk()), /lease|another/i);
  await assert.rejects(one.remove('session-one'), /lease|another/i);
  await two.release('session-one');
  assert.equal((await one.claim('session-one')).lease.ownerId, 'owner-a');
});

test('simultaneous claims have exactly one winner', async () => {
  let clock = 0;
  const indexedDB = fakeIDB();
  const first = createRecoveryJournal({ indexedDB, ownerId: 'first', now: () => clock, leaseMs: 10 });
  await first.create(fixture());
  clock = 11;
  const contenders = ['second', 'third'].map(ownerId => createRecoveryJournal({ indexedDB, ownerId, now: () => clock, leaseMs: 10 }));
  const results = await Promise.allSettled(contenders.map(journal => journal.claim('session-one')));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
});

test('chunk retries are idempotent, conflicting bytes and gaps are rejected', async () => {
  const journal = createRecoveryJournal({ indexedDB: fakeIDB(), ownerId: 'owner-a' });
  await journal.create(fixture());
  const first = await chunk();
  await journal.appendChunk('session-one', 'segment-one', first);
  await journal.appendChunk('session-one', 'segment-one', first);
  assert.equal((await journal.get('session-one')).totalBytes, 3);
  await assert.rejects(journal.appendChunk('session-one', 'segment-one', await chunk('different')), /conflict|different/i);
  await assert.rejects(journal.appendChunk('session-one', 'segment-one', await chunk('gap', 2)), /sequence|contiguous|gap/i);
  await assert.rejects(journal.appendChunk('session-one', 'segment-one', { ...await chunk('forged', 1), sha256: first.sha256 }), /hash|digest/i);
});

test('size limits and monotonic offsets never erase already committed chunks', async () => {
  const journal = createRecoveryJournal({ indexedDB: fakeIDB(), ownerId: 'owner-a', maxBytes: 5 });
  await journal.create(fixture());
  await journal.appendChunk('session-one', 'segment-one', await chunk('abc'));
  await assert.rejects(journal.appendChunk('session-one', 'segment-one', await chunk('def', 1, 6000)), /limit|size|capacity/i);
  await assert.rejects(journal.appendChunk('session-one', 'segment-one', await chunk('d', 1, 4900)), /offset|time|monotonic/i);
  assert.equal((await journal.getChunks('session-one', 'segment-one')).length, 1);
});

test('path scopes isolate records and explicit removal deletes only its owned journal chunks', async () => {
  const indexedDB = fakeIDB();
  const one = createRecoveryJournal({ indexedDB, scope: '/one/', ownerId: 'owner-a' });
  const other = createRecoveryJournal({ indexedDB, scope: '/other/', ownerId: 'owner-a' });
  await one.create(fixture());
  await one.create(fixture('keep-one'));
  await other.create(fixture());
  await one.appendChunk('session-one', 'segment-one', await chunk());
  await one.remove('session-one');
  assert.equal(await one.get('session-one'), null);
  assert.deepEqual(await one.getChunks('session-one', 'segment-one'), []);
  assert.equal((await one.list()).length, 1);
  assert.equal((await other.list()).length, 1);
});

test('updates reject async mutators, altered identity, and forged durable accounting', async () => {
  const journal = createRecoveryJournal({ indexedDB: fakeIDB(), ownerId: 'owner-a' });
  await journal.create(fixture());
  await assert.rejects(journal.update('session-one', async draft => draft), /synchronous/i);
  await assert.rejects(journal.update('session-one', draft => ({ ...draft, id: 'other' })), /identity|identifier/i);
  await assert.rejects(journal.update('session-one', draft => ({ ...draft, totalBytes: 50 })), /account|durable|bytes/i);
  await assert.rejects(journal.update('session-one', draft => ({ ...draft, lastDurableMs: 100000 })), /account|durable/i);
  assert.equal((await journal.get('session-one')).lastDurableMs, 0);
});

test('invalid identifiers and empty/nonmedia payloads never enter durable storage', async () => {
  const journal = createRecoveryJournal({ indexedDB: fakeIDB(), ownerId: 'owner-a' });
  for (const id of ['../escape', 'with:colon', '__proto__', '']) await assert.rejects(journal.create(fixture(id)), /invalid|identifier/i);
  await journal.create(fixture());
  await assert.rejects(journal.appendChunk('session-one', 'segment-one', { ...await chunk(), blob: new Blob([]) }), /empty|size|chunk/i);
  await assert.rejects(journal.appendChunk('session-one', 'segment-one', { ...await chunk(), mimeType: 'text/html' }), /media|type/i);
  assert.equal((await journal.get('session-one')).totalBytes, 0);
});

test('guided journals preserve playback credit and reject overlapping allowances or a different timing mode', async () => {
  const journal=createRecoveryJournal({indexedDB:fakeIDB(), ownerId:'owner-a'});
  const draft=fixture();
  draft.checkpoint.session.conditions={interviewFlow:'guided-v1'};
  draft.checkpoint.playbackMs=3000;
  await journal.create(draft);
  await assert.rejects(journal.update(draft.id,d=>{d.checkpoint.speechWaitMs=1001;}),/time/);
  await assert.rejects(journal.update(draft.id,d=>{delete d.checkpoint.session.conditions.interviewFlow;}),/timing/);
  await journal.appendChunk(draft.id,'segment-one',await chunk('saved',0,420000));
  await assert.rejects(journal.appendChunk(draft.id,'segment-one',await chunk('too late',1,450001)),/limit/);
  const stored=await journal.get(draft.id);
  assert.equal(stored.checkpoint.playbackMs,3000);
  assert.equal(stored.lastDurableMs,420000);
  assert.equal(stored.segments[0].chunkCount,1);
  const old=fixture('session-two');
  await journal.create(old);
  await assert.rejects(journal.appendChunk(old.id,'segment-one',await chunk('too late',0,300001)),/limit/);
});
