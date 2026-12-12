const FOLLOWUP='More evidence needed';
const BASES=['Listened to the recording','Read the transcript only','Recording insufficient'];
const QUESTIONS=[
  ['upper','What specifically separates Spanish 5 from Spanish 4 in an incoming student’s answer?'],
  ['honors','What would lead you to recommend honors at levels 2, 3 or 4?'],
  ['intake','Should Sol ask students about their previous Spanish classes at the start? What would you ask?'],
  ['summer','When do students receive the summer invitation, and what instructions should it contain?'],
  ['invitation','How would you revise the invitation draft below?']
];
const INVITATION='After completing your Sundial forms with your Pomfret account, open [placement link] by [date]. You will have a short conversation in Spanish. You can replay a question or say that you have not learned something yet. A Spanish teacher will review the recording alongside your previous coursework and decide your course. If you need help with access or equipment, contact [school contact].';
const escapeText=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function readFacultyExport(file,packet){
  if(!file||file.schema!=='habla-faculty-review-v1'||file.packet!==packet.version||
     !Array.isArray(file.reviews)||file.reviews.length>packet.cases.length)throw Error('Choose a review export from this packet version.');
  const ids=new Set(),records=[];
  for(const row of file.reviews){
    if(!row||ids.has(row.id)||!packet.cases.some(c=>c.id===row.id)||![...packet.courses,FOLLOWUP].includes(row.course)||
       !BASES.includes(row.basis)||typeof row.reason!=='string'||!row.reason.trim()||row.reason.length>2500||
       typeof row.more!=='string'||row.more.length>1600||typeof row.savedAt!=='string'||!Number.isFinite(Date.parse(row.savedAt))||
       (row.afterReveal!==undefined&&(typeof row.afterReveal!=='string'||row.afterReveal.length>1600)))
      throw Error('One of the saved decisions is incomplete or belongs to another packet.');
    ids.add(row.id);
    records.push({id:row.id,course:row.course,basis:row.basis,reason:row.reason,more:row.more,savedAt:row.savedAt,...(row.afterReveal?{afterReveal:row.afterReveal}:{})});
  }
  const questions={};
  for(const [key] of QUESTIONS){
    const value=file.questions?.[key]??'';
    if(typeof value!=='string'||value.length>2500)throw Error('A department answer is too long.');
    questions[key]=value;
  }
  return {records,questions};
}

export function mountFacultyReview(root,packet,{offline=false}={}){
  let active=packet.cases[0].id,questionPage=false,message='',volatile=false;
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
  const selected=()=>packet.cases.find(c=>c.id===active);
  const options=(values,current)=>'<option value="">Choose…</option>'+values.map(v=>`<option ${v===current?'selected':''}>${esc(v)}</option>`).join('');
  function judge(c){
    const draft=get('draft.'+c.id)||{};
    return `<section class="judge"><h2>Your placement</h2><p>Choose a course or request more evidence. Give a detail you heard that supports your decision.</p>
      <form id="decision"><label for="course">Course or follow-up</label><select id="course" required>${options([...packet.courses,FOLLOWUP],draft.course)}</select>
      <label for="basis">Evidence reviewed</label><select id="basis" required>${options(BASES,draft.basis)}</select>
      <label for="reason">What did the learner say that mattered?</label><textarea id="reason" rows="3" maxlength="2500" required>${esc(draft.reason)}</textarea>
      <label for="more">What else would you need to hear or see? (optional)</label><textarea id="more" rows="2" maxlength="1600">${esc(draft.more)}</textarea>
      <div class="actions"><button type="submit" class="button primary">Save first judgment and reveal comparison</button></div></form></section>`;
  }
  function reviewed(c,r){
    const cmp=c.comparison;
    return `<section class="judged"><h2>Your first judgment</h2><div class="decision-card"><span class="decision-label">Saved · locked</span><p class="decision">${esc(r.course)}</p><p>${esc(r.basis)}</p><blockquote>${esc(r.reason)}</blockquote>${r.more?`<p>Further evidence requested · ${esc(r.more)}</p>`:''}</div>
      <div class="comparison"><span class="comparison-label">Suggested by the local comparison · not a decision</span><h3>Independent local comparison</h3><p class="comparison-course">${esc(cmp.course||FOLLOWUP)}</p>
      <p>The prototype looks for familiar Spanish constructions in its offline transcription. Faculty judge accuracy, fluency and readiness for honors.</p>
      ${cmp.missing.length?`<p>The rules could not identify evidence for ${esc(cmp.missing.join(', ').toLowerCase())} in this excerpt.</p>`:''}
      ${cmp.evidence.length?`<details><summary>Inspect the recognized phrases</summary>${cmp.evidence.map(e=>`<p>Turn ${e.turn} · ${esc(e.labels.join(', '))}</p><blockquote lang="es">${esc(e.quote)}</blockquote>`).join('')}</details>`:'<p>The recognizer found too little usable language for a comparison.</p>'}</div>
      <label for="after-reveal">Reaction after seeing the comparison (optional — first judgment stays locked)</label>
      <textarea id="after-reveal" data-after-reveal="${esc(c.id)}" rows="2" maxlength="1600" placeholder="Did the comparison agree, miss something, or flag a boundary question?">${esc(r.afterReveal||'')}</textarea></section>`;
  }
  function caseView(c){
    const saved=get('saved.'+c.id);
    return `<section class="case"><h2 tabindex="-1" id="packet-heading" class="case-title">Case ${esc(c.id)}</h2><p>${esc(c.context)}</p>
      <div class="player"><span class="player-label">Interview recording · synthesized voices</span><audio controls preload="none" aria-label="Spanish interview for case ${esc(c.id)}" src="${esc(c.audio)}"></audio></div>
      <details class="transcript"><summary>Read the Spanish script</summary><ol>${c.turns.map(t=>`<li>${t.passage.map(l=>`<p lang="es"><strong>${esc(l.speaker)}</strong> · ${esc(l.text)}</p>`).join('')}<p lang="es"><strong>Sol</strong> · ${esc(t.question)}</p>${t.answer?`<p lang="es"><strong>Learner</strong> · ${esc(t.answer)}</p>`:'<p>Response unavailable in this excerpt.</p>'}</li>`).join('')}</ol></details></section>
      ${saved?reviewed(c,saved):judge(c)}`;
  }
  function show(){
    const saved=allReviews().length;
    root.innerHTML=`<div class="intro"><div><p class="eyebrow">Practice review · invented interviews</p><h1>Spanish placement review</h1><p>Pablo, listen to each invented interview and decide where you would place the learner at Pomfret. Your first judgment unlocks the prototype’s comparison.</p>
      <p class="fine">The student voices are synthesized. Use these excerpts to discuss language and course boundaries. Pronunciation and microphone quality need human recordings.</p>
      ${offline?'':'<div class="tools"><a href="/case-h-language-placement/exports/pablo-placement-review.html" download>Download packet for offline review</a><a href="/case-h-language-placement/studio">Back to the studio</a></div>'}</div>
      <p class="progress"><span class="progress-count">${saved}</span><span class="progress-of">of ${packet.cases.length}</span><span class="progress-label">first judgments saved</span></p></div>
      <nav class="case-tabs" aria-label="Review cases">${packet.cases.map(c=>`<button data-case="${c.id}" ${!questionPage&&active===c.id?'aria-current="page"':''}>Case ${c.id}${get('saved.'+c.id)?'<span class="case-saved">Saved</span>':''}</button>`).join('')}
      <button id="show-questions" ${questionPage?'aria-current="page"':''}>Department questions</button></nav>
      ${questionPage?`<section class="questions"><h2 id="packet-heading" tabindex="-1" class="case-title">Department questions</h2><p>These answers will help the team revise the interview and the summer invitation.</p>
      ${QUESTIONS.map(([key,q])=>`${key==='invitation'?`<h3>Draft summer invitation for faculty review</h3><blockquote>${esc(INVITATION)}</blockquote>`:''}<label for="q-${key}">${esc(q)}</label><textarea data-question="${key}" id="q-${key}" maxlength="2500" rows="2">${esc(get('question.'+key)||'')}</textarea>`).join('')}</section>`:caseView(selected())}
      <div class="toolbar"><h3>Review file</h3><p>Export your decisions and department notes to keep a copy or return them to the case team.</p>
      <div class="actions"><button class="button" data-export>Export my review</button><button class="button" data-import>Open a saved review</button><input type="file" accept=".json,application/json" class="fileinput" hidden></div></div>
      <p role="status" id="msg">${esc(message)}</p><p class="notice" id="storage-note">${volatile?'Browser storage is unavailable. Export your review before closing.':''}</p>`;
  }
  function say(text){message=text;const el=root.querySelector('#msg');if(el)el.textContent=text;}
  function readDraft(){return Object.fromEntries(['course','basis','reason','more'].map(k=>[k,root.querySelector('#'+k).value.trim()]));}
  function exportFile(){
    const reviews=allReviews().map(r=>({...r,localComparison:packet.cases.find(c=>c.id===r.id).comparison.course||FOLLOWUP}));
    const data={schema:'habla-faculty-review-v1',packet:packet.version,exportedAt:new Date().toISOString(),reviews,questions:questions()};
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='Spanish-placement-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);say('Review exported.');
  }
  root.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.case||b.id==='show-questions'){
      questionPage=b.id==='show-questions';if(b.dataset.case)active=b.dataset.case;
      message='';show();root.querySelector('#packet-heading')?.focus();
    }else if(b.hasAttribute('data-export'))exportFile();
    else if(b.hasAttribute('data-import'))root.querySelector('input[type=file]').click();
  });
  root.addEventListener('input',e=>{
    if(e.target.dataset.question)put('question.'+e.target.dataset.question,e.target.value);
    else if(e.target.dataset.afterReveal){
      const id=e.target.dataset.afterReveal,saved=get('saved.'+id);
      if(saved)put('saved.'+id,{...saved,afterReveal:e.target.value});
    }
    else if(e.target.closest('#decision'))put('draft.'+active,readDraft());
    if(volatile)root.querySelector('#storage-note').textContent='Browser storage is unavailable. Export your review before closing.';
  });
  root.addEventListener('submit',async e=>{
    if(e.target.id!=='decision')return;
    e.preventDefault();
    const id=active,first=readDraft();
    if(!first.reason){say('Add a specific observation before saving.');return;}
    const save=()=>{
      if(!get('saved.'+id))put('saved.'+id,{id,...first,savedAt:new Date().toISOString()});
      message='First judgment saved.';show();root.querySelector('#msg')?.scrollIntoView({block:'nearest'});
    };
    if(globalThis.navigator?.locks){try{await navigator.locks.request(prefix+'save.'+id,save);}catch{save();}}else save();
  });
  root.addEventListener('change',async e=>{
    if(e.target.type!=='file'||!e.target.files[0])return;
    try{
      const file=e.target.files[0];if(file.size>150000)throw Error('Choose a smaller review JSON file.');
      const incoming=readFacultyExport(JSON.parse(await file.text()),packet);
      for(const r of incoming.records){const old=get('saved.'+r.id);if(old&&['course','basis','reason','more','savedAt'].some(k=>old[k]!==r[k]))throw Error('A different first judgment for case '+r.id+' is already saved here.');}
      for(const [key,value] of Object.entries(incoming.questions)){const old=get('question.'+key);if(old&&value&&old!==value)throw Error('Department notes conflict with notes already saved here.');}
      for(const r of incoming.records)put('saved.'+r.id,r);
      for(const [key,value] of Object.entries(incoming.questions))if(value)put('question.'+key,value);
      message='Saved review opened.';show();
    }catch(error){say(error.message);}finally{e.target.value='';}
  });
  show();
}
