// "About you": what the student says about their Spanish before the device check.
//
// The answers are saved with the attempt as learner.studentReport, exactly as the student
// gave them. The teacher review shows them labeled "Reported by the student" and uses them
// to fill any empty coursework field, which the teacher can still change.

export const REPORT_VERSION = 1;
// Before an attempt exists, the answers live in this tab only, so a reload keeps them.
export const REPORT_DRAFT_KEY = 'pomfret-spanish-placement.about.v1';

export const YEAR_OPTIONS = Object.freeze([
  {value:'0', label:'None'},
  {value:'0.5', label:'Less than a year'},
  {value:'1', label:'1 year'},
  {value:'2', label:'2 years'},
  {value:'3', label:'3 years'},
  {value:'4', label:'4 years'},
  {value:'5', label:'5 years'},
  {value:'6', label:'6 years or more'}
]);
export const LAST_COURSE_OPTIONS = Object.freeze([
  {value:'none', label:'None'},
  {value:'Spanish 1', label:'Spanish 1'},
  {value:'Spanish 2', label:'Spanish 2'},
  {value:'Spanish 3', label:'Spanish 3'},
  {value:'Spanish 4', label:'Spanish 4'},
  {value:'Spanish 5', label:'Spanish 5'},
  {value:'other', label:'Other'}
]);
export const HOME_OPTIONS = Object.freeze([
  {value:'no', label:'No'},
  {value:'sometimes', label:'Sometimes'},
  {value:'yes', label:'Yes'}
]);
export const SCHOOL_MAX = 120;

const YEARS = new Set(YEAR_OPTIONS.map(option => Number(option.value)));
const COURSES = new Set(LAST_COURSE_OPTIONS.map(option => option.value));
const HOMES = new Set(HOME_OPTIONS.map(option => option.value));
const labelFor = (options, value) => options.find(option => option.value === String(value))?.label || '';

// Keeps a school name to plain, short, one-line text.
export function cleanSchool(value) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SCHOOL_MAX) : '';
}

// Turns form values (strings) into a report, or lists what is still missing.
// The last school is optional: a student may not know what to call it.
export function readReport({years, lastCourse, lastSchool, homeSpanish} = {}) {
  const missing = [];
  const yearValue = years === '' || years === null || years === undefined ? NaN : Number(years);
  if (!YEARS.has(yearValue)) missing.push('years');
  if (!COURSES.has(lastCourse)) missing.push('lastCourse');
  if (!HOMES.has(homeSpanish)) missing.push('homeSpanish');
  if (missing.length) return {report:null, missing};
  return {report:{version:REPORT_VERSION, years:yearValue, lastCourse, lastSchool:cleanSchool(lastSchool), homeSpanish}, missing};
}

// A saved report is used only when every field is one the form can produce.
export function validReport(report) {
  return Boolean(report) && typeof report === 'object' && !Array.isArray(report) &&
    report.version === REPORT_VERSION && YEARS.has(report.years) && COURSES.has(report.lastCourse) &&
    HOMES.has(report.homeSpanish) && typeof report.lastSchool === 'string' && report.lastSchool === cleanSchool(report.lastSchool) &&
    Object.keys(report).every(key => ['version','years','lastCourse','lastSchool','homeSpanish'].includes(key));
}

export function sameReport(a, b) {
  return validReport(a) && validReport(b) && ['years','lastCourse','lastSchool','homeSpanish'].every(key => a[key] === b[key]);
}

// No classes and no Spanish at home: the student starts in Spanish 1 and may skip the call.
export function startsInSpanish1(report) {
  return validReport(report) && report.years === 0 && report.lastCourse === 'none' && report.homeSpanish === 'no';
}

// The student's answers as label/value lines, for the teacher review and the exported report.
export function reportLines(report) {
  if (!validReport(report)) return [];
  return [
    ['Years of Spanish classes', labelFor(YEAR_OPTIONS, report.years)],
    ['Last Spanish course finished', labelFor(LAST_COURSE_OPTIONS, report.lastCourse)],
    ['Last school', report.lastSchool || 'Not given'],
    ['Speaks Spanish at home', labelFor(HOME_OPTIONS, report.homeSpanish)]
  ];
}

// Fills only the empty coursework fields from the student's report. Anything a teacher or an
// invitation already entered stays as it is.
export function courseworkFromReport(coursework = {}, report) {
  const next = {years:null, priorCourses:'', highestCourse:'', learningSetting:'', transcriptSummary:'', ...coursework};
  if (!validReport(report)) return next;
  const classes = report.years > 0 || report.lastCourse !== 'none';
  const home = report.homeSpanish !== 'no';
  if (next.years === null || next.years === undefined) next.years = report.years;
  if (!next.highestCourse && /^Spanish [1-5]$/.test(report.lastCourse)) next.highestCourse = report.lastCourse;
  if (!next.priorCourses) {
    const course = report.lastCourse === 'none' ? 'No Spanish classes' :
      report.lastCourse === 'other' ? 'Last Spanish course: other' : 'Last Spanish course finished: ' + report.lastCourse;
    next.priorCourses = course + (report.lastSchool ? ' · ' + report.lastSchool : '') + ' (reported by the student)';
  }
  if (!next.learningSetting) {
    if (classes && home) next.learningSetting = 'Classroom and home';
    else if (home) next.learningSetting = 'Home / heritage language';
    else if (classes) next.learningSetting = 'Classroom';
  }
  return next;
}
