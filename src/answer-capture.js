import {createTurnDetector} from './turn-detector.js';

export function answerWav(parts, rate) {
  const samples=new Float32Array(parts.reduce((n,p)=>n+p.length,0));
  let offset=0;
  for(const part of parts){samples.set(part,offset);offset+=part.length;}
  const count=Math.min(45*16000,Math.floor(samples.length*16000/rate));
  const buffer=new ArrayBuffer(44+count*2), view=new DataView(buffer);
  const chars=(at,s)=>{for(let i=0;i<s.length;i++)view.setUint8(at+i,s.charCodeAt(i));};
  chars(0,'RIFF');view.setUint32(4,buffer.byteLength-8,true);chars(8,'WAVEfmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  chars(36,'data');view.setUint32(40,count*2,true);
  for(let i=0;i<count;i++){
    const start=Math.floor(i*rate/16000),end=Math.max(start+1,Math.floor((i+1)*rate/16000));
    let sum=0;
    for(let j=start;j<end;j++)sum+=samples[j];
    const value=Math.max(-1,Math.min(1,sum/(end-start)));
    view.setInt16(44+i*2,Math.round(value*(value<0?32768:32767)),true);
  }
  return new Blob([buffer],{type:'audio/wav'});
}

export async function startAnswerCapture(stream, onLimit, onActivity) {
  const tracks = stream?.getAudioTracks?.().filter(track => track.readyState !== 'ended');
  if (!tracks?.length || !globalThis.AudioContext || !globalThis.AudioWorkletNode || !globalThis.MediaStream) {
    throw Error('Live answer detection is unavailable. Use the manual recording controls.');
  }
  let context;
  try { context = new AudioContext({sampleRate:16000}); }
  catch (error) {
    if (error.name !== 'NotSupportedError') throw error;
    context = new AudioContext();
  }
  const parts = [];
  let node, source, detector, resolveDone, timer, timeout, failure, result;
  let discarded = false, finishing = false, closed = false, atLimit = false;
  const finished = new Promise(resolve => { resolveDone = resolve; });
  const notify = event => {
    if (!discarded && !finishing && !closed) onActivity?.(event);
  };
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    clearTimeout(timeout);
    if (node) {
      node.onprocessorerror = node.port.onmessage = node.port.onmessageerror = null;
      node.port.close();
    }
    source?.disconnect();
    // This capture shares the interview's microphone track. Never stop it here.
    void context.close().catch(()=>{});
    resolveDone();
  }
  function fail() {
    if (closed) return;
    failure = Error('Answer capture was interrupted. Continue with the interview recording.');
    parts.length = 0;
    close();
    if (!discarded && !finishing) onActivity?.({type:'error', speechMs:detector.speechMs});
  }
  function stop() {
    if (closed || timeout !== undefined) return;
    timeout = setTimeout(fail,1500);
    try { node.port.postMessage('stop'); } catch { fail(); }
  }
  try {
    // Autoplay policy can leave resume() pending indefinitely. Both setup
    // steps share a single deadline so manual recording stays available.
    let setupTimer;
    const unavailable = new Promise((_,reject) => {
      setupTimer = setTimeout(()=>reject(Error('Answer detection timed out. Continue with manual recording.')),4000);
    });
    try {
      await Promise.race([context.resume(),unavailable]);
      await Promise.race([context.audioWorklet.addModule('/src/answer-processor.js'),unavailable]);
    } finally { clearTimeout(setupTimer); }
    detector = createTurnDetector(context.sampleRate, notify);
    node=new AudioWorkletNode(context,'habla-answer',{numberOfInputs:1,numberOfOutputs:0,channelCount:1,channelCountMode:'explicit'});
    source=context.createMediaStreamSource(new MediaStream(tracks));
    node.onprocessorerror = node.port.onmessageerror = fail;
    node.port.onmessage=({data})=>{
      if (discarded || closed) return;
      if (data === 'done') {
        atLimit = !finishing;
        close();
        if (atLimit) onLimit?.();
        return;
      }
      if (!(data instanceof Float32Array)) { fail(); return; }
      parts.push(data);
      detector.push(data);
    };
    source.connect(node);
    // The worklet enforces the sample limit. Also stop a stalled input that
    // is no longer delivering frames (for example after device suspension).
    timer = setTimeout(stop,45000);
    return {
      get atLimit(){return atLimit && !finishing && !discarded;},
      get speechMs(){return detector.speechMs;},
      resetInactivity(){if (!closed && !finishing) detector.resetInactivity();},
      async finish(){
        finishing=true;
        stop();
        await finished;
        if(discarded) throw new DOMException('Answer capture cancelled.','AbortError');
        if(failure) throw failure;
        result ??= answerWav(parts,context.sampleRate);
        parts.length=0;
        return result;
      },
      cancel(){
        discarded=true;
        parts.length=0;
        result=undefined;
        if (!closed) {
          try { node.port.postMessage('cancel'); } catch { /* The processor already stopped. */ }
          close();
        }
      }
    };
  } catch(error){close();throw error;}
}

export async function transcribeAnswer(wav, signal) {
  const response=await fetch('/api/speech/answer',{method:'POST',headers:{'Content-Type':'audio/wav'},body:wav,signal});
  if(!response.ok)throw Error('The local recognizer is unavailable.');
  return response.json();
}
