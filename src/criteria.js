// Paraphrased qualitative guidance. These are not calibrated scoring cutoffs.
export const CASE_CRITERIA_SOURCE = 'Pablo Montoro Alonso · email of October 29, 2026 · qualitative placement guidance';

export const COURSES = [
  'Spanish 1', 'Spanish 2', 'Spanish 2 Honors', 'Spanish 3', 'Spanish 3 Honors',
  'Spanish 4', 'Spanish 4 Honors', 'Spanish 5',
  'Advanced Spanish Language and Culture', 'Advanced Spanish Literature and Culture'
];

export function canonicalCourse(value) {
  if (typeof value !== 'string') return '';
  const course = value.trim();
  const aliases = {
    'Spanish 5 Honors': 'Advanced Spanish Language and Culture',
    'Advanced Spanish Language': 'Advanced Spanish Language and Culture',
    'Advanced Spanish Literature': 'Advanced Spanish Literature and Culture'
  };
  return Object.hasOwn(aliases, course) ? aliases[course] : course;
}

const options = entries => entries.map(([value, label]) => ({ value, label }));
const common = [['unassessed', 'Not assessed'], ['not-yet', 'Not yet demonstrated']];
export const CRITERIA_FIELDS = [
  { id: 'present', label: 'Present tense', options: options([...common, ['basic', 'Basic knowledge'], ['comfortable', 'Comfortable use']]) },
  { id: 'past', label: 'Past tense', options: options([...common, ['basic', 'Basic familiarity'], ['good', 'Good control']]) },
  { id: 'future', label: 'Future tense', options: options([...common, ['basic', 'Basic familiarity'], ['good', 'Good control']]) },
  { id: 'subjunctive', label: 'Subjunctive', options: options([...common, ['some', 'Some use'], ['consistent', 'Relatively few mistakes']]) }
];

export const SKILLS = [
  { id: 'speaking', label: 'Speaking', cue: 'Could you follow the idea, its details and the connections between them?' },
  { id: 'listening', label: 'Listening', cue: 'Which main idea, detail or change of plan did the learner understand? For two viewpoints, listen for intent, tone and a supporting detail. Check whether the passage text was shown.' },
  { id: 'reading', label: 'Reading' }, { id: 'writing', label: 'Writing' },
  { id: 'grammar', label: 'Grammar', cue: 'Which structures carried the intended meaning as the topic or time frame changed?' },
  { id: 'vocabulary', label: 'Vocabulary', cue: 'Did the learner choose words that fit the topic and explain an unfamiliar word when needed?' },
  { id: 'content', label: 'Content', cue: 'Did the learner develop an idea with a detail, connection, comparison or reason?' }
];

// Original short labels for the department's four-point classroom rubric scale.
export const RUBRIC_LEVELS = ['Needs ongoing help', 'Building independence', 'Uses the skill independently', 'Goes beyond the task'];

const honorsNote = 'Specific honors distinctions were not supplied; a teacher must review the relevant syllabus and readiness.';
const contextNote = 'Review prior courses and transcript context; years alone do not determine placement.';
export const PLACEMENT_CRITERIA = [
  { course: 'Spanish 1', experience: 'No previous experience', language: 'No language-score threshold was supplied.', note: 'A teacher confirms the experience context. Missing answers do not establish no experience.' },
  { course: 'Spanish 2', experience: 'Usually 1–2 years', language: 'Present-tense knowledge; basic familiarity with past and future.', note: contextNote },
  { course: 'Spanish 2 Honors', experience: 'Review the Spanish 2 context', language: 'Spanish 2 guidance is a reference, not an honors threshold.', note: honorsNote },
  { course: 'Spanish 3', experience: 'Usually 2–3 years', language: 'Comfortable present; good past and future; some subjunctive.', note: contextNote },
  { course: 'Spanish 3 Honors', experience: 'Review the Spanish 3 context', language: 'Spanish 3 guidance is a reference, not an honors threshold.', note: honorsNote },
  { course: 'Spanish 4', experience: 'Usually 3–4 years', language: 'Comfortable present; good past and future; relatively few subjunctive mistakes. Senderos 4 consolidates present subjunctive (noun, adjective and adverbial clauses) and targets ACTFL Intermediate-High / Advanced-Low.', note: 'The supplied language descriptions do not distinguish Spanish 4 from Spanish 5 sufficiently for an automatic choice.' },
  { course: 'Spanish 4 Honors', experience: 'Review the Spanish 4 context', language: 'Regular and honors share Senderos 4. Honors weights writing (20% vs 15%) and content (10% vs 5%) higher in class.', note: honorsNote },
  { course: 'Spanish 5', experience: 'Usually 4+ years', language: 'Targets ACTFL Advanced-Mid across five cultural, artistic and literary PBL modules (Content 20%, Grammar 10%). Review how the learner interprets, compares and argues an idea as well as tense control.', note: 'Incoming placement is rare. The syllabus supplies classroom context. The department has yet to specify the placement distinction between Spanish 4 and 5.' },
  { course: 'Advanced Spanish Language and Culture', experience: 'Honors version of Spanish 5', language: 'Uses Senderos 5 (past and perfect subjunctive, simple and compound si clauses, passive voice, literary analysis). A separate, validated advanced-language threshold was not supplied.', note: 'Pablo identifies this as the honors version of Spanish 5; the former Spanish 5 Honors label is an alias, not another course.' },
  { course: 'Advanced Spanish Literature and Culture', experience: 'Rare incoming placement; department review', language: 'Literary interpretation, close reading and writing need evidence beyond an oral conversation.', note: 'Pablo reported this course was not offered in 2026–27. Confirm availability for a later intake. Home-language background alone does not establish readiness.' }
];
