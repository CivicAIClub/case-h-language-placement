import { LITERATURE_COURSE, recordingClips } from './oral-review.js';
import { RUBRIC_LEVELS, SKILLS } from './criteria.js';

export function intakeView(registered) {
  return `<div class="page-heading"><div><h1>Incoming Spanish placement</h1><p>Preview the invitation an incoming learner would open after registration.</p></div></div>
    <section class="surface intake-card"><h2>Local registration preview</h2>
    <p>Incoming students use their Pomfret account to complete Sundial registration. The registration forms then send the placement activity.</p>
    <label for="intake-registration">Fictional registration status</label>
    <select id="intake-registration"><option value="pending" ${registered?'':'selected'}>Registration incomplete</option><option value="complete" ${registered?'selected':''}>Registration complete</option></select>
    <p role="status">${registered?'The invitation is available. The learner can begin the Spanish conversation.':'The invitation becomes available when the registration forms are complete.'}</p>
    <button class="button primary" data-action="start-intake" ${registered?'':'disabled'}>Open conversation invitation</button>
    <p class="fineprint">This local preview uses an invented account. It does not sign in to Pomfret, open Sundial, or send email.</p></section>`;
}

export function skillReview(session, optionList, esc) {
  const oral = SKILLS.filter(skill => !['reading','writing'].includes(skill.id));
  const options = RUBRIC_LEVELS.map((label, index) => ({value: String(index + 1), label: `${index + 1} · ${label}`}));
  return `<section class="review-section"><h3>Department rubric observations</h3>
    <p class="fineprint spaced">Use the four-point scale for evidence you heard. Leave a skill unassessed if the conversation did not demonstrate it. These observations do not calculate a placement.</p>
    <div class="skill-grid">${oral.map(skill => `<div><label>${esc(skill.label)}<select data-skill="${skill.id}" aria-describedby="cue-${skill.id}">${optionList(options,session.review.scores[skill.id]??'','Not assessed')}</select></label><p id="cue-${skill.id}" class="fineprint rubric-cue">${esc(skill.cue)}</p></div>`).join('')}</div>
    <p class="fineprint spaced">The other two rubric areas are reading and writing. They are outside this oral assessment.</p>
    ${['reading','writing'].filter(id=>Number.isInteger(session.review.scores[id])).map(id=>`<p>Earlier teacher observation · ${id}: ${session.review.scores[id]} / 4</p>`).join('')}</section>`;
}

export function offeringReview(session, proposed) {
  if (proposed !== LITERATURE_COURSE) return '';
  const year = session.review.intakeStartYear;
  return `<fieldset class="plain-fieldset"><legend>Advanced Literature availability</legend>
    <p>Pablo reported that this course was unavailable in 2026–27. Check the offering for the learner’s actual intake.</p>
    <label>Academic year starting in<input type="number" id="intake-year" min="2000" max="2200" step="1" value="${Number.isInteger(year)?year:''}" placeholder="e.g. 2027"></label>
    ${year>2026?`<label class="check-label"><input type="checkbox" id="confirm-offering" ${session.review.literatureConfirmedFor===year?'checked':''}><span>I confirmed with the department that this course is offered for ${year}–${String(year+1).slice(-2)}.</span></label>`:''}</fieldset>`;
}

export function clipReviewControls(session, selectedId, segments, esc) {
  const clip = recordingClips(session, segments).find(item => item.id === (selectedId || 'whole'));
  if (!clip) return '';
  const value = session.review.clipChecks?.[clip.key] || '';
  return `<div class="clip-verdict"><label>Faculty review of this clip
    <select data-clip-check="${esc(clip.key)}" data-session="${esc(session.id)}">
    <option value="">Awaiting review</option><option value="reviewed" ${value==='reviewed'?'selected':''}>I reviewed this clip and could hear the response</option>
    <option value="unclear" ${value==='unclear'?'selected':''}>Audio unclear · arrange a follow-up</option></select></label></div>`;
}
