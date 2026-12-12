// This node has no audio outputs. Only the capture controller receives samples.
class AnswerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples=new Float32Array(Math.round(sampleRate * 0.04));
    this.used=0;
    this.total=0;
    this.finished=false;
    this.port.onmessage=({data})=>{
      if(data==='stop')this.finish();
      if(data==='cancel'){
        this.finished=true;
        this.samples.fill(0);
        this.used=0;
      }
    };
  }
  flush() {
    if (!this.used) return;
    const part=this.samples.slice(0,this.used);
    this.port.postMessage(part,[part.buffer]);
    this.used=0;
  }
  finish() {
    if (this.finished) return;
    this.finished=true;
    this.flush();
    this.port.postMessage('done');
  }
  process(inputs) {
    if (this.finished) return false;
    const input=inputs[0]?.[0];
    if (!input) return true;
    const count=Math.min(input.length,45*sampleRate-this.total);
    for(let i=0;i<count;i++){
      this.samples[this.used++]=input[i];
      if(this.used===this.samples.length)this.flush();
    }
    this.total+=count;
    if(this.total>=45*sampleRate)this.finish();
    return !this.finished;
  }
}
registerProcessor('habla-answer',AnswerProcessor);
