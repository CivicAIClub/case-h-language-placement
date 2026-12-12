import test from 'node:test';
import assert from 'node:assert/strict';
import {makeFacultyPacket} from '../src/faculty-packet.js';
import {makeFacultyExport, mountFacultyReview, readFacultyExport, restorePlan} from '../src/faculty-review.js';

const packet=makeFacultyPacket();
const state=(records=[],drafts=[],questions={})=>({records,drafts,questions});
const first={id:'A',course:'Spanish 3',basis:'Read the transcript only',reason:'A sequence of events.',more:'Ask about a second event.',savedAt:'2026-12-08T15:20:30Z'};
const draft={id:'B',course:'',basis:'Read the transcript only',reason:' A partial observation. ',more:''};
const roundTrip=current=>readFacultyExport(JSON.parse(JSON.stringify(makeFacultyExport(packet,current))),packet);

test('a partial backup keeps drafts, first judgments and optional feedback separate',()=>{
  const saved={...first,afterReveal:'The comparison missed a tense.'};
  const original=state([saved],[draft],{upper:'Explain a change of plans.'});
  const data=makeFacultyExport(packet,original);
  assert.equal(data.reviews.length,1);
  assert.equal(data.reviews[0].localComparison,packet.cases[0].comparison.course);
  assert.equal(data.drafts[0].localComparison,undefined);
  assert.doesNotMatch(JSON.stringify(data),/data:audio|faculty-case-|Spanish 4–5 review/);
  const incoming=roundTrip(original);
  assert.deepEqual(restorePlan(state(),incoming),[
    ['saved.A',saved],['draft.B',draft],['question.upper',original.questions.upper]
  ]);
  assert.deepEqual(restorePlan(original,incoming),[]);
});

test('older compatible files never erase or replace newer notes or resurrect completed drafts',()=>{
  const current=state([{...first,afterReveal:'Newer note.'}],[],{intake:'Local answer'});
  const legacy=makeFacultyExport(packet,state([first]));
  delete legacy.drafts;
  delete legacy.questions;
  assert.deepEqual(restorePlan(current,readFacultyExport(legacy,packet)),[]);
  assert.deepEqual(restorePlan(current,state([],[{...draft,id:'A'}])),[]);
  assert.throws(()=>restorePlan(current,state([{...first,afterReveal:'Different note.'}])),/reaction/);
  assert.throws(()=>restorePlan(current,state([{...first,savedAt:'2026-12-09T15:20:30Z'}])),/judgment/);
  assert.deepEqual(restorePlan(state([first]),current),[['saved.A',current.records[0]],['question.intake','Local answer']]);
});

test('a conflict anywhere blocks the entire restore plan, including writes to earlier cases',()=>{
  const current=state([],[draft],{upper:'A different answer.'});
  const frozen=structuredClone(current);
  assert.throws(()=>restorePlan(current,state([first],[],{upper:'Proposed answer.'})),/department answer/);
  assert.throws(()=>restorePlan(current,state([first,{...first,id:'B'}])),/unfinished draft/);
  assert.throws(()=>restorePlan(current,state([first],[{...draft,reason:'Different.'}])),/different draft/);
  assert.deepEqual(current,frozen);
});

test('malformed drafts and overlapping case IDs are rejected before they reach storage',()=>{
  const file=makeFacultyExport(packet,state([first],[draft]));
  for(const drafts of [null,{},[null],[draft,draft],[{...draft,id:'A'}],[{...draft,id:'Z'}],
    [{...draft,course:'Spanish 5 Honors'}],[{...draft,reason:123}],[{...draft,basis:'Other'}],
    [{...draft,reason:'X'.repeat(2501)}],[{...draft,more:'X'.repeat(1601)}]])
    assert.throws(()=>readFacultyExport({...file,drafts},packet));
  assert.throws(()=>readFacultyExport({...file,questions:['bad']},packet));
  const result=readFacultyExport({...file,drafts:[{...draft,localComparison:'Forged comparison',afterReveal:'A claim.'}]},packet);
  assert.deepEqual(result.drafts,[draft]);
});

function mountedReview(t,local){
  const prefix='habla.faculty.'+packet.version+'.';
  const storage=new Map(local.records.map(r=>[prefix+'saved.'+r.id,JSON.stringify(r)]));
  const listeners={};
  const root={
    addEventListener:(name,handler)=>{listeners[name]=handler;},
    querySelector:()=>({focus(){}})
  };
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)
  }});
  t.after(()=>{
    if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);
    else delete globalThis.localStorage;
  });
  mountFacultyReview(root,packet,{offline:true});
  return {
    root,storage,
    async open(incoming){
      const json=JSON.stringify(makeFacultyExport(packet,incoming));
      await listeners.change({target:{type:'file',files:[{size:Buffer.byteLength(json),text:async()=>json}]}});
    },
    async click(attribute){
      await listeners.click({target:{closest:()=>({dataset:{},hasAttribute:name=>name===attribute})}});
    }
  };
}

test('a returned file can be compared in the same browser without overwriting or revealing unseen cases',async t=>{
  const view=mountedReview(t,state([first]));
  const before=new Map(view.storage);
  await view.open(state([{...first,course:'Spanish 1',reason:'<b>Peer rationale</b>'},
    {...first,id:'B',reason:'Hidden rationale'}],[],{upper:'Hidden department note'}));
  assert.match(view.root.innerHTML,/&lt;b&gt;Peer rationale&lt;\/b&gt;/);
  assert.match(view.root.innerHTML,/Spanish 3/);
  assert.doesNotMatch(view.root.innerHTML,/data-restore|Hidden rationale|Hidden department note|Spanish 4–5 review/);
  assert.deepEqual(view.storage,before);
  await view.click('data-close-file');
  assert.doesNotMatch(view.root.innerHTML,/Peer rationale/);
  assert.deepEqual(view.storage,before);
});

test('an explicit restore accepts a large valid backup and reveals only the completed cases',async t=>{
  const view=mountedReview(t,state());
  const incoming=state(packet.cases.map(c=>({...first,id:c.id,reason:'\u0001'.repeat(2500),
    more:'\u0001'.repeat(1600),afterReveal:'\u0001'.repeat(1600)})),[],{upper:'Department response'});
  await view.open(incoming);
  assert.match(view.root.innerHTML,/data-restore/);
  assert.doesNotMatch(view.root.innerHTML,/Department response|Spanish 4–5 review/);
  assert.equal(view.storage.size,0);
  await view.click('data-restore');
  assert.equal(view.storage.size,7);
  assert.match(view.root.innerHTML,/Department response/);
  assert.match(view.root.innerHTML,/Spanish 4–5 review/);
  assert.match(view.root.innerHTML,/No course suggested/);
  assert.doesNotMatch(view.root.innerHTML,/data-restore/);
});
