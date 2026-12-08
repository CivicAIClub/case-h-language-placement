import { assessSession, canonicalCourse, COURSES, getDecisionIssues } from './domain.js';
import { BENCHMARK_SUITE } from './benchmarks.js';
export { BENCHMARK_SUITE } from './benchmarks.js';

const clone=value=>JSON.parse(JSON.stringify(value));
const sources=new Set(['teacher','authored-example','mixed','unassessed']);
const printable=value=>value===null?'No comparison':JSON.stringify(value);
const sameItems=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
const sessionId=caseId=>`benchmark-${BENCHMARK_SUITE.version.replace(/[^a-z0-9]+/gi,'-')}-${caseId}`;

/** A deliberate copy into the review queue; expected decisions never become actual decisions. */
export function makeBenchmarkSession(caseId) {
  const fixture=BENCHMARK_SUITE.cases.find(item=>item.id===caseId);
  if(!fixture)throw new RangeError('Choose a known benchmark case.');
  const session=clone(fixture.session);
  session.id=sessionId(fixture.id);
  session.benchmark={suiteId:BENCHMARK_SUITE.id,suiteVersion:BENCHMARK_SUITE.version,caseId:fixture.id,synthetic:true,source:fixture.source};
  session.review.placement='';
  session.review.proposedPlacement='';
  return session;
}

// The domain currently exposes readable messages. Unknown messages remain a
// failing check instead of disappearing when a decision rule is added.
function issueCode(message) {
  if(/text rehearsal/i.test(message))return 'text-rehearsal';
  if(/a saved recording is needed/i.test(message))return 'recording-required';
  if(/unavailable for 2026/i.test(message))return 'course-unavailable';
  if(/confirm the department offers/i.test(message))return 'offering-confirmation-required';
  if(/current department catalog/i.test(message))return 'invalid-course';
  if(/review prior coursework and transcript context/i.test(message))return 'context-review-required';
  if(/explain in teacher notes/i.test(message))return 'context-explanation-required';
  if(/reason for repeating a prior course|choosing a lower course/i.test(message))return 'repeat-rationale-required';
  return 'unclassified-issue';
}

function runCase(fixture,evaluator) {
  const expected=clone(fixture.expected), mismatches=[];
  const actual={comparison:null,criteriaSource:null,overallSource:null,decisionChecks:[],gapTopics:[],listeningPresentations:[],error:null};
  try {
    const analysis=evaluator(clone(fixture.session));
    if(!analysis||typeof analysis!=='object'||
      !(analysis.suggestedCourse===null||typeof analysis.suggestedCourse==='string')||
      !sources.has(analysis.criteriaSource)||!sources.has(analysis.source)||
      !Array.isArray(analysis.gaps)||analysis.gaps.some(gap=>typeof gap!=='string')) {
      throw new TypeError('Evaluator returned an incomplete assessment.');
    }
    actual.comparison=analysis.suggestedCourse;
    actual.listeningPresentations=(analysis.evidence||[]).flatMap(turn=>turn.listeningPresentation?[turn.listeningPresentation]:[]);
    actual.criteriaSource=analysis.criteriaSource;
    actual.overallSource=analysis.source;
    actual.gapTopics=['reading','writing'].filter(topic=>analysis.gaps.some(gap=>new RegExp(`\\b${topic}\\b`,'i').test(gap)));
  } catch(error) {
    actual.error=error instanceof Error?error.message:String(error);
    mismatches.push(`Evaluator failed: ${actual.error}`);
  }
  if(actual.comparison!==expected.comparison)mismatches.push(`Comparison: expected ${printable(expected.comparison)}; received ${printable(actual.comparison)}.`);
  if(expected.criteriaSource!==undefined&&actual.criteriaSource!==expected.criteriaSource)mismatches.push(`Criteria source: expected ${expected.criteriaSource}; received ${actual.criteriaSource}.`);
  if(expected.overallSource!==undefined&&actual.overallSource!==expected.overallSource)mismatches.push(`Overall source: expected ${expected.overallSource}; received ${actual.overallSource}.`);
  if(expected.listeningPresentations && JSON.stringify(expected.listeningPresentations)!==JSON.stringify(actual.listeningPresentations))mismatches.push(`Listening presentation: expected ${expected.listeningPresentations.join(', ')}; received ${actual.listeningPresentations.join(', ')||'none'}.`);
  for(const check of expected.decisionChecks||[]) {
    try {
      const messages=getDecisionIssues(clone(fixture.session),check.course), issues=messages.map(issueCode);
      actual.decisionChecks.push({course:check.course,issues,messages});
      if(!sameItems(issues,check.issues))mismatches.push(`Decision checks for ${check.course}: expected ${JSON.stringify(check.issues)}; received ${JSON.stringify(issues)}.`);
    } catch(error) {
      const message=error instanceof Error?error.message:String(error);
      actual.decisionChecks.push({course:check.course,issues:['decision-check-error'],messages:[message]});
      mismatches.push(`Decision checks for ${check.course} failed: ${message}`);
    }
  }
  for(const topic of expected.requiredGapTopics||[])if(!actual.gapTopics.includes(topic))mismatches.push(`Missing required evidence gap: ${topic}.`);
  return {id:fixture.id,title:fixture.title,tags:[...fixture.tags],source:fixture.source,expected,actual,passed:mismatches.length===0,mismatches};
}

function inputProjection(session) {
  return {
    mode:session.mode,learnerBackground:session.learner?.background,coursework:session.learner?.coursework,
    turns:Array.isArray(session.turns)?session.turns.map(turn=>({question:turn.question,translation:turn.translation,
      answer:turn.answer,kind:turn.kind,focus:turn.focus,level:turn.level,observation:turn.observation,conditions:turn.conditions,
      listening:turn.listening,listeningSupport:turn.listeningSupport})):null,
    criteria:session.review?.criteria,criteriaSources:session.review?.criteriaSources,
    noPriorExperienceConfirmed:session.review?.noPriorExperienceConfirmed,conditions:session.conditions,written:session.written||null,
    unansweredListening:session.unansweredListening||null,
    intakeStartYear:session.review?.intakeStartYear??null,literatureConfirmedFor:session.review?.literatureConfirmedFor??null
  };
}

function stableValue(value) {
  if(Array.isArray(value))return value.map(stableValue);
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stableValue(value[key])]));
  return value;
}

function changedInputs(session,fixture) {
  try {
    const actual=inputProjection(session), original=inputProjection(fixture.session);
    return Object.keys(original).filter(key=>JSON.stringify(stableValue(actual[key]))!==JSON.stringify(stableValue(original[key])));
  } catch {
    return ['unreadable-input'];
  }
}

function reviewAgreement(sessions) {
  const casesById=new Map(BENCHMARK_SUITE.cases.map(fixture=>[fixture.id,fixture]));
  const copies=new Map(), excluded=[];
  let ignoredSessions=0;
  const exclude=(session,reason)=>excluded.push({sessionId:typeof session?.id==='string'?session.id:'Unknown session',caseId:typeof session?.benchmark?.caseId==='string'?session.benchmark.caseId:null,placement:canonicalCourse(session?.review?.placement)||null,reason});
  for(const session of sessions) {
    const marker=session?.benchmark;
    if(!marker){ignoredSessions++;continue;}
    if(marker.suiteId!==BENCHMARK_SUITE.id){exclude(session,`Different benchmark suite: ${String(marker.suiteId)}.`);continue;}
    if(marker.suiteVersion!==BENCHMARK_SUITE.version){exclude(session,`Stale benchmark version ${String(marker.suiteVersion)}; current suite version is ${BENCHMARK_SUITE.version}.`);continue;}
    if(marker.synthetic!==true){exclude(session,'The copy is not explicitly marked as a synthetic benchmark.');continue;}
    if(!casesById.has(marker.caseId)){exclude(session,'Unknown benchmark case.');continue;}
    if(session.id!==sessionId(marker.caseId)){exclude(session,'Session identifier does not match an explicit benchmark copy.');continue;}
    const existing=copies.get(marker.caseId)||[];
    existing.push(session);
    copies.set(marker.caseId,existing);
  }
  let eligibleCases=0,reviewed=0,agreed=0,disagreed=0,unreviewed=0,excludedCases=0;
  const results=[];
  for(const fixture of BENCHMARK_SUITE.cases) {
    const acceptable=fixture.expected.acceptableFinalCourses||[], candidates=copies.get(fixture.id)||[];
    const recordedPlacements=[...new Set(candidates.map(candidate=>canonicalCourse(candidate.review?.placement)).filter(Boolean))];
    const changedInputFields=candidates.length===1?changedInputs(candidates[0],fixture):[];
    const row={caseId:fixture.id,title:fixture.title,status:'unreviewed',placement:recordedPlacements.length===1?recordedPlacements[0]:null,
      recordedPlacements,acceptableFinalCourses:[...acceptable],agrees:null,inputsChanged:changedInputFields.length>0,changedInputFields,note:''};
    if(acceptable.length)eligibleCases++;
    if(changedInputFields.length) {
      row.status='excluded';
      row.note=`Benchmark inputs changed (${changedInputFields.join(', ')}); this is a different scenario from the authored expectation.`;
      exclude(candidates[0],row.note);
      if(acceptable.length)excludedCases++;
      results.push(row);continue;
    }
    if(!acceptable.length) {
      row.status='not-scored';
      row.note='No authored final-course expectation is defined for this case.';
      for(const candidate of candidates)if(candidate.review?.placement)exclude(candidate,'No authored final-course expectation; this saved decision is not counted as agreement or disagreement.');
      results.push(row);continue;
    }
    if(candidates.length>1) {
      for(const candidate of candidates)exclude(candidate,'Duplicate current benchmark copies; choose one authoritative review before counting this case.');
      row.status='excluded';row.note='Duplicate copies prevent an unambiguous review.';excludedCases++;
    } else if(!candidates.length||!candidates[0].review?.placement) {
      unreviewed++;
      row.note='No saved final decision. Draft selections do not count.';
    } else {
      const session=candidates[0], course=canonicalCourse(session.review.placement);
      row.placement=course||null;
      let issues=[];
      try { issues=COURSES.includes(course)?getDecisionIssues(session,course):['The saved final decision is not a known department course.']; }
      catch { issues=['The saved review could not be checked against the decision requirements.']; }
      if(issues.length) {
        exclude(session,`Saved decision is not ready for comparison: ${issues.join(' ')}`);
        row.status='excluded';row.note=issues.join(' ');excludedCases++;
      } else {
        row.status='reviewed';row.agrees=acceptable.some(value=>canonicalCourse(value)===course);
        row.note='Compared with authored expected courses, not a Pablo-approved placement.';
        reviewed++;
        if(row.agrees)agreed++;else disagreed++;
      }
    }
    results.push(row);
  }
  return {eligibleCases,reviewed,agreed,disagreed,agreementRate:reviewed?agreed/reviewed:null,unreviewed,excludedCases,ignoredSessions,excluded,cases:results};
}

/** Pure local evaluation. The injected function changes actual results, never expectations. */
export function evaluateSuite({sessions=[],evaluator=assessSession}={}) {
  if(!Array.isArray(sessions))throw new TypeError('Evaluation sessions must be an array.');
  if(typeof evaluator!=='function')throw new TypeError('Choose a callable evaluator.');
  const cases=BENCHMARK_SUITE.cases.map(fixture=>runCase(fixture,evaluator));
  const passed=cases.filter(result=>result.passed).length;
  const tags=new Map();
  for(const fixture of BENCHMARK_SUITE.cases)for(const tag of new Set(fixture.tags))tags.set(tag,(tags.get(tag)||0)+1);
  return {
    suiteId:BENCHMARK_SUITE.id,suiteVersion:BENCHMARK_SUITE.version,evaluatorVersion:BENCHMARK_SUITE.evaluatorVersion,
    source:BENCHMARK_SUITE.source,description:BENCHMARK_SUITE.description,
    coverage:[...tags].sort(([a],[b])=>a.localeCompare(b)).map(([tag,caseCount])=>({tag,caseCount})),
    automated:{total:cases.length,passed,failed:cases.length-passed,agreementRate:cases.length?passed/cases.length:null,cases},
    humanReview:reviewAgreement(sessions),
    limitations:[
      'All benchmark inputs and expected outcomes are independently authored synthetic examples, not Pablo-approved placement decisions.',
      'Software regression agreement is not evidence of placement accuracy, assessment validity or readiness for real students.',
      'Human review agreement uses only saved decisions on current benchmark copies with an authored final-course expectation. Unreviewed, stale, ambiguous or context-blocked reviews are excluded from that denominator.',
      'Edited benchmark inputs are a new scenario and are excluded from human agreement. Review notes, context explanations, marks, skill observations, manual transcripts and final decisions may change without replacing the original scenario.',
      'Teacher-style criteria inside fixtures are authored test inputs, not observations entered by a real teacher. Saved review identity is not authenticated in this local demo.',
      'The offline speech comparison uses a limited set of recognized phrases. Reading, writing, honors and advanced readiness still need appropriate human evidence.',
      'Human disagreement with an authored expected course is a prompt for inspection, not proof that the human decision is wrong.'
    ]
  };
}

export function formatEvaluationReport(run) {
  const auto=run.automated, human=run.humanReview;
  const humanLine=human.agreementRate===null
    ?`Human review agreement: Not available (0 reviewed; ${human.unreviewed} unreviewed eligible cases).`
    :`Human review agreement: ${human.agreed} / ${human.reviewed} saved reviews (${(human.agreementRate*100).toFixed(1)}%).`;
  return [
    'Case H · Authored benchmark evaluation',
    `Suite: ${run.suiteId} · ${run.suiteVersion}`,`Evaluator version: ${run.evaluatorVersion}`,
    `Source: ${run.source}`,run.description,'',
    `Software regression agreement: ${auto.passed} / ${auto.total} cases; ${auto.failed} failed.`,humanLine,
    `Human denominator: ${human.reviewed} reviewed out of ${human.eligibleCases} eligible cases; ${human.unreviewed} unreviewed; ${human.excludedCases} eligible cases excluded.`,
    `Ordinary sessions ignored: ${human.ignoredSessions}`,'',
    'Coverage',...run.coverage.map(item=>`- ${item.tag}: ${item.caseCount} cases`),'',
    'Automated checks against independently authored expectations',
    ...auto.cases.flatMap(item=>[
      `${item.passed?'PASS':'FAIL'} · ${item.id} · ${item.title}`,
      `Expected comparison: ${printable(item.expected.comparison)}; actual: ${printable(item.actual.comparison)}`,
      `Expected criteria source: ${item.expected.criteriaSource??'Not specified'}; actual: ${item.actual.criteriaSource??'Unavailable'}`,
      `Expected overall source: ${item.expected.overallSource??'Not specified'}; actual: ${item.actual.overallSource??'Unavailable'}`,
      ...(item.expected.listeningPresentations?[`Listening presentation expected ${item.expected.listeningPresentations.join(', ')}. Observed ${item.actual.listeningPresentations.join(', ')||'none'}.`]:[]),
      ...item.actual.decisionChecks.map((check,index)=>`Decision check ${check.course}: expected ${JSON.stringify(item.expected.decisionChecks[index].issues)}; actual ${JSON.stringify(check.issues)}`),
      `Required gap topics: ${(item.expected.requiredGapTopics||[]).join(', ')||'None specified'}; actual: ${item.actual.gapTopics.join(', ')||'None'}`,
      ...item.mismatches.map(message=>`Mismatch: ${message}`),''
    ]),
    'Saved human reviews',...human.cases.map(item=>`${item.caseId}: ${item.status}; actual decision ${item.placement||(item.recordedPlacements.length?`Multiple saved choices: ${item.recordedPlacements.join(' / ')}`:'Not recorded')}; authored acceptable courses ${item.acceptableFinalCourses.join(' / ')||'Not defined'}. ${item.note}`),'',
    'Excluded saved copies',...(human.excluded.length?human.excluded.map(item=>`${item.sessionId} (${item.caseId||'Unknown case'}; saved decision ${item.placement||'Not recorded'}): ${item.reason}`):['None.']),'',
    'Limits',...run.limitations.map(limit=>`- ${limit}`)
  ].join('\n');
}
