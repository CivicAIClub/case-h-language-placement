// Round 2, thread 2: the phone call layout and the "Reported by the student" labels in the
// teacher review, with the lower-course reason rule. Fake data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAppServer} from '../server.mjs';
import {newSession, getDecisionIssues, assessSession, exportReport, reportedCoursework, COURSES, COURSEWORK_FIELDS} from '../src/domain.js';
import {STUDENT_ENTRY} from '../src/student-attempt.js';
import {createServerRepository} from '../src/server-repository.js';
import {reviewSessionWrite} from '../src/session-write.js';
import {readReport, reportLines} from '../src/student-report.js';
import {studentConversation} from '../src/student-view.js';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const attempt = () => newSession({mode:'practice', conditions:{entry:STUDENT_ENTRY, responseMode:'recording'}});
const report = extra => readReport({years:'3', lastCourse:'Spanish 3', lastSchool:'Invented Middle School', homeSpanish:'no', ...extra}).report;
const REASON = /Record a reason for repeating a prior course or choosing a lower course/;
const write = (session, previous, student = false) => reviewSessionWrite(structuredClone(session), previous && structuredClone(previous), {student, getManifest:async () => null, getWholeHash:async () => null});

// A session whose highest prior course is Spanish 3, with the context already reviewed, so the
// lower-course reason is the only coursework question left.
function placed({reported} = {}) {
  const s = attempt();
  s.learner.coursework = {years:3, priorCourses:'', highestCourse:'Spanish 3', learningSetting:'Classroom', transcriptSummary:''};
  s.review.context = {status:'reviewed', repeatRationale:''};
  if (reported) s.learner.reportedCoursework = reported;
  return s;
}

// ---- The reason rule ----

test('placing lower than a course only the student reported needs no reason', () => {
  const teacher = placed();
  assert.match(getDecisionIssues(teacher, 'Spanish 2').join(' '), REASON, 'a teacher-entered course still needs a reason');
  assert.match(getDecisionIssues(teacher, 'Spanish 3').join(' '), REASON, 'and so does repeating it');
  const student = placed({reported:['highestCourse', 'years']});
  assert.doesNotMatch(getDecisionIssues(student, 'Spanish 2').join(' '), REASON);
  assert.doesNotMatch(getDecisionIssues(student, 'Spanish 3').join(' '), REASON);
  assert.ok(!assessSession(student).contextFlags.some(flag => REASON.test(flag)), 'the review does not list it either');
  // Another field from the student does not relax the rule for a teacher-entered course.
  assert.match(getDecisionIssues(placed({reported:['years', 'priorCourses']}), 'Spanish 2').join(' '), REASON);
});

test('only a list of known field names counts as reported', () => {
  assert.deepEqual(reportedCoursework(placed({reported:['highestCourse', 'nope', 'years', 'years']})), ['years', 'highestCourse']);
  for (const bad of ['highestCourse', {highestCourse:true}, null, 7]) {
    assert.deepEqual(reportedCoursework(placed({reported:bad})), []);
    assert.match(getDecisionIssues(placed({reported:bad}), 'Spanish 2').join(' '), REASON, JSON.stringify(bad));
  }
  assert.deepEqual(COURSEWORK_FIELDS, ['years', 'priorCourses', 'highestCourse', 'learningSetting', 'transcriptSummary']);
});

test('the exported review marks the fields that came from the student', () => {
  const s = placed({reported:['years', 'highestCourse', 'priorCourses']});
  s.learner.coursework.priorCourses = 'Last Spanish course finished: Spanish 3 (reported by the student)';
  const text = exportReport(s);
  assert.match(text, /Years of study: 3 \(reported by the student\)/);
  assert.match(text, /Highest prior course: Spanish 3 \(reported by the student\)/);
  assert.match(text, /Prior courses: Last Spanish course finished: Spanish 3 \(reported by the student\)\n/, 'not marked twice');
  assert.match(text, /Learning setting: Classroom\n/, 'a teacher field is not marked');
  assert.doesNotMatch(exportReport(placed()), /\(reported by the student\)/);
});

// ---- Which fields are reported (the shared save rules) ----

test('a new attempt marks every coursework field the student filled', async () => {
  const s = attempt();
  s.learner.studentReport = report();
  s.learner.reportedCoursework = ['transcriptSummary'];   // a page cannot add its own
  const saved = await write(s, null, true);
  assert.deepEqual(saved.learner.reportedCoursework, ['years', 'priorCourses', 'highestCourse', 'learningSetting']);
  assert.equal(saved.learner.coursework.highestCourse, 'Spanish 3');
  // Nothing in a student-made attempt came from faculty, so typed coursework counts as reported too.
  const typed = attempt();
  typed.learner.coursework = {years:null, priorCourses:'', highestCourse:'Spanish 5', learningSetting:'', transcriptSummary:''};
  assert.deepEqual((await write(typed, null, true)).learner.reportedCoursework, ['highestCourse']);
  // No answers and no coursework: no list at all.
  assert.equal(Object.hasOwn((await write(attempt(), null, true)).learner, 'reportedCoursework'), false);
});

test('an invited attempt marks only the empty fields the report filled', async () => {
  const invitation = attempt();
  invitation.conditions.invited = true;
  invitation.learner.coursework = {years:null, priorCourses:'Fictional Spanish 1 and 2', highestCourse:'', learningSetting:'', transcriptSummary:''};
  const stored = await write(invitation, null);
  assert.equal(Object.hasOwn(stored.learner, 'reportedCoursework'), false, 'a faculty invitation has none');
  const linked = structuredClone(stored);
  linked.learner.studentReport = report();
  linked.learner.reportedCoursework = COURSEWORK_FIELDS;
  const saved = await write(linked, stored, true);
  assert.deepEqual(saved.learner.reportedCoursework, ['years', 'highestCourse', 'learningSetting']);
  assert.equal(saved.learner.coursework.priorCourses, 'Fictional Spanish 1 and 2');
});

test('a faculty save only takes fields off the list, and an edited field comes off', async () => {
  const s = attempt();
  s.learner.studentReport = report();
  const stored = await write(s, null, true);
  // The teacher's page drops a field when the teacher edits it.
  const edited = structuredClone(stored);
  edited.learner.coursework.highestCourse = 'Spanish 2';
  edited.learner.reportedCoursework = ['years', 'priorCourses', 'learningSetting'];
  let saved = await write(edited, stored);
  assert.deepEqual(saved.learner.reportedCoursework, ['years', 'priorCourses', 'learningSetting']);
  // A changed value comes off even if the page forgot to drop it.
  const forgot = structuredClone(saved);
  forgot.learner.coursework.years = 4;
  assert.deepEqual((await write(forgot, saved)).learner.reportedCoursework, ['priorCourses', 'learningSetting']);
  // A faculty page cannot put a field back or add one.
  const grow = structuredClone(saved);
  grow.learner.reportedCoursework = COURSEWORK_FIELDS;
  assert.deepEqual((await write(grow, saved)).learner.reportedCoursework, ['years', 'priorCourses', 'learningSetting']);
  // A page that leaves the list out keeps the unchanged fields; an empty list clears it.
  const quiet = structuredClone(saved);
  delete quiet.learner.reportedCoursework;
  assert.deepEqual((await write(quiet, saved)).learner.reportedCoursework, ['years', 'priorCourses', 'learningSetting']);
  const cleared = structuredClone(saved);
  cleared.learner.reportedCoursework = [];
  saved = await write(cleared, saved);
  assert.equal(Object.hasOwn(saved.learner, 'reportedCoursework'), false);
  // A faculty-made session never starts with a list.
  const fresh = attempt();
  fresh.learner.reportedCoursework = ['years'];
  fresh.learner.coursework.years = 2;
  assert.equal(Object.hasOwn((await write(fresh, null)).learner, 'reportedCoursework'), false);
});

test('the list survives the local service and never reaches the student page', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'placement-reported-test-'));
  const server = createAppServer({dataDir:dir});
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  t.after(async () => { await new Promise(ok => server.close(ok)); await rm(dir, {recursive:true, force:true}); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const student = createServerRepository({baseUrl:base, student:true}), staff = createServerRepository({baseUrl:base});
  const s = attempt();
  s.learner.studentReport = report({lastCourse:'Spanish 4', years:'4'});
  const own = (await student.save(s)).session;
  assert.equal(own.learner.reportedCoursework, undefined, 'the student page gets only its own answers back');
  let stored = (await staff.list())[0];
  assert.deepEqual(stored.learner.reportedCoursework, ['years', 'priorCourses', 'highestCourse', 'learningSetting']);
  // The teacher places Spanish 3, below the reported Spanish 4, with no reason: no reason needed.
  stored.review.context = {status:'reviewed', repeatRationale:''};
  assert.doesNotMatch(getDecisionIssues(stored, 'Spanish 3', {saving:true}).join(' '), REASON);
  // Once the teacher confirms Spanish 4 by editing the field, the reason is needed again.
  stored.learner.coursework.highestCourse = 'Spanish 4 Honors';
  stored.learner.reportedCoursework = stored.learner.reportedCoursework.filter(key => key !== 'highestCourse');
  await staff.save(stored);
  stored = (await staff.list())[0];
  assert.deepEqual(stored.learner.reportedCoursework, ['years', 'priorCourses', 'learningSetting']);
  assert.match(getDecisionIssues(stored, 'Spanish 3', {saving:true}).join(' '), REASON);
  // A later student save does not put the mark back.
  const later = await student.getStudentAttempt(s.id);
  later.learner.studentReport = {...later.learner.studentReport, lastCourse:'Spanish 5'};
  await student.save(later);
  assert.deepEqual((await staff.list())[0].learner.reportedCoursework, ['years', 'priorCourses', 'learningSetting']);
});

// ---- The teacher review page ----

const app = await read('src/app.js');
const slice = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
function reviewPage() {
  const code = [
    slice('const esc=', '\n'),
    slice('function optionList(', '\n'),
    slice('// reported: the fields', 'function renderOverview('),
    slice('// A teacher\'s edit makes', 'function criteriaReview(')
  ].join('\n');
  const ctx = vm.createContext({COURSES, reportLines, reportedCoursework, emptyCoursework:() => ({years:null, priorCourses:'', highestCourse:'', learningSetting:'', transcriptSummary:''})});
  vm.runInContext(code + '\nglobalThis.page={courseworkForm,contextReview,teacherEdited};', ctx);
  return ctx.page;
}
// The label text of each field whose <label> also holds the mark.
const tagged = html => [...html.matchAll(/<label>([^<]+?)<(?:(?!<\/label>)[\s\S])*?<span class="reported-tag">Reported by the student<\/span><\/label>/g)].map(m => m[1]);

test('the teacher review marks every field filled from the student, right under the field', () => {
  const {contextReview, courseworkForm} = reviewPage();
  const s = attempt();
  s.learner.studentReport = report();
  s.learner.coursework = {years:3, priorCourses:'Last Spanish course finished: Spanish 3 (reported by the student)', highestCourse:'Spanish 3', learningSetting:'Classroom', transcriptSummary:'Invented transcript note'};
  s.learner.reportedCoursework = ['years', 'priorCourses', 'highestCourse', 'learningSetting'];
  const html = contextReview(s, {contextFlags:[]});
  assert.deepEqual(tagged(html), ['Years studying Spanish', 'Highest prior course', 'Previous Spanish courses', 'Learning setting']);
  assert.match(html, /the mark goes away when you edit the field/);
  assert.match(html, /unless only the student reported that course/);
  assert.deepEqual(tagged(courseworkForm(s.learner.coursework)), [], 'no list, no marks');
  s.learner.reportedCoursework = 'years';
  assert.deepEqual(tagged(contextReview(s, {contextFlags:[]})), [], 'a broken list shows no marks');
});

test('a teacher edit takes the mark off that field only', () => {
  const {teacherEdited} = reviewPage();
  const s = {learner:{reportedCoursework:['years', 'highestCourse']}};
  let removed = 0;
  const el = {closest:() => ({querySelector:selector => selector === '.reported-tag' ? {remove:() => removed++} : null})};
  teacherEdited(s, 'highestCourse', el);
  assert.deepEqual(s.learner.reportedCoursework, ['years']);
  assert.equal(removed, 1);
  const none = {learner:{}};
  teacherEdited(none, 'years', {closest:() => null});
  assert.equal(none.learner.reportedCoursework, undefined, 'no list is not made up');
});

// ---- The phone call ----

test('the answer button and both "unfamiliar" choices are one block', () => {
  const html = studentConversation(false, 'luna');
  const block = /<div class="student-answer">([\s\S]*?)<\/div><\/div>\s*<div class="interview-foot">/.exec(html)?.[1] || '';
  for (const part of ['id="send-reply"', 'data-action="unknown"', 'data-action="not-learned"', 'id="answer-guidance"']) assert.ok(block.includes(part), part);
  assert.match(block, /class="skip-answer" role="group" aria-labelledby="skip-label"><span id="skip-label">If this is unfamiliar<\/span>/);
});

test('at 600 px and under the camera is an inset, the guide is lifted above captions and the answers dock', async () => {
  const css = (await read('student.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  const start = css.indexOf('@media (max-width:600px){');
  assert.ok(start > css.indexOf('@media (max-width:680px){'), 'the phone rules come after the 680 px rules');
  const phone = css.slice(start, css.indexOf('@media (max-width:360px){'));
  assert.match(phone, /\.call-you-tile\{position:absolute;[^}]*top:12px;right:12px;width:22%/);
  assert.match(phone, /\.call-guide\{position:absolute;inset:0/);
  assert.match(phone, /\.call-guide-tile\{flex:1 0 auto;min-height:calc\(var\(--call-tile-h\) \* \.62\)\}/, 'the guide keeps 62% of the tile, so the mouth stays clear of the captions');
  assert.doesNotMatch(phone, /\.call-captions\{[^}]*position:absolute/, 'captions never cover the guide');
  assert.match(phone, /\.student-answer\{position:fixed;[^}]*left:0;right:0;bottom:0/);
  assert.match(phone, /\.student-site:has\(\.student-answer\)\{padding-bottom:210px\}/, 'room to scroll the end of the page clear of the dock');
});

// The scroll on a new question, with fake boxes.
function scroller({gridTop, actionsBottom, dockTop = 700, fixed = true, inner = 844}) {
  const moves = [];
  const box = (top, bottom) => ({getBoundingClientRect:() => ({top, bottom})});
  const els = {'.call-grid':box(gridTop, gridTop + 260), '.student-play-actions':box(actionsBottom - 48, actionsBottom), '.student-answer':box(dockTop, inner)};
  const ctx = vm.createContext({$:selector => els[selector] || null, getComputedStyle:() => ({position:fixed ? 'fixed' : 'static'}), innerHeight:inner, window:{scrollBy:(x, y) => moves.push(y)}});
  const docked = vm.runInContext(slice('function showQuestion(', '// Puts the call') + '\nshowQuestion();', ctx);
  return docked ? moves : 'not docked';
}

test('a new question keeps the guide and Play and Read in view without a big jump', () => {
  assert.deepEqual(scroller({gridTop:209, actionsBottom:620}), [], 'everything shows: no scroll');
  assert.deepEqual(scroller({gridTop:-189, actionsBottom:300}), [-189], 'scrolled past the guide: back up to it');
  assert.deepEqual(scroller({gridTop:209, actionsBottom:690}), [22], 'Play and Read behind the dock: just far enough');
  assert.deepEqual(scroller({gridTop:40, actionsBottom:800}), [40], 'never past the top of the guide');
  assert.equal(scroller({gridTop:234, actionsBottom:879, fixed:false, inner:900}), 'not docked', 'on a laptop the page focuses the title as before');
});

// Tapping Read on a phone, with a fake page that really scrolls. Page coordinates at 320×568:
// the call grid starts at 218 and the docked answer block covers 403 to 568.
function readTap({scrollY, captionHeight, fixed = true, hidden = false}) {
  const page = {scrollY};
  const at = (top, height) => ({getBoundingClientRect:() => ({top:top - page.scrollY, bottom:top + height - page.scrollY})});
  const els = {
    '.call-grid':at(218, 105 + captionHeight),
    '#student-question-text':Object.assign(at(218 + 105, captionHeight), {hidden}),
    '.student-play-actions':at(218 + 105 + captionHeight + 150, 48),
    '.student-answer':{getBoundingClientRect:() => ({top:403, bottom:568})}
  };
  const ctx = vm.createContext({$:selector => els[selector] || null, getComputedStyle:() => ({position:fixed ? 'fixed' : 'static'}), window:{scrollBy:(x, y) => { page.scrollY += y; }}});
  vm.runInContext(slice('function showQuestion(', '// Puts the call') + slice('function showCaptions(', '\n}') + '\n}\nshowCaptions();', ctx);
  const caption = els['#student-question-text'].getBoundingClientRect();
  return {scrollY:page.scrollY, top:caption.top, bottom:caption.bottom};
}

test('tapping Read on a phone brings the captions back above the docked answer block', () => {
  const short = readTap({scrollY:300, captionHeight:64});
  assert.ok(short.top >= 0 && short.bottom <= 403, `a short question shows whole (${short.top} to ${short.bottom})`);
  assert.equal(short.scrollY, 218, 'back up to the top of the guide');
  const passage = readTap({scrollY:450, captionHeight:362});
  assert.ok(passage.top >= 0 && passage.bottom <= 403, `a long passage that still fits shows whole (${passage.top} to ${passage.bottom})`);
  assert.equal(readTap({scrollY:450, captionHeight:440}).top, 8, 'a passage too tall for the room starts at the top of the screen');
  assert.equal(readTap({scrollY:218, captionHeight:64}).scrollY, 218, 'guide, captions, Play and Read already in view: no scroll');
  assert.equal(readTap({scrollY:300, captionHeight:64, hidden:true}).scrollY, 300, 'hiding the captions leaves the page where it is');
  assert.equal(readTap({scrollY:300, captionHeight:64, fixed:false}).scrollY, 300, 'on a laptop nothing scrolls');
});
