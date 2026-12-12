// Records each guide's lines in its own macOS voice, then measures every clip's loudness
// for the lip sync. Renders to files only: nothing here plays through the speakers.
//
//   node scripts/make-sol-prompts.mjs            On a Mac: record all three guides, then measure.
//   node scripts/make-sol-prompts.mjs --timing   Anywhere with ffmpeg: only measure the clips.
//   node scripts/make-sol-prompts.mjs --list     List the Spanish voices on this Mac.
//   add --force to record a guide's clips again even if they already exist.
//
// New clips go to assets/voices/<guide>/<line>-v1.mp3. The original Sol clips in assets/
// are never changed: a guide plays them until its own clip exists. The list of recorded
// clips and their loudness is written to src/guides/voice-manifest.js.
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, rename, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {STUDENT_PROMPTS, solAudioUrl} from '../src/student-audio.js';
import {CLIP_IDS, GUIDES, ownVoiceUrl} from '../src/guides/voices.js';
import {encodeLoudness, loudnessFromSamples} from '../src/guides/timing.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = url => join(root, url.slice(1));
const args = new Set(process.argv.slice(2));
const unknown = [...args].filter(arg => !['--timing','--list','--force'].includes(arg));
if (unknown.length) stop('Unknown option: ' + unknown.join(' ') + '. Use --timing, --list or --force.');

function stop(message) {
  console.error('\n' + message + '\n');
  process.exit(1);
}

function has(command) {
  try { execFileSync('which', [command], {stdio:'ignore'}); return true; } catch { return false; }
}

// The voices installed on this Mac, from `say -v ?`.
function installedVoices() {
  const listing = execFileSync('say', ['-v', '?'], {encoding:'utf8'});
  return listing.split('\n').map(line => /^(.*?)\s+([a-z]{2,3}[_-][A-Za-z0-9]+)\s+#/.exec(line))
    .filter(Boolean).map(([, name, locale]) => ({name: name.trim(), locale}));
}

const lineText = (guide, clipId) => clipId === 'greeting' ? guide.greeting : STUDENT_PROMPTS.get(clipId);

async function record() {
  if (process.platform !== 'darwin' || !has('say')) stop('Recording the guide voices needs a Mac (it uses the macOS "say" command).\nTo measure the existing clips only, run: node scripts/make-sol-prompts.mjs --timing');
  if (!has('ffmpeg')) stop('This script needs ffmpeg to make MP3 files. Install it with: brew install ffmpeg');

  const voices = installedVoices();
  const spanish = voices.filter(voice => voice.locale.startsWith('es'));
  console.log('Spanish voices on this Mac:');
  for (const voice of spanish) console.log(`  ${voice.name} (${voice.locale})`);
  if (args.has('--list')) return false;

  const missing = GUIDES.filter(guide => !voices.some(voice => voice.name === guide.voice));
  if (missing.length) {
    stop([
      'These voices need downloading first:',
      ...missing.map(guide => `  ${guide.voice} (Spanish, for ${guide.name})`),
      '',
      'On the Mac: System Settings > Accessibility > Spoken Content > System voice > Manage Voices…',
      'Find Spanish, download each voice above, then run this script again.'
    ].join('\n'));
  }

  const temp = await mkdtemp(join(tmpdir(), 'guide-voices-'));
  try {
    for (const guide of GUIDES) {
      await mkdir(file(`/assets/voices/${guide.id}/`), {recursive:true});
      for (const clipId of CLIP_IDS) {
        const output = file(ownVoiceUrl(guide.id, clipId));
        if (existsSync(output) && !args.has('--force')) { console.log(`  kept ${guide.name} · ${clipId} (already recorded)`); continue; }
        const source = join(temp, `${guide.id}-${clipId}.aiff`);
        execFileSync('say', ['-v', guide.voice, '-r', '165', '-o', source, lineText(guide, clipId)]);
        if ((await stat(source)).size < 8192) stop(`The voice ${guide.voice} did not produce speech for ${clipId}. Check that it finished downloading.`);
        execFileSync('ffmpeg', ['-nostdin','-loglevel','error','-y','-i',source,'-af','loudnorm=I=-17:TP=-2:LRA=7','-ar','24000','-ac','1','-b:a','64k','-f','mp3',output + '.tmp']);
        execFileSync('ffmpeg', ['-nostdin','-loglevel','error','-i',output + '.tmp','-f','null','-']);
        await rename(output + '.tmp', output);
        console.log(`  recorded ${guide.name} · ${clipId}`);
      }
    }
  } finally { await rm(temp, {recursive:true, force:true}); }
  return true;
}

// Loudness every 10 ms for one clip, decoded with ffmpeg the same way the browser would.
function measure(url) {
  const pcm = execFileSync('ffmpeg', ['-nostdin','-loglevel','error','-i',file(url),'-ac','1','-ar','16000','-f','f32le','-'], {maxBuffer: 64 * 1024 * 1024});
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 4));
  return encodeLoudness(loudnessFromSamples(samples, 16000));
}

async function writeManifest() {
  if (!has('ffmpeg')) stop('Measuring the clips needs ffmpeg. Install it (on a Mac: brew install ffmpeg) and run this again.');
  const own = {}, loudness = {};
  for (const clipId of CLIP_IDS) loudness[solAudioUrl(clipId)] = measure(solAudioUrl(clipId));
  for (const guide of GUIDES) {
    own[guide.id] = CLIP_IDS.filter(clipId => existsSync(file(ownVoiceUrl(guide.id, clipId))));
    for (const clipId of own[guide.id]) loudness[ownVoiceUrl(guide.id, clipId)] = measure(ownVoiceUrl(guide.id, clipId));
  }
  const lines = [
    '// Written by scripts/make-sol-prompts.mjs. Do not edit by hand.',
    '// OWN_VOICE_CLIPS: the lines recorded in each guide\'s own voice, in assets/voices/<guide>/.',
    '// CLIP_LOUDNESS: each clip\'s loudness every 10 ms, one character per step (0 is silent, z is loudest).',
    `export const OWN_VOICE_CLIPS = ${JSON.stringify(own)};`,
    'export const CLIP_LOUDNESS = {',
    ...Object.entries(loudness).map(([url, levels]) => `  ${JSON.stringify(url)}: ${JSON.stringify(levels)},`),
    '};',
    ''
  ];
  await writeFile(join(root, 'src/guides/voice-manifest.js'), lines.join('\n'));
  const counts = GUIDES.map(guide => `${guide.name} ${own[guide.id].length}/${CLIP_IDS.length}`).join(', ');
  console.log(`Measured ${Object.keys(loudness).length} clips. Own-voice lines: ${counts}.`);
}

if (args.has('--timing')) await writeManifest();
else if (await record()) await writeManifest();
