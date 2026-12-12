const FOLLOWUP='More evidence needed';
const BASES=['Listened to the recording','Read the transcript only','Recording insufficient'];
const QUESTIONS=[
  ['upper','What specifically separates Spanish 5 from Spanish 4 in an incoming student’s answer?'],
  ['honors','What would lead you to recommend honors at levels 2, 3 or 4?'],
  ['intake','Should Sol ask students about their previous Spanish classes at the start? What would you ask?'],
  ['summer','When do students receive the summer invitation, and what instructions should it contain?'],
  ['invitation','What would you change in the proposed invitation and recording notice?']
];
const INVITATION='After you finish your Sundial forms, sign in with your Pomfret account and open [placement link] by [date]. You’ll have a short conversation in Spanish to help us choose your class. You can replay a question or tell us you haven’t learned something yet. Before you start, we’ll ask you to agree to audio and video recording. If your camera doesn’t work, you can use your microphone only. The Spanish teachers assigned to placement will review the recording and your previous coursework. Pomfret will keep the recording in its school Shared Drive and delete it after fall add/drop. Teachers keep the placement decision and notes. If you can’t record or have questions, contact [school contact] before you start.';
const escapeText=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const firstFields=['course','basis','reason','more'];
const hasDraft=draft=>draft&&firstFields.some(key=>draft[key]);
const sameFields=(a,b,fields)=>fields.every(key=>a[key]===b[key]);

function readDecision(row,packet,ids,draft=false){
  const blank=draft?['']:[];
  if(!row||ids.has(row.id)||!packet.cases.some(c=>c.id===row.id)||
     ![...packet.courses,FOLLOWUP,...blank].includes(row.course)||![...BASES,...blank].includes(row.basis)||
     typeof row.reason!=='string'||(!draft&&!row.reason.trim())||row.reason.length>2500||
     typeof row.more!=='string'||row.more.length>1600)
    throw Error('One of the saved decisions is incomplete or belongs to another packet.');
  ids.add(row.id);
  return {id:row.id,course:row.course,basis:row.basis,reason:row.reason,more:row.more};
}

export function readFacultyExport(file,packet){
  if(!file||file.schema!=='habla-faculty-review-v1'||file.packet!==packet.version||
     !Array.isArray(file.reviews)||file.reviews.length>packet.cases.length||
     (file.drafts!==undefined&&(!Array.isArray(file.drafts)||file.drafts.length>packet.cases.length))||
     (file.questions!==undefined&&(!file.questions||typeof file.questions!=='object'||Array.isArray(file.questions))))
    throw Error('Choose a review export from this packet version.');
  const ids=new Set(),records=[];
  for(const row of file.reviews){
    const decision=readDecision(row,packet,ids);
    if(typeof row.savedAt!=='string'||row.savedAt.length>64||!Number.isFinite(Date.parse(row.savedAt))||
       (row.afterReveal!==undefined&&(typeof row.afterReveal!=='string'||row.afterReveal.length>1600)))
      throw Error('One of the saved decisions is incomplete or belongs to another packet.');
    records.push({...decision,savedAt:row.savedAt,...(row.afterReveal!==undefined?{afterReveal:row.afterReveal}:{})});
  }
  const drafts=(file.drafts||[]).map(row=>readDecision(row,packet,ids,true)).filter(hasDraft);
  const questions={};
  for(const [key] of QUESTIONS){
    const value=file.questions?.[key]??'';
    if(typeof value!=='string'||value.length>2500)throw Error('A department answer is too long.');
    questions[key]=value;
  }
  return {records,drafts,questions};
}

export function makeFacultyExport(packet,{records,drafts,questions}){
  const reviews=records.map(r=>({...r,localComparison:packet.cases.find(c=>c.id===r.id).comparison.course||FOLLOWUP}));
  return {schema:'habla-faculty-review-v1',packet:packet.version,exportedAt:new Date().toISOString(),reviews,drafts,questions};
}

// Preflight the entire backup before changing anything. Older files do not
// include drafts or reactions, so their absence must never delete local work.
export function restorePlan(current,incoming){
  const writes=[];
  const existing=id=>current.records.find(r=>r.id===id);
  const draft=id=>current.drafts.find(r=>r.id===id);
  for(const r of incoming.records){
    const old=existing(r.id);
    if(old){
      if(!sameFields(old,r,[...firstFields,'savedAt']))throw Error('Case '+r.id+' already has a different first judgment.');
      if(r.afterReveal&&old.afterReveal!==r.afterReveal){
        if(old.afterReveal!==undefined)throw Error('Case '+r.id+' already has a different reaction.');
        writes.push(['saved.'+r.id,{...old,afterReveal:r.afterReveal}]);
      }
    }else{
      if(draft(r.id)&&!sameFields(draft(r.id),r,firstFields))throw Error('Case '+r.id+' has an unfinished draft here.');
      writes.push(['saved.'+r.id,r]);
    }
  }
  for(const r of incoming.drafts){
    if(existing(r.id))continue;
    if(!draft(r.id))writes.push(['draft.'+r.id,r]);
    else if(!sameFields(draft(r.id),r,firstFields))throw Error('Case '+r.id+' already has a different draft.');
  }
  for(const [key,value] of Object.entries(incoming.questions)){
    if(!value||current.questions[key]===value)continue;
    if(current.questions[key])throw Error('A department answer differs from the one saved here.');
    writes.push(['question.'+key,value]);
  }
  return writes;
}

export function mountFacultyReview(root,packet,{offline=false}={}){
  let active=packet.cases[0].id,page='case',message='',volatile=false,incoming=null;
  const memory=new Map(),prefix='habla.faculty.'+packet.version+'.';
  function get(key){
    if(volatile&&memory.has(key))return memory.get(key);
    try{const item=localStorage.getItem(prefix+key);if(item!==null){const value=JSON.parse(item);memory.set(key,value);return value;}}
    catch{volatile=true;}
    return memory.get(key)||null;
  }
  function put(key,value){
    memory.set(key,value);
    try{localStorage.setItem(prefix+key,JSON.stringify(value));}catch{volatile=true;}
  }
  const esc=escapeText;
  const allReviews=()=>packet.cases.map(c=>get('saved.'+c.id)).filter(Boolean);
  const questions=()=>Object.fromEntries(QUESTIONS.map(([k])=>[k,get('question.'+k)||'']));
  function snapshot(){
    const records=allReviews();
    const drafts=packet.cases.filter(c=>!records.some(r=>r.id===c.id)).map(c=>({id:c.id,...get('draft.'+c.id)})).filter(hasDraft);
    return {records,drafts,questions:questions()};
  }
  const selected=()=>packet.cases.find(c=>c.id===active);
  const options=(values,current)=>'<option value="">Choose…</option>'+values.map(v=>`<option ${v===current?'selected':''}>${esc(v)}</option>`).join('');
  function judge(c){
    const draft=get('draft.'+c.id)||{};
    return `<section><h2>Your placement</h2><p>Choose a course or ask for more evidence. Cite a specific detail from the recording or script. Your first judgment locks when you save it. You can add notes afterward.</p>
      <form id="decision"><label for="course">Course or follow-up</label><select id="course" required>${options([...packet.courses,FOLLOWUP],draft.course)}</select>
      <label for="basis">Evidence reviewed</label><select id="basis" required>${options(BASES,draft.basis)}</select>
      <label for="reason">What did the learner say that mattered?</label><textarea id="reason" rows="3" maxlength="2500" required>${esc(draft.reason)}</textarea>
      <label for="more">What else would you need to hear or see? (optional)</label><textarea id="more" rows="2" maxlength="1600">${esc(draft.more)}</textarea>
      <p id="reason-error" role="alert"></p><div class="actions"><button type="submit" class="primary">Save first judgment and reveal comparison</button></div></form></section>`;
  }
  function reviewed(c,r){
    const cmp=c.comparison;
    return `<section><h2>Your first judgment</h2><p class="decision">${esc(r.course)}</p><p>${esc(r.basis)}</p><blockquote>${esc(r.reason)}</blockquote>${r.more?`<p>Further evidence requested · ${esc(r.more)}</p>`:''}
      <div class="comparison"><h3 tabindex="-1" id="revealed">Independent local comparison</h3><p><strong>${esc(cmp.course||FOLLOWUP)}</strong></p>
      <p>The prototype looks for familiar Spanish constructions in its offline transcription. Faculty judge accuracy, fluency and readiness for honors.</p>
      ${cmp.missing.length?`<p>The rules could not identify evidence for ${esc(cmp.missing.join(', ').toLowerCase())} in this excerpt.</p>`:''}
      ${cmp.evidence.length?`<details><summary>Inspect the recognized phrases</summary>${cmp.evidence.map(e=>`<p>Turn ${e.turn} · ${esc(e.labels.join(', '))}</p><blockquote lang="es">${esc(e.quote)}</blockquote>`).join('')}</details>`:'<p>The recognizer found too little usable language for a comparison.</p>'}</div>
      <label for="after-reveal">Reaction after seeing the comparison (optional)</label>
      <textarea id="after-reveal" data-after-reveal="${esc(c.id)}" rows="2" maxlength="1600" placeholder="What did the comparison miss? Would you change your recommendation?">${esc(r.afterReveal||'')}</textarea>
      <div class="actions">${nextButton()}<button data-page="summary">Review summary</button></div></section>`;
  }
  function caseView(c){
    const saved=get('saved.'+c.id);
    return `<section><h2 tabindex="-1" id="packet-heading">Case ${esc(c.id)}</h2><p>${esc(c.context)}</p>
      <audio controls preload="none" aria-label="Spanish interview for case ${esc(c.id)}" src="${esc(c.audio)}"></audio>
      <details class="transcript"><summary>Read the Spanish script</summary><ol>${c.turns.map(t=>`<li>${t.passage.map(l=>`<p lang="es"><strong>${esc(l.speaker)}</strong> · ${esc(l.text)}</p>`).join('')}<p lang="es"><strong>Sol</strong> · ${esc(t.question)}</p>${t.answer?`<p lang="es"><strong>Learner</strong> · ${esc(t.answer)}</p>`:'<p>Response unavailable in this excerpt.</p>'}</li>`).join('')}</ol></details></section>
      ${saved?reviewed(c,saved):judge(c)}`;
  }
  function nextButton(){
    const next=packet.cases.find(c=>!get('saved.'+c.id));
    return next?`<button class="primary" data-case="${esc(next.id)}">Review case ${esc(next.id)}</button>`:'';
  }
  function judgmentNotes(r){
    return `<p class="fine">${esc(r.basis)}</p><blockquote>${esc(r.reason)}</blockquote>
      ${r.more?`<p><strong>Still needed</strong> · ${esc(r.more)}</p>`:''}
      ${r.afterReveal?`<p><strong>After comparison</strong> · ${esc(r.afterReveal)}</p>`:''}`;
  }
  function summaryCase(c,r){
    if(!r)return '';
    const other=incoming?.records.find(row=>row.id===c.id);
    return `<article class="case-summary">
      <h3>Case ${esc(c.id)}</h3>
      <div class="choices">
        <div><span>Your first judgment</span><strong>${esc(r.course)}</strong></div>
        ${incoming?`<div><span>Opened file</span><strong>${esc(other?.course||'No judgment')}</strong></div>`:''}
        <div><span>Local comparison</span><strong>${esc(c.comparison.course||'No course suggested')}</strong></div>
      </div>
      <details><summary>Reasons and follow-up</summary>
        <p>${esc(c.context)}</p>${incoming?'<h4>Your notes</h4>':''}${judgmentNotes(r)}
        ${other?`<h4>Opened file</h4>${judgmentNotes(other)}`:''}
      </details>
      <button class="revisit" data-case="${esc(c.id)}">Revisit case ${esc(c.id)}</button>
    </article>`;
  }
  function filePreview(current){
    if(!incoming)return '';
    let action;
    try{
      action=restorePlan(current,incoming).length?
        '<p>Continuing your own backup adds its judgments, drafts and notes to this browser and reveals the cases you saved.</p><button data-restore>Continue from my backup</button>':
        '<p>All saved work in this file is already here.</p>';
    }catch(error){action=`<p>${esc(error.message)} You can still compare completed cases. Nothing has changed here.</p>`;}
    return `<aside class="file-preview"><h3>Opened file · ${incoming.records.length} of ${packet.cases.length} judgments</h3>
      <p>This file is open for comparison only. You can see another reviewer’s decision after saving your own for that case. Department notes from the file appear after all six cases.</p>
      ${action}<button data-close-file>Close file</button></aside>`;
  }
  function summaryView(current){
    const {records,questions:answers}=current,complete=records.length===packet.cases.length;
    const other=complete?incoming?.questions:null;
    const notes=QUESTIONS.filter(([key])=>answers[key]||other?.[key]);
    return `<section class="summary"><h2 id="packet-heading" tabindex="-1">Review summary</h2>
      <p>${records.length} of ${packet.cases.length} fictional cases reviewed. Faculty decide placement. The local comparison can flag a range or leave a case open.</p>
      ${filePreview(current)}
      <div class="actions">${nextButton()}<button data-page="questions">Department questions</button>
        ${records.length||notes.length?'<button data-print>Print summary</button>':''}</div>
      ${records.length?packet.cases.map(c=>summaryCase(c,records.find(r=>r.id===c.id))).join(''):'<p class="empty">Save your first judgment to see that case here.</p>'}
      ${notes.length?`<h3>Department notes</h3>${notes.map(([key,q])=>`<h4>${esc(q)}</h4>${answers[key]?`<blockquote>${esc(answers[key])}</blockquote>`:''}
        ${other?.[key]?`<p class="fine">Opened file</p><blockquote>${esc(other[key])}</blockquote>`:''}`).join('')}`:''}
    </section>`;
  }
  function departmentView(){
    return `<section><h2 id="packet-heading" tabindex="-1">Department questions</h2><p>All five answers are optional. They help the team revise the interview and summer invitation.</p>
      ${QUESTIONS.map(([key,q])=>`${key==='invitation'?`<h3>Draft summer invitation for faculty review</h3><p class="fine">Proposed wording for the school pilot. Department and registration staff must review it before anyone sends it. This demo saves recordings only on the device.</p><blockquote>${esc(INVITATION)}</blockquote>`:''}<label for="q-${key}">${esc(q)}</label><textarea data-question="${key}" id="q-${key}" maxlength="2500" rows="2">${esc(get('question.'+key)||'')}</textarea>`).join('')}
      <div class="actions"><button data-page="summary">Review summary</button></div></section>`;
  }
  function storageWarning(){
    if(volatile)root.querySelector('#storage-note').textContent='Browser storage is unavailable. Export your review before closing or reloading this page.';
  }
  function show(focus){
    const current=snapshot();
    root.innerHTML=`<header><h1>Spanish placement review</h1><p>Listen to each fictional interview and decide where you would place the learner at Pomfret. The comparison appears after you save your first judgment.</p>
      <p class="fine">These voices are synthesized. Assess the language and course boundaries here. Pronunciation and microphone quality need human recordings.</p>
      ${offline?'':'<div class="tools"><a href="/exports/pablo-placement-review.html" download>Download packet for offline review</a><a href="/studio">Back to the studio</a></div>'}</header>
      <p class="progress">${current.records.length} of ${packet.cases.length} first judgments saved${current.drafts.length?' · '+current.drafts.length+' in progress':''}</p>
      <nav aria-label="Review cases">${packet.cases.map(c=>`<button data-case="${c.id}" ${page==='case'&&active===c.id?'aria-current="page"':''}>Case ${c.id}${current.records.some(r=>r.id===c.id)?' ✓':''}</button>`).join('')}
      <button data-page="questions" id="show-questions" ${page==='questions'?'aria-current="page"':''}>Department questions</button>
      <button data-page="summary" ${page==='summary'?'aria-current="page"':''}>Review summary</button></nav>
      <p class="notice" id="storage-note" role="alert"></p>
      ${page==='summary'?summaryView(current):page==='questions'?departmentView():caseView(selected())}
      <div class="toolbar"><h3>Review file</h3><p>Use fictional details only. Your work stays in this browser. Export a JSON backup to keep your judgments, unfinished drafts and notes. Opening another file lets you compare without replacing your own work.</p>
      <div class="actions"><button data-export>Export my review</button><button data-import>Open a saved review</button><input type="file" accept=".json,application/json" class="fileinput" hidden></div></div>
      <p role="status" id="msg">${esc(message)}</p>`;
    storageWarning();
    if(focus)root.querySelector(focus)?.focus();
  }
  function say(text){message=text;const el=root.querySelector('#msg');if(el)el.textContent=text;}
  function readDraft(){return Object.fromEntries(firstFields.map(k=>[k,root.querySelector('#'+k).value]));}
  function exportFile(){
    const data=makeFacultyExport(packet,snapshot());
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='Spanish-placement-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);say('Review exported.');
  }
  async function withReviewLock(write){
    // Fall back only if the browser refused the lock, never retry a failed write.
    let started=false;
    if(globalThis.navigator?.locks){
      try{return await navigator.locks.request(prefix+'review',()=>{started=true;return write();});}
      catch(error){if(started)throw error;}
    }
    return write();
  }
  root.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.case||b.dataset.page){
      page=b.dataset.page||'case';if(b.dataset.case)active=b.dataset.case;
      message='';show('#packet-heading');
    }else if(b.hasAttribute('data-export'))exportFile();
    else if(b.hasAttribute('data-import'))root.querySelector('input[type=file]').click();
    else if(b.hasAttribute('data-close-file')){
      incoming=null;message='File closed.';show('#packet-heading');
    }else if(b.hasAttribute('data-restore')){
      const source=incoming;
      await withReviewLock(()=>{
        if(!source||incoming!==source)return;
        try{
          for(const [key,value] of restorePlan(snapshot(),source))put(key,value);
          incoming=null;message='Backup restored.';
        }catch(error){message=error.message;}
        show('#packet-heading');
      });
    }else if(b.hasAttribute('data-print')){
      const closed=[...root.querySelectorAll('.summary details:not([open])')];
      closed.forEach(el=>el.open=true);
      window.addEventListener('afterprint',()=>closed.forEach(el=>el.open=false),{once:true});
      window.print();
    }
  });
  root.addEventListener('input',e=>{
    if(e.target.dataset.question)put('question.'+e.target.dataset.question,e.target.value);
    else if(e.target.dataset.afterReveal){
      const id=e.target.dataset.afterReveal,saved=get('saved.'+id);
      if(saved)put('saved.'+id,{...saved,afterReveal:e.target.value});
    }
    else if(e.target.closest('#decision')){
      put('draft.'+active,readDraft());
      root.querySelector('#reason-error').textContent='';
    }
    storageWarning();
  });
  root.addEventListener('submit',async e=>{
    if(e.target.id!=='decision')return;
    e.preventDefault();
    const id=active,first=readDraft();
    if(!first.reason.trim()){
      root.querySelector('#reason-error').textContent='Add a specific observation before saving.';
      root.querySelector('#reason').focus();return;
    }
    await withReviewLock(()=>{
      const existing=get('saved.'+id);
      if(!existing)put('saved.'+id,{id,...first,savedAt:new Date().toISOString()});
      message=existing?'A judgment for this case was already saved.':'First judgment saved.';
      show(page==='case'&&active===id?'#revealed':'#packet-heading');
    });
  });
  root.addEventListener('change',async e=>{
    if(e.target.type!=='file'||!e.target.files[0])return;
    try{
      const file=e.target.files[0];
      // Six complete reviews and five long department answers can exceed
      // 150 KB when JSON has to escape characters or encode Unicode.
      if(file.size>400000)throw Error('Choose a smaller review JSON file.');
      incoming=readFacultyExport(JSON.parse(await file.text()),packet);
      message='Saved review opened for comparison.';page='summary';show('#packet-heading');
    }catch(error){say(error instanceof SyntaxError?'Choose a valid review JSON file.':error.message);}
    finally{e.target.value='';}
  });
  show();
}
