import {featureLabel} from './spoken-evidence.js';

export function spokenReview(session,comparison,esc){
  if(!comparison)return '';
  const statuses={heard:'Machine transcript',uncertain:'Uncertain transcript',quiet:'Too little audible speech',unavailable:'Recognition unavailable'};
  return `<section class="review-section"><h3>Independent spoken comparison</h3>
    <p><strong>${esc(comparison.course||'More evidence needed')}</strong></p>
    ${comparison.hold?`<p>${esc(comparison.hold)}</p>`:comparison.missing.length?`<p>The local rules could not identify evidence for ${esc(comparison.missing.join(', ').toLowerCase())}.</p>`:''}
    <p>A local recognizer and a limited set of Spanish phrase rules produced this provisional comparison. Check the recording before using it. The rules cannot judge pronunciation, overall accuracy, or honors readiness.</p>
    <details><summary>Inspect the recognized answers</summary>${session.turns.map((t,i)=>{
      if(!t.speech)return '';
      const e=comparison.evidence.find(item=>item.turn===i+1);
      return `<article><h4>Question ${i+1}</h4><p lang="es">${esc(t.question)}</p><p>${esc(statuses[t.speech.status])}</p>
        ${t.speech.text?`<p lang="es">“${esc(t.speech.text)}”</p>`:''}${e?`<p>${e.features.map(f=>esc(featureLabel(f))).join(' · ')}</p>`:''}</article>`;
    }).join('')}</details></section>`;
}
