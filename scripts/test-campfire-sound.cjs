const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

(async () => {
  const contexts = [], flags = [];
  let cleanup, delayResume = false, resumePending;
  class Context {
    sampleRate = 22050;
    currentTime = 2;
    destination = {};
    constructor() {contexts.push(this);}
    decodeAudioData() {
      const channels=1,length=this.sampleRate*29,rate=this.sampleRate;
      assert.equal(channels,1);
      const data = new Float32Array(length);
      this.buffer = {length, sampleRate:rate, getChannelData(){return data;}};
      return Promise.resolve(this.buffer);
    }
    createBufferSource() {return this.voice = {connect(){}, start(){this.starts=(this.starts||0)+1;}, stop(){this.stopped=true;}};}
    
    createGain() {return this.gain = {connect(){},gain:{value:0,cancelScheduledValues(){},setTargetAtTime(value,time,tau){assert(tau>0);this.value=value;}}};}
    resume() {return delayResume ? new Promise(resolve=>{resumePending=resolve;}) : Promise.resolve();}
    close() {this.closed=true;return Promise.resolve();}
  }
  const exported = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/hooks/useCampfireSound.ts','utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText, {exports:exported, AudioContext:Context, Math, AbortController, fetch:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(2)}),
    require:name=>name==='@/assets/audio/fireplace-soft.ogg'?{default:'fire-url'}:({useRef(value){return {current:value};},useCallback(fn){return fn;},
      useState(value){flags.push(value);return [value,next=>{flags[0]=next;}];},useEffect(fn){cleanup=fn();}})});
  const fire = exported.useCampfireSound();
  await fire.prepare();
  const c = contexts[0];
  assert.equal(c.gain.gain.value,0,'gesture unlock is silent outdoors');
  await fire.start();
  assert.equal(flags[0],true);
  assert.equal(c.gain.gain.value,0.25);

  assert.equal(c.voice.loop,true);
  fire.stop();
  assert.equal(flags[0],false);
  assert.equal(c.gain.gain.value,0);
  await fire.start();
  assert.equal(contexts.length,1,'room changes reuse the unlocked AudioContext');
  assert.equal(c.voice.starts,1,'room changes do not layer new loop voices');
  delayResume=true;
  const delayed = fire.start();
  fire.stop(); resumePending(); await delayed;
  assert.equal(flags[0],false,'late resume cannot undo mute or room exit');
  assert.equal(c.gain.gain.value,0);
  cleanup();
  assert(c.closed && c.voice.stopped,'unmount releases audio resources');
  console.log('真实录音单次加载/解码、静音手势解锁、进出屋复用、静音竞态及资源释放通过。');
})().catch(error=>{console.error(error);process.exitCode=1;});
