// Keep accepted recorder formats identical in the recovery journal and both archives.
export function validRecordingMime(value) {
  return typeof value === 'string' && value.length <= 200 && !/[\r\n]/.test(value) &&
    /^(?:video\/(?:webm|mp4|ogg)|audio\/(?:webm|mp4|ogg|wav|x-wav|mpeg))(?:[ \t]*;[ \t]*codecs=(?:[a-z0-9.,_-]+|"[a-z0-9.,_ -]+"))?$/i.test(value);
}

export function recordingExtension(mimeType) {
  if (!validRecordingMime(mimeType)) return 'bin';
  const type = mimeType.split(';')[0].trim().toLowerCase();
  if (type === 'audio/mp4') return 'm4a';
  if (type === 'audio/x-wav') return 'wav';
  if (type === 'audio/mpeg') return 'mp3';
  return type.split('/')[1];
}

// Some WebKit storage contexts accept ArrayBuffer but reject Blob writes.
// Keep both read paths so an update never strands an earlier recording.
export function storedMediaSize(row) {
  if (row?.blob instanceof Blob) return row.blob.size;
  return row?.bytes instanceof ArrayBuffer ? row.bytes.byteLength : 0;
}

export function storedMediaBlob(row) {
  if (!row) return null;
  if (row.blob instanceof Blob) return row.blob;
  if (!storedMediaSize(row) || !validRecordingMime(row.mimeType)) {
    throw new Error('The saved recording is incomplete or uses an unknown format.');
  }
  return new Blob([row.bytes], {type:row.mimeType});
}
