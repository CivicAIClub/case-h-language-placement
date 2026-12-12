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

export async function startAnswerCapture(stream, onLimit) {
  const context=new AudioContext({sampleRate:16000});
  const parts=[];
  let node, done, discarded=false, finishing=false, closed=false;
  const finished=new Promise(resolve=>{done=resolve;});
  const close=()=>{if(!closed){closed=true;void context.close().catch(()=>{});}};
  try {
    await context.resume();
    await context.audioWorklet.addModule('/case-h-language-placement/src/answer-processor.js');
    node=new AudioWorkletNode(context,'habla-answer');
    const source=context.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    const silence=context.createGain();silence.gain.value=0;
    node.port.onmessage=({data})=>{
      if(data==='done'){done();close();if(!finishing&&!discarded)onLimit?.();}
      else if(!discarded)parts.push(data);
    };
    source.connect(node).connect(silence).connect(context.destination);
    return {
      get atLimit(){return closed && !finishing && !discarded;},
      async finish(){
        finishing=true;
        if(!closed)node.port.postMessage('stop');
        let timer;
        try {await Promise.race([finished,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Missing end of answer')),1500);})]);}
        finally {clearTimeout(timer);close();}
        return answerWav(parts,context.sampleRate);
      },
      cancel(){discarded=true;parts.length=0;done();close();}
    };
  } catch(error){close();throw error;}
}

export async function transcribeAnswer(wav, signal) {
  const response=await fetch('/api/speech/answer',{method:'POST',headers:{'Content-Type':'audio/wav'},body:wav,signal});
  if(!response.ok)throw Error('The local recognizer is unavailable.');
  return response.json();
}
