import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createTurnDetector} from '../src/turn-detector.js';
import {startAnswerCapture} from '../src/answer-capture.js';

const signal = (ms,amp=0,rate=16000,hz=200) => Float32Array.from(
  {length:Math.round(ms * rate / 1000)}, (_,i) => amp*Math.sin(2*Math.PI*i*hz/rate));

test('timing follows samples across irregular chunks, with one pause per sustained passage', () => {
  for (const rate of [16000,44100,48000]) {
    const events = [];
    const detector = createTurnDetector(rate, event => events.push(event));
    function feed(ms,amp=0) {
      const samples = signal(ms,amp,rate);
      for(let i=0;i<samples.length;i+=181) detector.push(samples.subarray(i,i+181));
    }
    feed(300);
    feed(120,0.12);
    assert.equal(detector.speechMs,0);
    feed(20,0.12);
    assert.deepEqual(events,[{type:'speaking',speechMs:140}]);
    feed(460,0.12);
    feed(1680);
    assert.equal(events.length,1);
    feed(20);
    feed(1800);
    assert.deepEqual(events.at(-1),{type:'pause',speechMs:600});
    feed(60,0.9);
    feed(400);
    assert.equal(events.length,2);
    feed(600,0.12);
    assert.deepEqual(events.at(-1),{type:'speaking',speechMs:740});
    feed(1700);
    assert.deepEqual(events.at(-1),{type:'pause',speechMs:1200});
    assert.equal(events.length,4);
    assert.equal(detector.speechMs,1200);
  }
});

test('prompt echo, clicks, hum, and broadband noise produce a single quiet hint and still allow a reply', () => {
  const events = [];
  const detector = createTurnDetector(16000,event=>events.push(event));
  detector.push(signal(220,0.3));
  detector.push(signal(300));
  detector.push(signal(60,0.8));
  detector.push(signal(2000,0.018,16000,50));
  let seed=41;
  const hiss = Float32Array.from({length:6400*16}, () => {
    seed = (1664525*seed+1013904223)>>>0;
    return (seed/2**32-0.5)*0.05;
  });
  detector.push(hiss);
  assert.deepEqual(events,[]);
  detector.push(signal(20));
  detector.push(signal(9500));
  assert.deepEqual(events,[{type:'quiet',speechMs:0}]);
  detector.push(signal(700,0.04));
  assert.equal(events.at(-1).type,'speaking');
  assert.equal(detector.speechMs,700);
});

test('steady background is calibrated, short sounds never trigger a pause, and a countdown can restart', () => {
  const events = [];
  const detector = createTurnDetector(16000,event=>events.push(event.type));
  detector.push(signal(2300,0.016));
  assert.equal(detector.speechMs,0);
  detector.push(signal(300,0.13));
  detector.push(signal(2000,0.016));
  assert.deepEqual(events,['speaking','brief']);
  events.length=0;
  detector.push(signal(200,0.13));
  detector.push(signal(1600,0.016));
  detector.resetInactivity();
  detector.push(signal(1600,0.016));
  assert.deepEqual(events,['speaking']);
  detector.push(signal(100,0.016));
  assert.deepEqual(events,['speaking','pause']);
  assert.equal(detector.speechMs,500);
  detector.resetInactivity();
  detector.push(signal(10000));
  assert.deepEqual(events,['speaking','pause']);
  detector.push(signal(700,0.1));
  detector.push(signal(1700));
  assert.deepEqual(events,['speaking','pause','speaking','pause']);
});

// A synthetic input with no real devices, speakers, network or clock delays.
function fakeGraph(t) {
  const graph = {closed:0,disconnected:0,posted:[],track:{readyState:'live'}};
  class Context {
    sampleRate=16000;
    audioWorklet={addModule:async url=>{assert.equal(url,'/src/answer-processor.js');}};
    async resume(){}
    async close(){graph.closed++;}
    get destination(){throw Error('No speaker connection allowed');}
    createMediaStreamSource(input){
      assert.deepEqual(input.tracks,[graph.track]);
      return {connect:node=>assert.equal(node,graph.node),disconnect:()=>graph.disconnected++};
    }
  }
  class Worklet {
    constructor(context,name,options){
      assert.equal(name,'habla-answer');
      assert.equal(options.numberOfOutputs,0);
      graph.node = this;
      this.port = {postMessage:msg=>graph.posted.push(msg),close(){graph.portClosed=true;}};
    }
  }
  const globals = {AudioContext:Context,AudioWorkletNode:Worklet,MediaStream:class {constructor(tracks){this.tracks=tracks;}}};
  for (const [name,value] of Object.entries(globals)) {
    const before=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});
    t.after(()=>{if(before)Object.defineProperty(globalThis,name,before);else delete globalThis[name];});
  }
  graph.stream = {getAudioTracks:()=>[graph.track]};
  graph.push = data => graph.node.port.onmessage({data});
  return graph;
}

test('manual finish drains final samples, suppresses activity while finishing and leaves the interview track live', async t => {
  const graph=fakeGraph(t), events=[];
  const capture=await startAnswerCapture(graph.stream,()=>assert.fail('manual finish is not the limit'),event=>events.push(event));
  graph.push(signal(300));
  graph.push(signal(600,0.2));
  assert.equal(capture.speechMs,600);
  assert.equal(capture.atLimit,false);
  const done=capture.finish();
  assert.deepEqual(graph.posted,['stop']);
  graph.push(signal(1800));
  graph.push('done');
  const wav = await done;
  assert.equal(wav.type,'audio/wav');
  assert.equal(wav.size,44+2700*16*2);
  assert.equal(await capture.finish(),wav);
  assert.deepEqual(events,[{type:'speaking',speechMs:140}]);
  assert.equal(graph.closed,1);
  assert.equal(graph.disconnected,1);
  assert.equal(graph.track.readyState,'live');
});

test('cancellation drops a pending finish and ignores already queued messages and errors',async t=>{
  const graph=fakeGraph(t),events=[];
  const capture=await startAnswerCapture(graph.stream,()=>events.push('limit'),e=>events.push(e.type));
  const lateMessage=graph.node.port.onmessage, lateError=graph.node.onprocessorerror;
  const pending=capture.finish();
  capture.cancel();
  capture.cancel();
  await assert.rejects(pending,{name:'AbortError'});
  lateMessage({data:signal(2500,0.1)});
  lateMessage({data:'done'});
  lateError();
  assert.deepEqual(events,[]);
  assert.equal(capture.speechMs,0);
  assert.equal(graph.portClosed,true);
  assert.equal(graph.closed,1);
  assert.equal(graph.node.port.onmessage,null);
});

test('a processor error emits one manual fallback event, closes cleanly and never claims the limit',async t=>{
  const graph=fakeGraph(t),events=[];
  const capture=await startAnswerCapture(graph.stream,()=>events.push('limit'),e=>events.push(e));
  graph.push(signal(300));
  graph.push(signal(600,0.1));
  const fail=graph.node.onprocessorerror;
  fail();fail();
  assert.deepEqual(events.at(-1),{type:'error',speechMs:600});
  assert.equal(events.length,2);
  assert.equal(capture.atLimit,false);
  await assert.rejects(capture.finish(),/interrupted/);
  assert.equal(graph.closed,1);
});

test('unsupported browsers reject cleanly without acquiring a microphone',async t=>{
  const graph=fakeGraph(t);
  globalThis.AudioWorkletNode=undefined;
  await assert.rejects(startAnswerCapture(graph.stream),/manual/);
  assert.equal(graph.node,undefined);
});

test('a suspended context or stalled module shares a four-second setup budget and releases the graph',async t=>{
  const graph = fakeGraph(t);
  const BaseContext = globalThis.AudioContext;
  t.mock.timers.enable({apis:['setTimeout']});
  for (const stalled of ['resume','module']) {
    globalThis.AudioContext = class extends BaseContext {
      resume(){return new Promise(resolve => setTimeout(resolve,stalled==='resume'?6000:3000));}
      audioWorklet = {addModule:()=>new Promise(()=>{})};
    };
    const pending = startAnswerCapture(graph.stream);
    const check = assert.rejects(pending,/timed out/);
    t.mock.timers.tick(3000);
    await new Promise(resolve=>setImmediate(resolve));
    t.mock.timers.tick(1000);
    await check;
    assert.equal(graph.node,undefined);
  }
  assert.equal(graph.closed,2);
  assert.equal(graph.track.readyState,'live');
});

test('worklet caps the final chunk at 45 seconds and preserves the answer for one limit notification',async t=>{
  const graph=fakeGraph(t);
  let Processor,limits=0;
  const capture=await startAnswerCapture(graph.stream,()=>limits++);
  const receive=graph.node.port.onmessage;
  const source=await readFile(new URL('../src/answer-processor.js',import.meta.url),'utf8');
  vm.runInNewContext(source,{
    sampleRate:16000,Float32Array,
    AudioWorkletProcessor:class {port={postMessage:data=>receive({data})};},
    registerProcessor(name,processor){assert.equal(name,'habla-answer');Processor=processor;}
  });
  const processor=new Processor();
  const sample=signal(33,0.2);
  for(let i=0;i<1400;i++) if(!processor.process([[sample]]))break;
  assert.equal(processor.total,45*16000);
  assert.equal(processor.process([[sample]]),false);
  receive({data:'done'});
  assert.equal(limits,1);
  assert.equal(capture.atLimit,true);
  assert.equal((await capture.finish()).size,44+45*16000*2);
  const cancelled=new Processor();
  cancelled.process([[sample]]);
  cancelled.port.onmessage({data:'cancel'});
  assert.equal(cancelled.used,0);
  assert.equal(cancelled.process([[sample]]),false);
});
