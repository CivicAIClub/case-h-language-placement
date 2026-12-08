import test from 'node:test';
import assert from 'node:assert/strict';

test('course aliases expose one teacher choice for the honors version of Spanish 5', async () => {
  let c;
  await assert.doesNotReject(async()=>{c=await import('../src/criteria.js');});
  assert.equal(c.canonicalCourse('Spanish 5 Honors'),'Advanced Spanish Language and Culture');
  assert.equal(c.canonicalCourse('Advanced Spanish Language'),'Advanced Spanish Language and Culture');
  assert.equal(c.canonicalCourse('Spanish 3 Honors'),'Spanish 3 Honors');
  assert.equal(c.canonicalCourse('Named course elsewhere'),'Named course elsewhere');
  assert.equal(c.COURSES.filter(x=>x==='Advanced Spanish Language and Culture').length,1);
  assert.ok(!c.COURSES.includes('Spanish 5 Honors'));
});

test('criteria reference distinguishes context and unresolved honors or upper-course distinctions', async () => {
  let c;
  await assert.doesNotReject(async()=>{c=await import('../src/criteria.js');});
  assert.match(c.CASE_CRITERIA_SOURCE,/October 29, 2026/);
  for(const course of c.COURSES) {
    const row=c.PLACEMENT_CRITERIA.find(r=>r.course===course);
    assert.ok(row?.experience&&row?.language&&row?.note,course);
    if(course.includes('Honors'))assert.match(row.note,/not supplied|unresolved|not defined/i);
  }
  assert.match(c.PLACEMENT_CRITERIA.find(r=>r.course==='Spanish 5').note,/rare|4.*5|distinguish/i);
  assert.equal(c.SKILLS.find(s=>s.id==='reading').label,'Reading');
  assert.equal(c.SKILLS.find(s=>s.id==='writing').label,'Writing');
  assert.deepEqual(c.CRITERIA_FIELDS.find(f=>f.id==='subjunctive').options.map(o=>o.value),['unassessed','not-yet','some','consistent']);
});
