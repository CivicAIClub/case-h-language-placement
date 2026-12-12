import test from 'node:test';
import assert from 'node:assert/strict';
import {storedMediaBlob, storedMediaSize} from '../src/recording-format.js';

test('browser clips retain their exact bytes and content type after an IndexedDB clone', async () => {
  for (const mimeType of ['audio/mp4','audio/webm;codecs=opus','video/webm;codecs=vp8,opus']) {
    const bytes = Uint8Array.of(0,1,2,255,128).buffer;
    const row = structuredClone({mimeType, bytes});
    const blob = storedMediaBlob(row);
    assert.equal(storedMediaSize(row),bytes.byteLength);
    assert.equal(blob.type,mimeType);
    assert.deepEqual(await blob.arrayBuffer(),bytes);
  }
});

test('recordings and unfinished chunks saved as Blobs before the update remain readable', () => {
  const blob = new Blob(['example'],{type:'audio/ogg'});
  assert.equal(storedMediaBlob({blob}),blob);
  assert.equal(storedMediaSize({blob}),blob.size);
});

test('malformed clip bytes cannot become an apparently playable archive', () => {
  assert.equal(storedMediaBlob(undefined),null);
  for (const row of [{bytes:new ArrayBuffer(0), mimeType:'audio/mp4'}, {bytes:'text', mimeType:'audio/mp4'},
      {bytes:new ArrayBuffer(2),mimeType:'text/html'}]) {
    assert.throws(()=>storedMediaBlob(row),/incomplete/);
  }
});
