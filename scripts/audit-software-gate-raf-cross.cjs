const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),crypto=require('node:crypto'),THREE=require('three');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const evidenceFiles=['docs/exploration/software-gate-cg-raf.json','docs/exploration/software-gate-cg-short-static.json'];
const sourceFiles=['src/lib/scene/SoftwareDirectLightGate.ts','node_modules/three/src/renderers/WebGLRenderer.js','node_modules/three/src/renderers/webgl/WebGLPrograms.js','node_modules/three/src/materials/Material.js'];
const fingerprints=()=>Object.fromEntries([...evidenceFiles,...sourceFiles].map(f=>[f,hash(fs.readFileSync(f))]));
const before=fingerprints(),raf=JSON.parse(fs.readFileSync(evidenceFiles[0])),stat=JSON.parse(fs.readFileSync(evidenceFiles[1]));
const moduleAPI={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(sourceFiles[0],'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:moduleAPI,require:()=>THREE});
const rendererText=fs.readFileSync(sourceFiles[1],'utf8'),ast=ts.createSourceFile(sourceFiles[1],rendererText,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);let getProgram;
const visit=n=>{if(ts.isFunctionDeclaration(n)&&n.name?.text==='getProgram')getProgram=n;ts.forEachChild(n,visit);};visit(ast);assert(getProgram);
const boundary=getProgram.body.statements.findIndex(n=>ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(ast)==='uniforms'));
assert(boundary>0);
// 执行r170实际material program cache分支；仅GPU编译与后续uniform上传由无GL夹具代替。
const segment=getProgram.body.statements.slice(0,boundary).map(n=>n.getText(ast)).join('\n');
assert(segment.includes('programs.get( programCacheKey )'));assert(segment.includes('material.onBeforeCompile( parameters, _this );'));
const properties=new WeakMap(),globalPrograms=new Map();let nextProgram=0;
const env={properties:{get(material){if(!properties.has(material))properties.set(material,{});return properties.get(material);}},
  currentRenderState:{state:{lights:{state:{version:0}},shadowsArray:[]}},_emptyScene:{},_this:{},
  cubeuvmaps:{get:value=>value},cubemaps:{get:value=>value},updateCommonMaterialProperties(){},onMaterialDispose(){},
  programCache:{getParameters:material=>({fragmentShader:THREE.ShaderLib.standard.fragmentShader,uniforms:{},key:material.customProgramCacheKey()}),
    getProgramCacheKey:parameters=>parameters.key,getUniforms:()=>({}),acquireProgram(parameters,key){
      if(!globalPrograms.has(key))globalPrograms.set(key,{id:++nextProgram,cacheKey:key,fragmentSource:parameters.fragmentShader});
      return globalPrograms.get(key);}}};
const actual=vm.runInNewContext(`(function(material,scene,object){${segment}\nmaterialProperties.currentProgram=program;return program;})`,env);
const material=new THREE.MeshStandardMaterial(),originalHook=material.onBeforeCompile,originalKey=material.customProgramCacheKey;
const scene={isScene:true,environment:null,fog:null,environmentRotation:null};
const first=moduleAPI.installSoftwareDirectLightGate([material]);const firstKey=material.customProgramCacheKey(),firstProgram=actual(material,scene,{});
assert.equal(first.stats().patchedCompilations,1);assert(firstProgram.fragmentSource.includes('if ( directLight.visible )'));
first.dispose();const baselineKey=material.customProgramCacheKey(),baselineProgram=actual(material,scene,{});
assert.notEqual(firstKey,baselineKey);assert(!baselineProgram.fragmentSource.includes('if ( directLight.visible )'));
const second=moduleAPI.installSoftwareDirectLightGate([material]);const secondKey=material.customProgramCacheKey(),secondProgram=actual(material,scene,{});
assert.equal(firstKey,secondKey);assert.equal(secondProgram,firstProgram);assert.equal(second.stats().patchedCompilations,0);
assert.equal(second.stats().skippedCompilations,0);assert(secondProgram.fragmentSource.includes('if ( directLight.visible )'));
const cacheProbe={ok:true,actualRendererBranchSha256:hash(segment),firstInstall:{keyContainsGate:firstKey.includes(':software-direct-visible-r170-v1:'),
  patchedCompilations:first.stats().patchedCompilations,programId:firstProgram.id,fragmentHasGate:true},
  baselineBetween:{keyContainsGate:baselineKey.includes(':software-direct-visible-r170-v1:'),programId:baselineProgram.id,fragmentHasGate:false},
  reinstalled:{sameKey:secondKey===firstKey,patchedCompilations:second.stats().patchedCompilations,skippedCompilations:second.stats().skippedCompilations,
    sameProgramReference:secondProgram===firstProgram,programId:secondProgram.id,fragmentHasGate:true},
  scope:'实际r170 getProgram的material-local map查找/分支已执行；不含GL compile、renderer绘制或此次Cg live program身份。'};
second.dispose();assert.equal(material.onBeforeCompile,originalHook);assert.equal(material.customProgramCacheKey,originalKey);
const restored=actual(material,scene,{});assert.equal(restored,baselineProgram);
const phaseCounts=raf.phases.map(p=>p.intervals.length);assert.deepEqual(phaseCounts,[1,1,1,1]);
const baseline=raf.phases.filter(p=>p.mode==='baseline').flatMap(p=>p.intervals),candidate=raf.phases.filter(p=>p.mode==='candidate').flatMap(p=>p.intervals);
const median=values=>{const a=[...values].sort((x,y)=>x-y),n=a.length;return n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2;};
const pictures=stat.pictures.map(p=>{const file='docs/exploration/'+p.file;return {file,sha256:fs.existsSync(file)?hash(fs.readFileSync(file)):null,rgbaHash:p.rgbaHash};});
const after=fingerprints();assert.deepEqual(after,before);
const report={schemaVersion:1,ok:true,recordedUtc:new Date().toISOString(),sameSources:true,sourceBefore:before,sourceAfter:after,
  decision:{performanceConclusionSupported:false,gateRegressionProven:false,gateSpeedupProven:false,zeroCounterProvesGateAbsent:false,
    strongestStatement:'此次可见且固定画幅/质量的四组单间隔中，candidate比baseline慢约0.5001秒；样本与live program证据不足，不能归因gate，也不能确认稳定性能差异。',
    nextAction:'先读取实际material.currentProgram的cacheKey与fragment源码确认A/B暴露，再按帧数延长同构建ABBA实验。'},
  observations:{sameBuild:JSON.stringify(raf.build)===JSON.stringify(stat.build),sameBrowserSession:raf.browserSession===stat.browserSession,sameTab:raf.browserTab===stat.browserTab,
    staticBeforeRaf:Date.parse(stat.finishedUtc)<Date.parse(raf.startedUtc),staticToRafGapSeconds:(Date.parse(raf.startedUtc)-Date.parse(stat.finishedUtc))/1000,
    liveRendererAndMaterialIdentityRecorded:false,importedGateBundleHashRecorded:false,
    static:{patchedCompilations:stat.gateStats.patchedCompilations,skippedCompilations:stat.gateStats.skippedCompilations,
      rgbaHashes:stat.pictures.map(p=>p.rgbaHash),identicalRgbaReported:stat.identicalRgba,budgetMatched:stat.budgetMatched,shaderErrors:stat.shaderErrors,
      synchronousCpuMs:stat.samples.map(p=>p.cpuMs),pictures,
      allExistingJpegsByteIdentical:pictures.every(p=>p.sha256!==null)&&new Set(pictures.map(p=>p.sha256)).size===1,
      scope:'同一冻结视图的输出与同步提交样本；99计数是hook成功改写次数，不是99个独立GPU程序或每帧节省次数。'},
    raf:{order:raf.phases.map(p=>p.mode),intervals:raf.phases.map(p=>p.intervals),phaseCounts,baselineN:baseline.length,candidateN:candidate.length,
      descriptiveBaselineMedianMs:median(baseline),descriptiveCandidateMedianMs:median(candidate),descriptiveDifferenceMs:median(candidate)-median(baseline),
      descriptiveDifferencePercent:(median(candidate)/median(baseline)-1)*100,
      warmFrames:raf.phases.map(p=>p.warmFrames),warmupDurationsMs:raf.phases.map(p=>p.warmupDurationMs),sampleDurationsMs:raf.phases.map(p=>p.sampleDurationMs),
      candidatePatchCounters:raf.phases.filter(p=>p.mode==='candidate').map(p=>p.gateStats),allVisible:raf.phases.every(p=>p.allVisible),fixedPixels:raf.fixedPixels,
      sameTriangles:raf.phases.every(p=>p.triangles===raf.phases[0].triangles),restored:raf.restored}},
  statistics:{adequate:false,phaseN:1,pooledNPerMode:2,
    reasons:['单组n=1使p50与p95都等于同一间隔，无法描述分布或尾部。','每模式只两个相关间隔，ABBA降低单调漂移但不能估计噪声、顺序/缓存影响或置信区间。',
      '每帧约6.2–6.9秒，5秒采样窗只能收一间隔；实际暖场约11.8–12.8秒，不等于足够多稳定帧。',
      '固定画幅、质量、三角与可见性是有效控制，但正常engine持续更新，不是冻结动态状态的完全相同帧。']},
  compilationLifecycle:{verifiedCacheProbe:cacheProbe,
    distinction:'gate统计属于当前安装状态；renderer的material-local program map属于材质/renderer生命周期。最终dispose删除前者并改needsUpdate，未删除后者。',
    zeroMeaning:'0 patched且0 skipped只说明当前状态没走成功/失败hook计数路径；缓存命中可仍使用已gated程序。',
    static99ToRaf0Assessment:'相同build/session/tab、静态先发生及真实r170缓存分支支持已缓存候选程序的解释；缺少live renderer/material/program身份，仍是未证实的本次运行归因。',
    priorQaRequirementClarified:'首次冷安装的patched>0可证明hook执行；已暖缓存重装应检查实际program，不能继续以每轮patched>0作为必要条件。'},
  nextExperiment:{productionMutationRequired:false,
    exposureVerification:['在计时外链式保留mesh.onAfterRender，用其实际material参数收集本帧已绘制material与currentProgram引用，随后恢复hook；记录object id、material uuid、program id/cacheKey、NUM_POINT_LIGHTS、fragment源hash和门控片段数。',
      '使用renderer.getContext().getShaderSource(program.fragmentShader)核实实际GL shader；cacheKey应有software-direct-visible-r170-v1且point循环内存在if(directLight.visible)。',
      'baseline需同一批材料的实际program不带gate；candidate使用曾缓存program可接受，无需人为重编译。',
      '材料覆盖主视图实际绘制的Standard/Physical批次；只检查renderer.info.programs列表会包含未使用缓存，不能单独证明本帧暴露。'],
    sampling:{order:['A','B','B','A'],warmupIntervalsPerPhase:2,measuredIntervalsPerPhase:8,countsBased:true,
      preserve:['同一renderer/scene与材料','同构建及gate模块hash','390×318实际画幅','quality .72','无输入/自动旋转','可见性','灯/相片/几何和当前LOD'],
      record:['原始intervals与phase中位数/IQR','frame/engineElapsed','material/program状态','渲染预算','document.visibilityState','转换/编译阶段耗时另记'],
      exclude:'安装、shader读取、截图/readPixels及编译检查放在计时外；不把同步submit CPU当GPU完成耗时。',
      stopConditions:['丢失可见性','canvas/quality/build变化','program暴露无法确认','发生输入或场景设置变化'],
      interpretation:'首个扩展ABBA是筛查；若差异仍稳定，再重复独立ABBA块检查方向及离散程度。n=16/模式的p95仍只作描述，不给精确尾部或FPS改善结论。'},
    executableProgramCheck:`const gl=scene.renderer.getContext();\nconst states=materials.map(m=>{const p=scene.renderer.properties.get(m).currentProgram;\nconst source=p?.fragmentShader?gl.getShaderSource(p.fragmentShader):'';\nreturn {material:m.uuid,program:p?.id,keyHasGate:p?.cacheKey?.includes(':software-direct-visible-r170-v1:'),\nsourceHasGate:/if\\s*\\(\\s*directLight\\.visible\\s*\\)/.test(source),source};});`,
    decisionAfterVerification:'若candidate实际program带gate，则本次0计数可解释为缓存复用；若无gate，应修复试验状态与重做，不使用当前rAF作gate性能证据。'},
  ownership:'仅新增独立audit脚本与此JSON；未改生产源码、其他报告或操作共享浏览器。',
  command:'node scripts/audit-software-gate-raf-cross.cjs',scriptSha256:hash(fs.readFileSync(__filename))};
fs.writeFileSync('docs/exploration/software-gate-raf-cross-audit.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:true,sameSources:true,phaseCounts,descriptiveDifferenceMs:report.observations.raf.descriptiveDifferenceMs,
  descriptiveDifferencePercent:report.observations.raf.descriptiveDifferencePercent,cacheProbe,decision:report.decision},null,2));
