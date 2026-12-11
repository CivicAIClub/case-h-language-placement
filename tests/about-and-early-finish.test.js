// Task 4: "About you" before the device check, and the kind early finish after two
// "unfamiliar" answers in a row. Fake data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAppServer} from '../server.mjs';
import {newSession, respond, finishSession, assessSession, exportReport, earlyFinishNote, unfamiliarRun} from '../src/domain.js';
import {STUDENT_ENTRY, studentSnapshot} from '../src/student-attempt.js';
import {createServerRepository} from '../src/server-repository.js';
import {validateSession} from '../src/storage.js';
import {readReport, validReport, startsInSpanish1, courseworkFromReport, reportLines, cleanSchool, SCHOOL_MAX} from '../src/student-report.js';
import {studentAbout, studentProgress, studentComplete} from '../src/student-view.js';

const attempt = () => newSession({mode:'practice', conditions:{entry:STUDENT_ENTRY, responseMode:'recording'}});
const form = extra => ({years:'2', lastCourse:'Spanish 2', lastSchool:'Invented Middle School', homeSpanish:'sometimes', ...extra});
const icon = name => `<i data-icon="${name}"></i>`;

async function site(t) {
  const dir = await mkdtemp(join(tmpdir(), 'placement-about-test-'));
  const server = createAppServer({dataDir:dir});
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  t.after(async () => { await new Promise(ok => server.close(ok)); await rm(dir, {recursive:true, force:true}); });
  const base = 'http://127.0.0.1:' + server.address().port;
  return {base, student:createServerRepository({baseUrl:base, student:true}), staff:createServerRepository({baseUrl:base})};
}

// ---- About you ----

test('About you turns form values into a report and names what is missing', () => {
  const {report, missing} = readReport(form());
  assert.deepEqual(missing, []);
  assert.deepEqual(report, {version:1, years:2, lastCourse:'Spanish 2', lastSchool:'Invented Middle School', homeSpanish:'sometimes'});
  assert.ok(validReport(report));
  assert.deepEqual(readReport({}).missing, ['years', 'lastCourse', 'homeSpanish']);
  assert.deepEqual(readReport(form({years:''})).missing, ['years']);
  assert.deepEqual(readReport(form({years:'7'})).missing, ['years'], 'only the listed choices count');
  assert.deepEqual(readReport(form({lastCourse:'Spanish 6'})).missing, ['lastCourse']);
  assert.deepEqual(readReport(form({homeSpanish:'often'})).missing, ['homeSpanish']);
  assert.equal(readReport(form({lastSchool:undefined})).report.lastSchool, '', 'the school is optional');
});

test('a school name is kept to one short plain line', () => {
  assert.equal(cleanSchool('  Invented\nSchool\t  of  Trees '), 'Invented School of Trees');
  assert.equal(cleanSchool('x'.repeat(500)).length, SCHOOL_MAX);
  assert.equal(cleanSchool(42), '');
  assert.equal(readReport(form({lastSchool:'<img src=x onerror=alert(1)>'})).report.lastSchool, '<img src=x onerror=alert(1)>', 'kept as text; every view escapes it');
});

test('only a report the form could make is valid', () => {
  const {report} = readReport(form());
  assert.equal(validReport({...report, extra:true}), false);
  assert.equal(validReport({...report, version:2}), false);
  assert.equal(validReport({...report, years:'2'}), false);
  assert.equal(validReport({...report, lastSchool:' padded '}), false);
  assert.equal(validReport([report]), false);
  assert.equal(validReport(null), false);
});

test('no classes and no Spanish at home is the only report that starts in Spanish 1', () => {
  const none = readReport({years:'0', lastCourse:'none', homeSpanish:'no'}).report;
  assert.equal(startsInSpanish1(none), true);
  assert.equal(startsInSpanish1({...none, homeSpanish:'sometimes'}), false);
  assert.equal(startsInSpanish1({...none, years:0.5}), false);
  assert.equal(startsInSpanish1({...none, lastCourse:'other'}), false);
  assert.equal(startsInSpanish1(null), false);
});

test('the report fills only empty coursework fields', () => {
  const report = readReport(form()).report;
  const filled = courseworkFromReport({years:null, priorCourses:'', highestCourse:'', learningSetting:'', transcriptSummary:''}, report);
  assert.equal(filled.years, 2);
  assert.equal(filled.highestCourse, 'Spanish 2');
  assert.equal(filled.learningSetting, 'Classroom and home');
  assert.match(filled.priorCourses, /Spanish 2 · Invented Middle School \(reported by the student\)/);
  const faculty = courseworkFromReport({years:3, priorCourses:'Fictional Spanish 1–3', highestCourse:'Spanish 3', learningSetting:'Classroom', transcriptSummary:'Invented'}, report);
  assert.deepEqual(faculty, {years:3, priorCourses:'Fictional Spanish 1–3', highestCourse:'Spanish 3', learningSetting:'Classroom', transcriptSummary:'Invented'});
  const home = courseworkFromReport({}, readReport({years:'0', lastCourse:'none', homeSpanish:'yes'}).report);
  assert.equal(home.learningSetting, 'Home / heritage language');
  assert.equal(home.highestCourse, '');
  assert.equal(courseworkFromReport({}, readReport({years:'0', lastCourse:'none', homeSpanish:'no'}).report).learningSetting, '');
  assert.deepEqual(courseworkFromReport({years:1}, {bad:true}).years, 1);
});

test('the report reads as labeled lines for the teacher and the exported review', () => {
  const report = readReport(form({lastSchool:''})).report;
  assert.deepEqual(reportLines(report), [
    ['Years of Spanish classes', '2 years'], ['Last Spanish course finished', 'Spanish 2'],
    ['Last school', 'Not given'], ['Speaks Spanish at home', 'Sometimes']]);
  const s = attempt();
  s.learner.studentReport = report;
  assert.match(exportReport(s), /Reported by the student\nYears of Spanish classes: 2 years/);
  assert.deepEqual(reportLines(undefined), []);
});

test('About you is a step between the welcome and the device check', () => {
  const steps = studentProgress('about', icon);
  assert.match(steps, /aria-current="step"[^]*About you/);
  assert.match(studentProgress('setup', icon), /About you/);
  const view = studentAbout(icon, {draft:{years:'1', homeSpanish:'yes', lastSchool:'"><b>x'}});
  assert.doesNotMatch(view, /<form/, 'Enter in the school box must not submit the page');
  assert.match(view, /<option value="1" selected>1 year/);
  assert.match(view, /value="yes" checked/);
  assert.match(view, /value="&quot;&gt;&lt;b&gt;x"/);
  const errors = studentAbout(icon, {missing:['lastCourse']});
  assert.match(errors, /id="about-course"[^>]*aria-invalid="true"/);
  assert.match(errors, /Choose the last Spanish course you finished/);
  const note = studentAbout(icon, {note:true});
  assert.match(note, /You’ll start in Spanish 1/);
  assert.match(note, /data-action="about-anyway"[^>]*>Have the conversation anyway/);
});

test('the report is saved with a new attempt and fills its coursework for the teacher', async t => {
  const {student, staff} = await site(t);
  const s = attempt();
  s.learner.studentReport = readReport(form()).report;
  const saved = (await student.save(s)).session;
  assert.deepEqual(saved.learner.studentReport, s.learner.studentReport, 'the student sees their own answers');
  assert.equal(saved.learner.coursework.priorCourses, '', 'faculty coursework never goes back to the student page');
  const stored = (await staff.list())[0];
  assert.equal(stored.learner.coursework.highestCourse, 'Spanish 2');
  assert.equal(stored.learner.coursework.years, 2);
  // The teacher edits the coursework; a later student save keeps the teacher's change.
  stored.learner.coursework.highestCourse = 'Spanish 1';
  await staff.save(stored);
  const own = await student.getStudentAttempt(s.id);
  own.learner.studentReport = {...own.learner.studentReport, years:5};
  await student.save(respond(own, {kind:'recorded', atMs:1000}));
  const after = (await staff.list())[0];
  assert.equal(after.learner.coursework.highestCourse, 'Spanish 1');
  assert.equal(after.learner.studentReport.years, 2, 'the student cannot rewrite the report after it is saved');
});

test('an invited attempt takes the report once and keeps the faculty coursework', async t => {
  const {student, staff} = await site(t);
  const invitation = attempt();
  invitation.conditions.invited = true;
  invitation.learner.coursework.priorCourses = 'Fictional Spanish 1 and 2';
  await staff.save(invitation);
  const linked = await student.getStudentAttempt(invitation.id);
  linked.learner.studentReport = readReport(form({years:'3', lastCourse:'Spanish 3'})).report;
  linked.conditions.studentStarted = true;
  await student.save(linked);
  const stored = (await staff.list())[0];
  assert.equal(stored.learner.studentReport.lastCourse, 'Spanish 3');
  assert.equal(stored.learner.coursework.priorCourses, 'Fictional Spanish 1 and 2', 'faculty wording stays');
  assert.equal(stored.learner.coursework.highestCourse, 'Spanish 3', 'an empty field is filled');
});

test('a tampered report is refused', async t => {
  const {base, student} = await site(t);
  const s = attempt();
  s.learner.studentReport = {...readReport(form()).report, years:99};
  assert.equal(validateSession(s), false);
  await assert.rejects(student.save(s), /Invalid session/);
  // The service refuses it too, when a page skips the check.
  const response = await fetch(`${base}/api/student-attempts/${s.id}`, {method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify(s)});
  assert.equal(response.status, 400);
});

// ---- Kind early finish ----

test('two unfamiliar answers in a row end the conversation and say where', () => {
  for (const pair of [['unknown','unknown'], ['not-learned','unknown'], ['unknown','not-learned']]) {
    let s = attempt();
    s = respond(s, {kind:'recorded', atMs:5000});
    s = respond(s, {kind:pair[0], atMs:9000});
    assert.equal(s.complete, false, 'one unfamiliar answer is not enough');
    s = respond(s, {kind:pair[1], atMs:12000});
    assert.equal(s.complete, true);
    assert.equal(s.currentPrompt, null);
    assert.equal(s.reason, 'finished', 'a planned ending, not an interruption');
    assert.deepEqual(s.earlyFinish.questions, [2, 3]);
    assert.deepEqual(s.earlyFinish.promptIds, [s.turns[1].promptId, s.turns[2].promptId]);
    assert.ok(validateSession(s));
  }
});

test('unfamiliar answers that are not in a row keep the conversation going', () => {
  let s = attempt();
  s = respond(s, {kind:'unknown'});
  s = respond(s, {kind:'recorded'});
  s = respond(s, {kind:'not-learned'});
  assert.equal(s.complete, false);
  assert.equal(s.earlyFinish, undefined);
  assert.equal(unfamiliarRun([{kind:'recorded'}, {kind:'unknown'}]), null);
  assert.equal(unfamiliarRun([]), null);
});

test('a student who cannot answer the past-tense questions is not asked the harder ones', () => {
  let s = attempt();
  s = respond(s, {kind:'recorded'});
  while (!s.complete) s = respond(s, {kind:'not-learned'});
  assert.equal(s.turns.length, 3);
  const asked = s.turns.map(turn => turn.promptId);
  assert.ok(!asked.some(id => ['opinion', 'opinion-support', 'hypothesis', 'interpretation', 'listen-viewpoints'].includes(id)), asked.join(', '));
});

test('the teacher record says the conversation ended early and at which questions', () => {
  let s = attempt();
  s = respond(s, {kind:'recorded'});
  s = respond(s, {kind:'unknown'});
  s = respond(s, {kind:'not-learned'});
  const note = earlyFinishNote(s);
  assert.match(note, /ended early/);
  assert.match(note, /questions 2 and 3/);
  assert.ok(assessSession(s).gaps.includes(note));
  assert.match(exportReport(s), /ended early: the student said questions 2 and 3/);
  assert.equal(earlyFinishNote(attempt()), '');
  // The student page keeps the record so a later save doesn't drop it.
  assert.deepEqual(studentSnapshot(s).earlyFinish, s.earlyFinish);
  // Pressing Finish after the early finish keeps the record and the reason.
  const finished = finishSession(s, 'ended');
  assert.deepEqual(finished.earlyFinish, s.earlyFinish);
  assert.equal(finished.reason, 'finished');
});

test('an early-finish record must point at two questions in a row of a finished conversation', () => {
  let s = attempt();
  s = respond(s, {kind:'unknown'});
  s = respond(s, {kind:'unknown'});
  assert.ok(validateSession(s));
  assert.equal(validateSession({...s, complete:false}), false);
  assert.equal(validateSession({...s, earlyFinish:{...s.earlyFinish, questions:[1, 3]}}), false);
  assert.equal(validateSession({...s, earlyFinish:{...s.earlyFinish, questions:[5, 6]}}), false);
  assert.equal(validateSession({...s, earlyFinish:{...s.earlyFinish, note:'<b>'}}), false);
  assert.equal(validateSession({...s, earlyFinish:{...s.earlyFinish, reason:'other'}}), false);
});

test('the finish screen thanks a student who finished early', () => {
  let s = attempt();
  s = respond(s, {kind:'unknown'});
  s = respond(s, {kind:'unknown'});
  s.hasRecording = true; s.recordingPersistent = true;
  s.turns[0].kind = 'unknown';
  const state = {current:s, publicDemo:false, invitationId:null};
  const html = studentComplete(state, icon, true, false, 'luna');
  assert.match(html, /You told Luna that two questions in a row were new to you/);
  delete s.earlyFinish;
  assert.doesNotMatch(studentComplete(state, icon, true, false, 'luna'), /two questions in a row/);
});
