import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { assessSession } from '../src/domain.js';
import { validateSession } from '../src/storage.js';

async function evaluation() {
  let module;
  await assert.doesNotReject(async()=>{module=await import('../src/evaluation.js');});
  return module;
}

test('benchmark copies are valid, independent sessions with blank actual decisions', async()=>{
  const {BENCHMARK_SUITE,makeBenchmarkSession}=await evaluation();
  assert.equal(BENCHMARK_SUITE.cases.length,22);
  for(const fixture of BENCHMARK_SUITE.cases) {
    const copy=makeBenchmarkSession(fixture.id);
    assert.equal(validateSession(copy),true,fixture.id);
    assert.equal(copy.review.placement,'');
    assert.equal(copy.review.proposedPlacement,'');
    assert.equal(copy.benchmark.caseId,fixture.id);
    assert.equal(copy.benchmark.suiteVersion,BENCHMARK_SUITE.version);
    assert.equal(copy.benchmark.synthetic,true);
    assert.match(copy.id,/^benchmark-1-2-0-/);
    assert.match(copy.learner.background,/synthetic|invented/i);
    assert.match(fixture.source,/authored|synthetic/i);
    copy.review.notes='Actual review notes only in this copy.';
    assert.notEqual(makeBenchmarkSession(fixture.id).review.notes,copy.review.notes);
    assert.equal(makeBenchmarkSession(fixture.id).id,copy.id);
  }
  assert.throws(()=>makeBenchmarkSession('unknown-case'),/benchmark|case/i);
});

test('independent authored expectations exercise comparisons, abstention, provenance and context', async()=>{
  const {evaluateSuite}=await evaluation();
  const run=evaluateSuite();
  assert.equal(run.automated.total,22);
  assert.equal(run.automated.passed,22);
  assert.equal(run.automated.failed,0);
  for(const [id,comparison] of [['no-experience','Spanish 1'],['years-only',null],['injected-answer',null],['spanish-2-criteria','Spanish 2'],['spanish-3-criteria','Spanish 3'],['upper-ambiguity','Spanish 4–5 review'],['partial-criteria',null],['mixed-criteria',null],['heritage-literacy-gap','Spanish 4–5 review']]) {
    const row=run.automated.cases.find(c=>c.id===id);
    assert.equal(row.expected.comparison,comparison,id);
    assert.equal(row.actual.comparison,comparison,id);
  }
  const mixed=run.automated.cases.find(c=>c.id==='teacher-over-authored');
  assert.equal(mixed.actual.criteriaSource,'teacher');
  assert.equal(mixed.actual.overallSource,'mixed');
  assert.ok(run.coverage.some(c=>c.tag==='literacy'&&c.caseCount>0));
  assert.ok(run.coverage.some(c=>c.tag==='context'&&c.caseCount>0));
});

test('an always-Spanish-5 evaluator fails against fixed expectations rather than grading itself', async()=>{
  const {BENCHMARK_SUITE,evaluateSuite}=await evaluation();
  const before=JSON.stringify(BENCHMARK_SUITE);
  const run=evaluateSuite({evaluator:s=>({...assessSession(s),suggestedCourse:'Spanish 5'})});
  assert.equal(run.automated.failed,22);
  assert.equal(run.automated.passed,0);
  assert.ok(run.automated.cases.every(c=>c.mismatches.some(m=>/comparison/i.test(m))));
  assert.equal(run.automated.cases.find(c=>c.id==='years-only').expected.comparison,null);
  assert.equal(JSON.stringify(BENCHMARK_SUITE),before);
});

test('evaluator failures and missing result fields produce inspectable failed cases', async()=>{
  const {evaluateSuite}=await evaluation();
  for(const evaluator of [()=>({}),()=>{throw new Error('Synthetic evaluator failure');}]) {
    const run=evaluateSuite({evaluator});
    assert.equal(run.automated.failed,22);
    assert.ok(run.automated.cases.every(c=>!c.passed&&c.mismatches.length>0));
  }
});

test('evaluation does not mutate fixture inputs or derive expectations from evaluator output', async()=>{
  const {BENCHMARK_SUITE,evaluateSuite}=await evaluation();
  const before=JSON.stringify(BENCHMARK_SUITE);
  const run=evaluateSuite({evaluator:s=>{
    s.review.placement='Advanced Spanish Literature and Culture';
    s.learner.name='Mutated only inside evaluator';
    return {...assessSession(s),suggestedCourse:null};
  }});
  assert.equal(run.automated.cases.find(c=>c.id==='spanish-2-criteria').expected.comparison,'Spanish 2');
  assert.equal(JSON.stringify(BENCHMARK_SUITE),before);
  assert.equal(run.humanReview.reviewed,0);
  assert.equal(run.humanReview.agreementRate,null);
});

test('zero human decisions report an empty denominator rather than perfect or failed agreement', async()=>{
  const {evaluateSuite,formatEvaluationReport}=await evaluation();
  const run=evaluateSuite();
  assert.equal(run.humanReview.reviewed,0);
  assert.equal(run.humanReview.agreed,0);
  assert.equal(run.humanReview.disagreed,0);
  assert.equal(run.humanReview.agreementRate,null);
  assert.equal(run.humanReview.unreviewed,run.humanReview.eligibleCases);
  assert.match(formatEvaluationReport(run),/Human review agreement: Not available.*0 reviewed/i);
});

test('only explicit saved benchmark decisions enter the human denominator', async()=>{
  const {makeBenchmarkSession,evaluateSuite}=await evaluation();
  const reviewed=makeBenchmarkSession('spanish-3-criteria');
  reviewed.review.placement='Spanish 3';
  const draft=makeBenchmarkSession('spanish-2-criteria');
  draft.review.proposedPlacement='Spanish 2';
  const unrelated=structuredClone(reviewed);
  delete unrelated.benchmark;
  unrelated.id='ordinary-session';
  const sessions=[reviewed,draft,unrelated], before=JSON.stringify(sessions);
  const run=evaluateSuite({sessions});
  assert.equal(run.humanReview.reviewed,1);
  assert.equal(run.humanReview.agreed,1);
  assert.equal(run.humanReview.disagreed,0);
  assert.equal(run.humanReview.agreementRate,1);
  assert.equal(run.humanReview.unreviewed,run.humanReview.eligibleCases-1);
  assert.equal(run.humanReview.ignoredSessions,1);
  assert.equal(JSON.stringify(sessions),before);
});

test('human disagreement remains separate from automated regression agreement and canonicalizes legacy aliases', async()=>{
  const {makeBenchmarkSession,evaluateSuite}=await evaluation();
  const s=makeBenchmarkSession('spanish-3-criteria');
  s.review.placement='Spanish 5 Honors';
  const run=evaluateSuite({sessions:[s]});
  assert.equal(run.automated.passed,22);
  assert.equal(run.humanReview.reviewed,1);
  assert.equal(run.humanReview.agreed,0);
  assert.equal(run.humanReview.disagreed,1);
  assert.equal(run.humanReview.agreementRate,0);
  const result=run.humanReview.cases.find(c=>c.caseId==='spanish-3-criteria');
  assert.equal(result.placement,'Advanced Spanish Language and Culture');
  assert.equal(result.agrees,false);
});

test('stale or foreign benchmark copies are excluded with reasons and cannot improve human agreement', async()=>{
  const {makeBenchmarkSession,evaluateSuite,formatEvaluationReport}=await evaluation();
  const stale=makeBenchmarkSession('spanish-2-criteria');
  stale.review.placement='Spanish 2';
  stale.benchmark.suiteVersion='0.0.1';
  const foreign=makeBenchmarkSession('spanish-3-criteria');
  foreign.review.placement='Spanish 3';
  foreign.benchmark.suiteId='a-different-suite';
  const run=evaluateSuite({sessions:[stale,foreign]});
  assert.equal(run.humanReview.reviewed,0);
  assert.equal(run.humanReview.agreementRate,null);
  assert.equal(run.humanReview.excluded.length,2);
  assert.match(run.humanReview.excluded.map(e=>e.reason).join(' '),/version/i);
  assert.match(formatEvaluationReport(run),/0\.0\.1/);
});

test('duplicate benchmark copies cannot inflate the human review denominator', async()=>{
  const {makeBenchmarkSession,evaluateSuite}=await evaluation();
  const s=makeBenchmarkSession('spanish-3-criteria');
  s.review.placement='Spanish 3';
  const run=evaluateSuite({sessions:[s,structuredClone(s)]});
  assert.equal(run.humanReview.reviewed,0);
  assert.equal(run.humanReview.agreementRate,null);
  assert.ok(run.humanReview.excluded.some(e=>/duplicate/i.test(e.reason)));
});

test('context-blocked saved decisions are excluded until the actual reviewer supplies the missing rationale', async()=>{
  const {makeBenchmarkSession,evaluateSuite}=await evaluation();
  const repeat=makeBenchmarkSession('repeat-needs-reason');
  repeat.review.placement='Spanish 3';
  const unavailable=makeBenchmarkSession('context-unavailable');
  unavailable.review.placement='Spanish 2';
  let run=evaluateSuite({sessions:[repeat,unavailable]});
  assert.equal(run.humanReview.reviewed,0);
  assert.equal(run.humanReview.excluded.length,2);
  repeat.review.context.repeatRationale='The repeated course fits the evidence in this invented example.';
  unavailable.review.notes='Prior transcript information is unavailable for this invented case.';
  run=evaluateSuite({sessions:[repeat,unavailable]});
  assert.equal(run.humanReview.reviewed,2);
  assert.equal(run.humanReview.agreed,2);
});

test('cases without authored final-course expectations are not silently treated as human failures', async()=>{
  const {makeBenchmarkSession,evaluateSuite,formatEvaluationReport}=await evaluation();
  const s=makeBenchmarkSession('years-only');
  s.review.placement='Spanish 4';
  s.review.context.status='reviewed';
  const run=evaluateSuite({sessions:[s]});
  assert.equal(run.humanReview.reviewed,0);
  assert.equal(run.humanReview.agreementRate,null);
  assert.ok(run.humanReview.excluded.some(e=>/no authored final-course expectation/i.test(e.reason)));
  assert.equal(run.humanReview.cases.find(c=>c.caseId==='years-only').placement,'Spanish 4');
  assert.match(formatEvaluationReport(run),/years-only: not-scored; actual decision Spanish 4/);
});

test('changed benchmark inputs are excluded instead of counting against the original expected scenario', async()=>{
  const {makeBenchmarkSession,evaluateSuite}=await evaluation();
  for(const change of [
    s=>{s.learner.coursework.years=9;},
    s=>{s.review.criteria.present='not-yet';},
    s=>{s.review.criteriaSources.present='authored-example';},
    s=>{s.review.noPriorExperienceConfirmed=true;},
    s=>{s.conditions.questionTextVisible=false;}
  ]) {
    const s=makeBenchmarkSession('spanish-3-criteria');
    s.review.placement='Spanish 5';
    change(s);
    const run=evaluateSuite({sessions:[s]}), row=run.humanReview.cases.find(c=>c.caseId==='spanish-3-criteria');
    assert.equal(run.humanReview.reviewed,0);
    assert.equal(run.humanReview.disagreed,0);
    assert.equal(run.humanReview.agreementRate,null);
    assert.equal(row.status,'excluded');
    assert.equal(row.inputsChanged,true);
    assert.equal(row.placement,'Spanish 5');
    assert.match(row.note,/inputs changed/i);
    assert.equal(run.automated.cases.find(c=>c.id==='spanish-3-criteria').expected.comparison,'Spanish 3');
  }
  const changedAnswer=makeBenchmarkSession('teacher-over-authored');
  changedAnswer.turns[0].answer='An edited answer is a different scenario.';
  changedAnswer.review.placement='Spanish 4';
  assert.equal(evaluateSuite({sessions:[changedAnswer]}).humanReview.reviewed,0);
});

test('allowed review actions and harmless key order do not invalidate the original benchmark inputs', async()=>{
  const {makeBenchmarkSession,evaluateSuite}=await evaluation();
  const s=makeBenchmarkSession('teacher-over-authored');
  s.review.placement='Spanish 4';
  s.review.proposedPlacement='Spanish 5';
  s.review.notes='Saved human notes.';
  s.review.context.status='unavailable';
  s.review.context.repeatRationale='A human contextual note.';
  s.review.scores.reading=3;
  s.review.marks[s.turns[0].id]='developing';
  s.turns[0].transcript='Manual transcript added by the reviewer.';
  s.learner.name='A renamed invented benchmark';
  s.learner.coursework=Object.fromEntries(Object.entries(s.learner.coursework).reverse());
  s.revision=4;
  const run=evaluateSuite({sessions:[s]}), row=run.humanReview.cases.find(c=>c.caseId==='teacher-over-authored');
  assert.equal(run.humanReview.reviewed,1);
  assert.equal(run.humanReview.agreed,1);
  assert.equal(row.inputsChanged,false);
});

test('JSON and text reports state versions, denominators, coverage and the limits of authored expectations', async()=>{
  const {BENCHMARK_SUITE,evaluateSuite,formatEvaluationReport}=await evaluation();
  const run=evaluateSuite(), report=formatEvaluationReport(run), restored=JSON.parse(JSON.stringify(run));
  assert.equal(restored.suiteVersion,BENCHMARK_SUITE.version);
  assert.equal(restored.evaluatorVersion,BENCHMARK_SUITE.evaluatorVersion);
  assert.equal(restored.automated.total,22);
  assert.ok(report.includes(BENCHMARK_SUITE.version));
  assert.ok(report.includes(BENCHMARK_SUITE.evaluatorVersion));
  assert.match(report,/22\s*\/\s*22/);
  assert.match(report,/not.*Pablo.approved|not approved by Pablo/i);
  assert.match(report,/not.*placement accuracy|not evidence of placement accuracy/i);
  assert.match(report,/Coverage/);
});

test('evaluation CLI emits text or JSON and returns a failing exit status for an injected regression', async()=>{
  const {evaluateSuite}=await evaluation();
  let cli;
  await assert.doesNotReject(async()=>{cli=await import('../scripts/evaluate.mjs');});
  const output=[];
  assert.equal(cli.runCli({args:['--json'],write:s=>output.push(s),writeError:()=>{}}),0);
  assert.equal(JSON.parse(output.join('')).automated.total,22);
  const failed=evaluateSuite({evaluator:s=>({...assessSession(s),suggestedCourse:'Spanish 5'})});
  assert.equal(cli.runCli({args:[],evaluate:()=>failed,write:()=>{},writeError:()=>{}}),1);
  assert.equal(cli.runCli({args:['--unsupported'],write:()=>{},writeError:()=>{}}),2);
  const processResult=spawnSync(process.execPath,['scripts/evaluate.mjs'],{cwd:new URL('..',import.meta.url),encoding:'utf8'});
  assert.equal(processResult.status,0,processResult.stderr);
  assert.match(processResult.stdout,/22\s*\/\s*22/);
});
