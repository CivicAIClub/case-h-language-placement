// The player stays outside the rendered form, so editing a reply never restarts a passage.
export function createListeningPlayer(createAudio=url=>new Audio(url), now=()=>performance.now()) {
  let current=null, completedMs=0;
  // Read the audio position rather than crediting loading or buffering time.
  function positionMs(){
    if(!current?.started)return 0;
    const seconds=Number(current.audio.currentTime);
    // A rate change or seek cannot give back more time than has elapsed.
    return Number.isFinite(seconds) ? Math.max(0,Math.min(seconds*1000,now()-current.startedAt)) : 0;
  }
  function stop(){
    if(!current)return;
    const {audio}=current;
    completedMs+=positionMs();
    current=null;
    audio.onplaying=audio.onended=audio.onerror=null;
    audio.pause();
  }
  function play(url,onEvent){
    stop();
    let audio;
    try{audio=createAudio(url);}catch{onEvent('error');return;}
    const play={audio,started:false};
    current=play;
    const finish=event=>{
      if(current!==play)return;
      stop();
      onEvent(event);
    };
    audio.onplaying=()=>{
      if(current!==play||play.started)return;
      play.started=true;play.startedAt=now();
      onEvent('start');
    };
    audio.onended=()=>finish(play.started?'complete':'error');
    audio.onerror=()=>finish('error');
    try{Promise.resolve(audio.play()).catch(()=>finish('error'));}catch{finish('error');}
  }
  return {play,stop,get active(){return current!==null;},get playedMs(){return completedMs+positionMs();}};
}
