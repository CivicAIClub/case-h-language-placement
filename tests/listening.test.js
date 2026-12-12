import test from 'node:test';
import assert from 'node:assert/strict';
import {GARDEN_COMPARISON_AUDIO,LISTENING_ACTIVITIES,emptyListeningSupport,listeningActivity,listeningAudioUrl,listeningPresentation,readyForListeningReply,validListeningSnapshot} from '../src/listening.js';
import {facultyListening,gardenVoiceComparison,listeningGuide} from '../src/listening-view.js';
import {createVoiceRouting} from '../src/student-audio.js';
import {createListeningPlayer} from '../src/listening-player.js';
import {newSession,respond,assessSession,finishSession,normalizeSession,exportReport} from '../src/domain.js';
import {validateSession} from '../src/storage.js';
import {finishRecoveredSession} from '../src/recording-state.js';
import {evaluateSuite} from '../src/evaluation.js';

const practice=()=>newSession({mode:'practice',conditions:{responseMode:'recording'}});
const recorded=s=>respond(s,{kind:'recorded'});
const garden=()=>recorded(practice());
const pick=(s,id)=>respond(s,{kind:'sample',sampleId:id});

test('the faculty voice comparison offers two manual players and the assessment keeps its original recording',()=>{
  const activity=listeningActivity('garden-v1');
  const comparison=gardenVoiceComparison(String);
  const players=[...comparison.matchAll(/<audio\b[^>]*>/g)].map(match=>match[0]);
  assert.equal(players.length,2);
  for(const [index,src] of [listeningAudioUrl(activity.id),GARDEN_COMPARISON_AUDIO].entries()){
    assert.ok(players[index].includes(`src="${src}"`));
    assert.match(players[index],/\bcontrols\b/);
    assert.doesNotMatch(players[index],/\bautoplay\b/);
  }
  for(const text of [...activity.lines.map(line=>line.text),activity.question])assert.ok(comparison.includes(text));
  assert.equal(listeningGuide(String).split('href="/?view=huerto"').length-1,1);
  assert.equal(LISTENING_ACTIVITIES.some(item=>listeningAudioUrl(item.id)===GARDEN_COMPARISON_AUDIO),false);
  assert.equal(listeningAudioUrl(garden().currentPrompt.listening.id),'/assets/listening-garden-v1.mp3');
});

test('faculty listening follows the saved edition, including older interviews and partial packs',()=>{
  const voice=createVoiceRouting({querySelector:selector=>selector==='meta[name="habla-voice"]'?{content:'elevenlabs-v1'}:null});
  const partial={voiceEdition:'elevenlabs-v1',voiceClips:['garden-v1']};
  for(const listening of LISTENING_ACTIVITIES){
    const turn={listening,listeningSupport:{...emptyListeningSupport(),starts:1,completions:1}};
    const original=listeningAudioUrl(listening.id);
    const local='/assets/local-voice/listening-'+listening.id+'.mp3';
    const review=conditions=>facultyListening(turn,String,conditions,voice.url);
    assert.ok(review(voice.forStart()).includes(`src="${local}"`));
    assert.ok(review(undefined).includes(`src="${original}"`));
    assert.ok(review({}).includes(`src="${original}"`));
    assert.ok(review(partial).includes(`src="${listening.id==='garden-v1'?local:original}"`));
    assert.doesNotMatch(review(voice.forStart()),/\bautoplay\b/);
  }
  assert.doesNotMatch(listeningGuide(String),/local-voice/);
  assert.doesNotMatch(gardenVoiceComparison(String),/local-voice/);
});

test('an unavailable interview mix retains the transcript and never presents different voices as evidence',()=>{
  const voice=createVoiceRouting({querySelector:()=>null});
  const saved=garden();
  saved.conditions.voiceEdition='elevenlabs-v1';
  saved.currentPrompt.listeningSupport.starts=1;
  const interrupted=finishSession(saved,'time-limit');
  const markup=facultyListening(interrupted.unansweredListening,String,interrupted.conditions,voice.url);
  assert.match(markup,/unavailable on this device/);
  assert.doesNotMatch(markup,/<audio/);
  assert.ok(markup.includes(listeningActivity('garden-v1').question));
  const tampered=structuredClone(interrupted.unansweredListening);
  tampered.listening.question='Unrelated question';
  assert.equal(facultyListening(tampered,String,interrupted.conditions,voice.url),'');
});

test('a new recorded interview reaches all three activities, asks about the speaker’s past and ends with the future',()=>{
  let s=practice(); const heard=[];
  while(!s.complete){
    if(s.currentPrompt.listening){heard.push(s.currentPrompt.listening.id);assert.equal(s.currentPrompt.listening.question,s.currentPrompt.es);}
    s=recorded(s);
  }
  assert.deepEqual(heard,LISTENING_ACTIVITIES.map(a=>a.id));
  assert.deepEqual(s.turns.map(t=>t.promptId),['opening','listen-garden','past-event','listen-story','opinion','listen-viewpoints','future']);
  assert.equal(s.turns.length,7);assert.equal(s.turns.at(-1).promptId,'future');
  assert.equal(assessSession(s).suggestedCourse,null);
});

test('an in-progress legacy recording and guided session keep their saved question paths',()=>{
  const old=practice();delete old.conversationVersion;
  const resumed=normalizeSession(JSON.parse(JSON.stringify(old)));
  assert.equal(recorded(resumed).currentPrompt.id,'past-event');
  const guided=newSession();delete guided.conversationVersion;
  assert.equal(pick(guided,'opening-short').currentPrompt.id,'routine-detail');
});

test('the authored story branch asks the learner to infer an expression from an event',()=>{
  const story=pick(newSession(),'opening-detailed');
  assert.equal(story.currentPrompt.listening.id,'bread-v1');
  const detail=pick(story,'story-detail');
  assert.equal(detail.currentPrompt.id,'story-context');assert.match(detail.currentPrompt.es,/se fue la luz/);
  const explained=pick(detail,'context-explained');
  assert.equal(explained.currentPrompt.id,'opinion');
  assert.equal(explained.turns.at(-1).observation.source,'authored-example');
});

test('replays, partial playback, passage text and unavailable audio describe presentation without grading',()=>{
  for(const [patch,label,canSubmit] of [
    [{},'no-playback',false],[{starts:1},'partial-playback',false],
    [{starts:2,completions:1},'audio-complete',true],[{transcriptShown:true},'text-support',true],
    [{starts:2,completions:2,transcriptShown:true},'text-support',true],
    [{starts:1,audioIssue:true},'audio-unavailable',false]
  ]){
    const s=garden();Object.assign(s.currentPrompt.listeningSupport,patch);
    assert.equal(readyForListeningReply(s.currentPrompt),canSubmit);
    assert.equal(listeningPresentation(s.currentPrompt.listeningSupport),label);
    const saved=respond(s,{kind:canSubmit?'recorded':'unknown'});
    const a=assessSession(saved);
    assert.equal(validateSession(saved),true);assert.equal(a.suggestedCourse,null);
    assert.equal(a.evidence.at(-1).source,'unassessed');assert.equal(a.evidence.at(-1).listeningPresentation,label);
    assert.equal(saved.review.scores.listening,null);
  }
});

test('the learner reply stores its own copy of the exact passage and access events',()=>{
  const s=garden();s.currentPrompt.listeningSupport.starts=2;s.currentPrompt.listeningSupport.completions=1;
  const saved=recorded(s), turn=saved.turns.at(-1);
  s.currentPrompt.listeningSupport.starts=5;s.currentPrompt.listening.lines[0].text='Later in-memory change';
  assert.equal(turn.listeningSupport.starts,2);assert.equal(validateSession(saved),true);
  const report=exportReport(saved);
  assert.ok(report.includes(turn.listening.lines[0].text));assert.ok(report.includes(turn.question));
  assert.match(report,/2 playback starts, 1 complete/);assert.match(report,/Faculty listening cue/);
  assert.equal(saved.currentPrompt.id,'past-event');
  const story=recorded(saved);
  assert.equal(story.currentPrompt.listening.id,'bread-v1');
  assert.deepEqual(story.currentPrompt.listeningSupport,emptyListeningSupport());
});

test('a saved transcript or prompt cannot point to the wrong audio or claim impossible completions',()=>{
  for(const change of [
    p=>{p.listening.id='other';},p=>{p.listening.question='Something else';},
    p=>{p.listening.lines[0].text='Another recording';},p=>{p.listeningSupport.completions=2;},
    p=>{p.listeningSupport.starts=-1;},p=>{delete p.listeningSupport;},p=>{p.listeningSupport.transcriptShown='yes';}
  ]){
    const s=garden();change(s.currentPrompt);assert.equal(validateSession(s),false);
  }
  assert.equal(listeningAudioUrl('../../file'),null);
  assert.equal(validListeningSnapshot({}),true);
});

test('a newer faculty edit preserves checkpoint listening evidence separately in a recovery conflict',()=>{
  const original=garden();original.revision=1;original.currentPrompt.listeningSupport.transcriptShown=true;
  const draft=recorded(original),newer=structuredClone(original);
  newer.revision=2;newer.review.notes='A newer faculty note.';
  const progress={id:original.id,attemptId:'demo-attempt',persistent:true,lastDurableMs:3000,segments:[]};
  const result=finishRecoveredSession(newer,progress,{session:draft,baseRevision:1,elapsedMs:3000,draft:''});
  assert.equal(result.review.notes,newer.review.notes);
  assert.equal(result.recordingRecovery.unmergedTurns.at(-1).listeningSupport.transcriptShown,true);
  assert.match(exportReport(result),/Passage text shown/);
});

test('a playback start counts once through buffering and only a matching natural end completes it',()=>{
  const instances=[],events=[];
  const player=createListeningPlayer(url=>{const audio={url,play(){return Promise.resolve();},pause(){this.paused=true;}};instances.push(audio);return audio;});
  player.play('/one',e=>events.push(e));instances[0].onplaying();instances[0].onplaying();
  const stale=instances[0].onended;player.stop();stale();
  assert.deepEqual(events,['start']);assert.equal(player.active,false);
  player.play('/two',e=>events.push(e));stale();instances[1].onplaying();instances[1].onended();
  assert.deepEqual(events,['start','start','complete']);assert.equal(player.active,false);
});

test('native media errors and rejected plays produce one failure per active attempt',async()=>{
  let reject,element;const events=[];
  const player=createListeningPlayer(()=>element={play(){return new Promise((_,r)=>{reject=r;});},pause(){}});
  player.play('/one',e=>events.push(e));element.onerror();reject(Error('device unavailable'));await Promise.resolve();
  assert.deepEqual(events,['error']);
  player.play('/two',e=>events.push(e));reject(Error('playback denied'));await Promise.resolve();
  assert.deepEqual(events,['error','error']);assert.equal(player.active,false);
});

test('a broken classifier fails the three fixed listening benchmark expectations',()=>{
  const run=evaluateSuite({evaluator:s=>({...assessSession(s),evidence:[]})});
  assert.deepEqual(run.automated.cases.filter(c=>!c.passed).map(c=>c.id),['heard-dialogue','supported-story','missed-viewpoints']);
});

test('each versioned recording stays paired with its original words and spoken question',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {createHash}=await import('node:crypto');
  const known={
    'garden-v1':'c27bb488c8d5e9643a09bdba1434e3870d470651d9d08bdd1ea598b20895745c',
    'bread-v1':'3366baeed75389f9e42143fe9aefa78e7b88feb46ad7676016240e80dc6b1b36',
    'voices-v1':'dee12da36c0ef1e7ec0858c349137d2cecc2e81dc670abeb651f2136e4a85a0d'
  };
  for(const a of LISTENING_ACTIVITIES){
    const audio=await readFile(new URL('../assets/listening-'+a.id+'.mp3',import.meta.url));
    const digest=createHash('sha256').update(JSON.stringify([a.lines,a.question])).update(audio).digest('hex');
    assert.equal(digest,known[a.id],'Changed speech or recording needs a new media ID to preserve saved sessions.');
  }
});

test('the deadline preserves a started passage without creating an assessed answer',()=>{
  const s=garden();
  assert.equal(finishSession(s,'time-limit').unansweredListening,undefined);
  s.currentPrompt.listeningSupport.starts=1;
  const ended=finishSession(s,'time-limit');
  assert.equal(ended.turns.length,1);
  assert.equal(assessSession(ended).evidence.length,1);
  assert.equal(ended.unansweredListening.listening.id,'garden-v1');
  assert.equal(validateSession(ended),true);
  assert.match(exportReport(ended),/Listening activity left without a submitted reply/);
});

test('finishing with saved clips preserves access to the unanswered passage',()=>{
  const original=garden();original.revision=1;
  const cp=structuredClone(original);cp.currentPrompt.listeningSupport.transcriptShown=true;
  const progress={id:original.id,attemptId:'demo-attempt',persistent:true,lastDurableMs:2000,segments:[]};
  const finished=finishRecoveredSession(original,progress,{session:cp,baseRevision:1,elapsedMs:2000,draft:''});
  assert.equal(finished.unansweredListening.listeningSupport.transcriptShown,true);
  assert.equal(finished.turns.length,original.turns.length);
  assert.equal(validateSession(finished),true);
});

test('a resumed original listening interview keeps its sequence',()=>{
  let s=practice();s.conversationVersion='listening-v1';
  while(!s.complete)s=recorded(normalizeSession(structuredClone(s)));
  assert.deepEqual(s.turns.map(t=>t.promptId),['opening','listen-garden','listen-story','opinion','hypothesis','listen-viewpoints','future']);
});

test('hearing the key details leads to a personal narrative with a simpler fallback',()=>{
  const spoken=(s,text)=>respond(s,{kind:'recorded',speech:{version:1,source:'local-whisper',status:'heard',text}});
  const s=garden();
  Object.assign(s.currentPrompt.listeningSupport,{starts:1,completions:1});
  const past=spoken(s,'En la biblioteca. Hay que llevar una botella de agua.');
  assert.equal(past.currentPrompt.id,'past-event');
  assert.equal(spoken(past,'Ayer fui al parque porque tenía un partido.').currentPrompt.id,'listen-story');
  assert.equal(spoken(past,'No sé cómo explicarlo.').currentPrompt.id,'past-support');
});

test('the faculty guide and comparison include the current local mix without autoplay',()=>{
  const voice=createVoiceRouting({querySelector:selector=>selector==='meta[name="habla-voice"]'?{content:'elevenlabs-v1'}:null});
  const guide=listeningGuide(String,voice.url);
  const page=gardenVoiceComparison(String,voice.url);
  for(const {id} of LISTENING_ACTIVITIES)assert.ok(guide.includes('src="'+voice.url(id)+'"'));
  assert.equal(page.match(/<audio /g).length,3);
  for(const url of [voice.url('garden-v1'),listeningAudioUrl('garden-v1'),GARDEN_COMPARISON_AUDIO]){
    assert.ok(page.includes('src="'+url+'"'));
  }
  assert.doesNotMatch(page+guide,/\bautoplay\b/);
});

test('the playback clock measures only playing media, including stops, repeats and stalls',()=>{
  let time=0, audio;
  const player=createListeningPlayer(()=>audio={currentTime:0,play(){},pause(){}},()=>time);
  player.play('one',()=>{});
  time=5000;assert.equal(player.playedMs,0);
  audio.onplaying();time+=900;audio.currentTime=.6;
  assert.equal(player.playedMs,600);
  time+=2500;assert.equal(player.playedMs,600);
  player.stop();time+=500;
  player.play('one',()=>{});audio.onplaying();
  time+=500;audio.currentTime=10;audio.onended();
  assert.equal(player.playedMs,1100);
});
