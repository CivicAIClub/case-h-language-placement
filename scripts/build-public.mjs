import {copyFile, mkdir, readdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {FACULTY_CASES, facultyAudioPath} from '../src/faculty-cases.js';
import {LISTENING_ACTIVITIES, listeningAudioUrl, GARDEN_COMPARISON_AUDIO} from '../src/listening.js';
import {STUDENT_PROMPTS, solAudioUrl} from '../src/student-audio.js';
import {CLIP_IDS, GUIDES, guideClip} from '../src/guides/voices.js';
import {CLIP_LOUDNESS} from '../src/guides/voice-manifest.js';

const root = fileURLToPath(new URL('../', import.meta.url));
if (!process.argv[2]) throw new Error('Pass an empty directory for the public site.');
const output = path.resolve(process.argv[2]);
await mkdir(output, {recursive:true});
if ((await readdir(output)).some(name => name !== '.vercel')) throw new Error('Choose an empty deployment directory.');

// Start with the two browser entry points. Publish only their ES modules, authored audio
// and review packet. Server files, local-data, private notes and test artifacts stay out.
// Follow both `import ... from` and `export ... from`, in src/ and in src/guides/.
const modules = new Set(['src/app.js', 'src/faculty-review-entry.js', 'src/answer-processor.js']);
for (const filename of modules) {
  const source = await readFile(path.join(root, filename), 'utf8');
  for (const match of source.matchAll(/^(?:import|export)\s+[^;]*?\s+from\s+['"](\.\.?\/[^'"]+\.js)['"]/gm)) {
    const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(filename), match[1]));
    if (!/^src\/(guides\/)?[\w-]+\.js$/.test(dependency)) throw new Error('Unexpected browser dependency: ' + dependency);
    modules.add(dependency);
  }
}
// Every line each guide can say: its own recording where one exists, otherwise Sol's.
const guideLines = [...new Set(GUIDES.flatMap(guide => CLIP_IDS.map(clipId => guideClip(guide.id, clipId).url)))];
// The public site's CSP blocks fetch, so a guide can only lip sync to loudness that
// scripts/make-sol-prompts.mjs already measured. Stop rather than publish a clip without it.
const unmeasured = guideLines.filter(url => !CLIP_LOUDNESS[url]);
if (unmeasured.length) throw new Error('These guide clips have no loudness in src/guides/voice-manifest.js: ' + unmeasured.join(', '));
const media = [...new Set([
  ...['greeting', ...STUDENT_PROMPTS.keys()].map(solAudioUrl), ...guideLines,
  ...LISTENING_ACTIVITIES.map(activity => listeningAudioUrl(activity.id)),
  ...FACULTY_CASES.map(item => facultyAudioPath(item.id)), GARDEN_COMPARISON_AUDIO
])];
// The Pomfret look: shared tokens, the guides' styles, the self-hosted fonts (with their
// licences) and the favicon. Nothing is loaded from another site.
const fonts = (await readdir(path.join(root, 'assets/fonts'))).filter(name => /\.(woff2|txt)$/.test(name)).map(name => 'assets/fonts/' + name);
const files = ['pomfret.css','guides.css','student.css','styles.css','faculty-review.html','faculty-review.css',
  'exports/pablo-placement-review.html','assets/favicon.svg', ...fonts,
  ...modules, ...media.map(url => url.slice(1))];
for (const filename of files) {
  const target = path.join(output, filename);
  await mkdir(path.dirname(target), {recursive:true});
  await copyFile(path.join(root, filename), target);
}
const html = await readFile(path.join(root, 'index.html'), 'utf8');
await writeFile(path.join(output, 'index.html'), html.replace('<head>', '<head>\n  <meta name="placement-storage" content="browser">'));
const headers = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'none'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Permissions-Policy':'camera=(self), microphone=(self), geolocation=()',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'X-Robots-Tag':'noindex, nofollow'
};
const config = {framework:null, outputDirectory:'.', rewrites:[
  {source:'/studio', destination:'/index.html'},
  {source:'/faculty-review', destination:'/faculty-review.html'}
], headers:[
  {source:'/(.*)', headers:Object.entries(headers).map(([key,value])=>({key,value}))},
  {source:'/exports/pablo-placement-review.html', headers:[{key:'Content-Disposition',value:'attachment; filename="spanish-placement-review.html"'}]}
]};
await writeFile(path.join(output, 'vercel.json'), JSON.stringify(config, null, 2) + '\n');
console.log('Public site prepared with ' + modules.size + ' browser modules and ' + media.length + ' original audio clips.');
