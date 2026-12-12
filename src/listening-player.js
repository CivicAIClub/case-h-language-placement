// The player stays outside the rendered form, so editing a reply never restarts a passage.
export function createListeningPlayer(createAudio=url=>new Audio(url)) {
  let current=null;
  function stop(){
    if(!current)return;
    const {audio}=current;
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
      play.started=true;
      onEvent('start');
    };
    audio.onended=()=>finish(play.started?'complete':'error');
    audio.onerror=()=>finish('error');
    // A browser that keeps sound off until the student taps reports 'blocked', not a broken clip.
    try{Promise.resolve(audio.play()).catch(error=>finish(error?.name==='NotAllowedError'?'blocked':'error'));}catch{finish('error');}
  }
  return {play,stop,get active(){return current!==null;}};
}
