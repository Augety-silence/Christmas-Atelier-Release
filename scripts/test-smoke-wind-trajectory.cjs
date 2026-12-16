const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load } = await createSceneLoader();
  require('./smoke-legacy-fixture.cjs').loadLegacySmokeChalet(load);
  const api = load('src/lib/scene/exterior/SmokeWindTrajectory.ts');
  const { atmosphereAt } = load('src/lib/scene/cpuAtmosphere.ts');
  const sample = api.sampleSmokeWindTrajectory;
  const source = fs.readFileSync('src/lib/scene/exterior/SmokeWindTrajectory.ts');
  const close = (a,b,e=1e-10) => assert(Math.abs(a-b)<=e, `${a} != ${b}`);
  let derivativeCases=0, maximumDerivativeError=0, maximumOldDerivativeError=0, maximumOffset=0;
  for (let i=0;i<9;i++) {
    const p=sample(0,i,-1.7), phase=i/9;
    close(p.x,-1.7+.18*phase*3+Math.sin(phase*2+i)*.08);
    close(p.z,-.7+phase*.2);
  }
  for(let n=0;n<3600;n++) {
    const time=.013+n*10.000731, index=n%9, p=sample(time,index,-1.7), h=1e-5;
    const phase=(time*.15+index/9)%1;
    assert(Object.values(p).every(Number.isFinite));
    close(p.phase,phase);close(p.y,5.9+phase*2.6);close(p.scale,.28+phase*.9);close(p.opacity,Math.sin(Math.PI*phase)*.13);
    const wind=atmosphereAt(time);
    const oldX=-1.7+wind.windX*phase*3+Math.sin(phase*2+index)*.08;
    maximumOffset=Math.max(maximumOffset,Math.abs(oldX-p.x));
    if(phase>.001&&phase<.999&&p.birth>h) {
      const before=sample(time-h,index,-1.7),after=sample(time+h,index,-1.7);
      const dx=(after.x-before.x)/(2*h),dz=(after.z-before.z)/(2*h);
      const expectedX=wind.windX*.45+Math.cos(phase*2+index)*.024;
      const expectedZ=.03+wind.windZ*.45;
      const error=Math.max(Math.abs(dx-expectedX),Math.abs(dz-expectedZ));
      maximumDerivativeError=Math.max(maximumDerivativeError,error);
      assert(error<2e-7,'出生积分的瞬时输运应等于当前风场，有限差分仅验证double模型');
      const oldDx=expectedX+3*phase*.16*.23*Math.cos(time*.23);
      maximumOldDerivativeError=Math.max(maximumOldDerivativeError,Math.abs(oldDx-expectedX));
      derivativeCases++;
    }
  }
  assert(derivativeCases>3500);assert(maximumOldDerivativeError>.10,'旧瞬时风乘年龄负例应显示额外整团速度');
  const integralCases=[];
  for(const time of[.4,3,8,16,123,1000])for(const index of[0,4,8]) {
    const p=sample(time,index,-1.7),steps=2000,dt=p.age/steps;let x=0,z=0;
    for(let j=0;j<steps;j++) {const t=p.birth+(j+.5)*dt,w=t<0?{windX:.18,windZ:0}:atmosphereAt(t);x+=w.windX*dt;z+=w.windZ*dt;}
    const expectedX=-1.7+x*.45+Math.sin(p.phase*2+index)*.08,expectedZ=-.7+p.phase*.2+z*.45;
    close(p.x,expectedX,4e-8);close(p.z,expectedZ,4e-8);integralCases.push({time,index});
  }
  for(let cycle=1;cycle<20;cycle++)for(let i=0;i<9;i++) {
    const birth=(cycle-i/9)/.15,h=1e-7,a=sample(birth-h,i,-1.7),b=sample(birth+h,i,-1.7);
    assert(a.opacity<1e-7&&b.opacity<1e-7,'回收接缝两侧都应熄灭，不改原透明包络');
  }
  for(const time of[-1,NaN,Infinity,-Infinity])assert.throws(()=>sample(time,0,-1.7));
  for(const index of[-1,9,.5,NaN,Infinity])assert.throws(()=>sample(1,index,-1.7));
  assert.throws(()=>sample(1,0,NaN));
  const chalet=load('src/lib/scene/chalet.ts').createChalet();chalet.update(16);
  const smoke=chalet.root.getObjectByName('chalet-chimney-smoke'),puffs=[...smoke.children];
  const snapshot=()=>puffs.map(p=>({position:p.position.toArray(),scale:p.scale.toArray(),opacity:p.material.opacity}));
  const before=snapshot(),original=chalet.update,material=puffs.map(p=>p.material),map=puffs.map(p=>p.material.map);
  const installed=api.installSmokeWindTrajectory(chalet,-1.7);chalet.update(16);
  puffs.forEach((p,i)=>{const v=sample(16,i,-1.7);close(p.position.x,v.x);close(p.position.z,v.z);
    assert.equal(p.material,material[i]);assert.equal(p.material.map,map[i]);});
  const valid=snapshot();assert.throws(()=>chalet.update(NaN));assert.deepEqual(snapshot(),valid,'非法时间在原update之前被拒，不留NaN状态');
  installed.dispose();installed.dispose();assert.equal(chalet.update,original);assert.deepEqual(snapshot(),before);
  const other=api.installSmokeWindTrajectory(chalet,-1.7);chalet.update(8);const later=()=>{};chalet.update=later;
  const laterState=snapshot();other.dispose();assert.equal(chalet.update,later);assert.deepEqual(snapshot(),laterState);
  chalet.update=original;
  assert.throws(()=>api.installSmokeWindTrajectory(chalet,NaN));
  const report={ok:true,historicalFixtureCandidateOnly:true,productionVerified:false,sourceSha256:crypto.createHash('sha256').update(source).digest('hex'),derivativeCases,maximumDerivativeError,maximumOldDerivativeError,maximumOffset,integralCases,
    preserved:'9原Sprite、材质/贴图/phase/高度/尺度/透明包络，非法时间先拒、正常与第三方恢复。',scope:'精确接入前工厂fixture的候选专项、double闭式与独立数值积分；当前生产接入另由smoke-production-path验证，不是GPU误差、连续视觉或性能证据。'};
  fs.writeFileSync('docs/exploration/smoke-wind-trajectory-qa.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
})().catch(e=>{console.error(e);process.exitCode=1});
