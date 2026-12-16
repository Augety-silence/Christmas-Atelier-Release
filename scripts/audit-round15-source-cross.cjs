const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),crypto=require('node:crypto'),THREE=require('three');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const reportFiles=['docs/exploration/round15-source-build.json','docs/exploration/round15-native-source-static.json','docs/exploration/round15-wind-source-check.json'];
const [build,stat,wind]=reportFiles.map(f=>JSON.parse(fs.readFileSync(f)));
const expectedSources=build.sourceHashes,currentSources=Object.fromEntries(Object.keys(expectedSources).map(f=>[f,hash(fs.readFileSync(f))]));
assert.deepEqual(currentSources,expectedSources);assert.equal(Object.keys(currentSources).length,6);assert.equal(build.buildExit,0);
const files=[...reportFiles,...Object.keys(currentSources),'src/lib/scene/world.ts','src/lib/scene/exterior/MountainRavines.ts',
  'docs/exploration/round13-mountain-world-integration.json','docs/exploration/snow-wind-default-integration.json',
  'docs/exploration/focus-walk-integration-qa.json','docs/exploration/needle-cap-topology-qa.json'];
const fingerprint=()=>Object.fromEntries(files.map(f=>[f,hash(fs.readFileSync(f))]));const before=fingerprint();
const bundlePath='dist/assets/'+build.build,bundle=fs.readFileSync(bundlePath,'utf8'),bundleAst=ts.createSourceFile(bundlePath,bundle,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const engineText=fs.readFileSync('src/lib/scene/engine.ts','utf8'),engineAst=ts.createSourceFile('engine.ts',engineText,ts.ScriptTarget.Latest,true);
const atmosphereText=fs.readFileSync('src/lib/scene/AtmosphereParticles.ts','utf8'),atmosphereAst=ts.createSourceFile('AtmosphereParticles.ts',atmosphereText,ts.ScriptTarget.Latest,true);
const literalTexts=ast=>{const result=[];const visit=n=>{if(ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n))result.push(n.text);ts.forEachChild(n,visit);};visit(ast);return result;};
const bundleLiterals=literalTexts(bundleAst),engineLiterals=literalTexts(engineAst),atmosphereLiterals=literalTexts(atmosphereAst);
const skyShader=engineLiterals.find(s=>s.includes('vec3 c=mix(bottom,top,pow(h,0.68))'));assert(skyShader);assert(bundleLiterals.includes(skyShader));
const snowShader=atmosphereLiterals.find(s=>s.includes('float t = time;'));assert(snowShader);assert(bundleLiterals.includes(snowShader));
const exactWindX='t * 0.18 + (0.16 / 0.23) * (1.0 - cos(t * 0.23))';
const exactWindZ='(0.06 / 0.19) * (1.0 - cos(t * 0.19))';
assert(snowShader.includes(exactWindX));assert(snowShader.includes(exactWindZ));
const wrongVariableProbe=snowShader.includes(exactWindX.replaceAll('t *','time *'))&&snowShader.includes(exactWindZ.replaceAll('t *','time *'));
assert.equal(wrongVariableProbe,false);assert.equal(stat.windIntegralCurrent,false);assert.equal(wind.windIntegralCurrent,true);
assert(wind.ok);assert(wind.explanation.includes('time')&&wind.explanation.includes('t'));
const getBuild=report=>report.build?.[0]?.split('/').at(-1);
assert.equal(getBuild(stat),build.build);assert.equal(getBuild(wind),build.build);assert.equal(stat.browserSession,wind.browserSession);assert.equal(stat.browserTab,wind.browserTab);
const engineClass=engineAst.statements.find(n=>ts.isClassDeclaration(n)&&n.name?.text==='ChristmasScene'),ctor=engineClass.members.find(ts.isConstructorDeclaration);
const focusAssignments=ctor.body.statements.filter(n=>ts.isExpressionStatement(n)&&ts.isBinaryExpression(n.expression)&&
  ['this.exhibitFocus','this.basementFocus'].includes(n.expression.left.getText(engineAst)));
assert.equal(focusAssignments.length,2);
const focusBindings=focusAssignments.map((n,i)=>{const args=n.expression.right.arguments;assert.equal(args.length,5);
  assert.equal(args[4].expression.getText(engineAst),'createFocusWalkPredicate');assert.equal(args[4].arguments[1].getText(engineAst),`this.roomObstacles[${i}]`);
  return {layer:i,callee:args[4].expression.getText(engineAst),obstacles:args[4].arguments[1].getText(engineAst),bounds:args[3].getText(engineAst)};});
assert(stat.upperSafePoint&&stat.lowerSafePoint&&stat.nativeLodAbsent&&stat.skyFalloffCurrent&&stat.restored&&stat.ok);
const importPaths=engineAst.statements.filter(ts.isImportDeclaration).map(n=>n.moduleSpecifier.text);
const excludedProductionImports=['./NativeLightSphereLod','./TreeSphereLodCandidate','./SoftwareDirectLightGate'];
assert(excludedProductionImports.every(p=>!importPaths.includes(p)));assert(!engineText.includes('nativeLightSphereLod'));
const needleAPI={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/scene/NeedleGeometry.ts','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:needleAPI,require:()=>THREE});
const needleFactory=[.009,.01].map(radius=>{const g=needleAPI.createNeedleGeometry(radius),triangles=g.index.count/3;assert.equal(triangles,4);
  const result={radius,triangles,capIndices:Array.from(g.index.array).slice(9)};assert.deepEqual(result.capIndices,[12,11,13]);g.dispose();return result;});
assert.deepEqual(stat.needles.map(n=>[n.count,n.trianglesPerInstance]),[[39900,4],[4433,4]]);
const mountain=JSON.parse(fs.readFileSync('docs/exploration/round13-mountain-world-integration.json'));
assert.equal(stat.layers.length,3);const mountainChecks=stat.layers.map((layer,i)=>{const prior=mountain.layers[i];
  for(const key of ['positionHash','normalHash','colorHash','triangles','vertices'])assert.equal(layer[key],prior[key]);
  return {layer:i,...layer,priorIntegratedArraysExactlyMatched:true};});
assert.equal(stat.originalMountainsVisible,mountain.defaultMountainsVisible);
const worldText=fs.readFileSync('src/lib/scene/world.ts','utf8');assert(worldText.includes('refineMountainRavines(refineMountainRockRelief(refineMountainMassif(object.geometry, layer), layer), layer)'));
assert.equal(hash(worldText),mountain.worldSha256);
const snowEvidence=JSON.parse(fs.readFileSync('docs/exploration/snow-wind-default-integration.json'));
assert(snowEvidence.ok);assert.equal(snowEvidence.files[0].sha256,currentSources['src/lib/scene/AtmosphereParticles.ts']);
const focusEvidence=JSON.parse(fs.readFileSync('docs/exploration/focus-walk-integration-qa.json'));assert(focusEvidence.ok);
for(const file of ['src/lib/scene/engine.ts','src/lib/scene/ExhibitFocus.ts','src/lib/scene/FocusWalkPredicate.ts'])assert.equal(focusEvidence.sourceAfter[file],currentSources[file]);
const needleEvidence=JSON.parse(fs.readFileSync('docs/exploration/needle-cap-topology-qa.json'));assert(needleEvidence.ok);
for(const file of ['src/lib/scene/tree.ts','src/lib/scene/NeedleGeometry.ts'])assert.equal(needleEvidence.sourceAfter[file],currentSources[file]);
const indexHtml=fs.readFileSync('dist/index.html','utf8'),entryPath=indexHtml.match(/src="\.\/(assets\/index-[^"]+\.js)"/)?.[1];assert(entryPath);
const entryText=fs.readFileSync('dist/'+entryPath,'utf8');assert(entryText.includes(build.build));
const pictures=stat.pictures.map(p=>{const file='docs/exploration/'+p.file;assert(fs.existsSync(file));assert.equal(fs.statSync(file).size,p.bytes);
  return {...p,path:file,sha256:hash(fs.readFileSync(file))};});
const after=fingerprint();assert.deepEqual(after,before);
const report={schemaVersion:1,ok:true,recordedUtc:new Date().toISOString(),sameSources:true,sourceBefore:before,sourceAfter:after,
  decision:{sourceCheckpointAccepted:true,build:build.build,
    scope:'BA4Axu8F的静态源码checkpoint通过：六源码固定、当前dist与Mac运行版本一致，新天空/风场/两层谓词、原生撤回、4tri针叶和原沟谷均有对应证据。',
    falseWindFlagIsNotProductionFailure:true,noNewVisualQualityOrPerformanceConclusion:true},
  build:{recordedExit:build.buildExit,sixHashesExactlyMatch:currentSources,asset:bundlePath,assetBytes:fs.statSync(bundlePath).size,assetSha256:hash(bundle),
    entry:'dist/'+entryPath,entrySha256:hash(entryText),entryImportsExpectedBuild:true,nativeRuntimeBuild:getBuild(stat),preciseWindRuntimeBuild:getBuild(wind)},
  features:{sky:{accepted:true,sourceExponent:.68,bundledShaderExactlyMatchesSource:true,runtimeFlag:stat.skyFalloffCurrent,
      shaderSha256:hash(skyShader),scope:'新默认GLSL已打包且运行探针读到；沿用此前0.68视觉采纳，不新增显著改善或FPS声明。'},
    wind:{accepted:true,sourceShaderSha256:hash(snowShader),bundledShaderExactlyMatchesSource:true,glslAlias:'float t = time;',exactWindX,exactWindZ,
      originalStaticFlag:stat.windIntegralCurrent,incorrectTimeProbeReproduced:wrongVariableProbe,preciseRuntimeFlag:wind.windIntegralCurrent,
      sameRuntimeBuildSessionTab:true,preciseProbeExplanation:wind.explanation,defaultSourceIntegrationQaMatches:true,photos:wind.photos,
      scope:'原探针源码未归档；已重现变量名time导致的同类误检，源码与后续精确t读取一致。不是另一候选覆盖后才变true。'},
    focus:{accepted:true,engineBindings:focusBindings,upperRuntimeFlag:stat.upperSafePoint,lowerRuntimeFlag:stat.lowerSafePoint,
      integrationQaSameSources:true,genericOrderAndBoundsPreviouslyVerified:focusEvidence.genericCallbackOrderAndShortCircuitPreserved&&focusEvidence.boundsCheckedBeforeEitherCallback,
      scope:'两层默认第五参数与运行safePoint字段吻合；路线/动态取消证据来自同SHA integration专项。'},
    nativeRollback:{accepted:true,runtimeLodAbsent:stat.nativeLodAbsent,productionNativeImportAbsent:true,
      scope:'原生灯球候选未默认安装；本次4tri针叶是独立已采纳修改，不属于原生灯球候选。'},
    needles:{accepted:true,runtimeCounts:stat.needles,defaultFactory:needleFactory,priorTopologyQaSameSources:true,
      removedTriangles:needleEvidence.triangleReduction,scope:'39900普通/4433霜针每实例4tri，原属性/实例保持证明沿用同SHA拓扑专项；未转化成FPS收益。'},
    originalRavines:{accepted:true,worldSourceSameAsPriorIntegration:true,worldSha256:hash(worldText),layers:mountainChecks,
      defaultOriginalMountainsVisible:stat.originalMountainsVisible,defaultVisibilityMatchesPrior:true,
      scope:'三层2626顶点/5000tri及九份位置/法线/颜色数组hash逐一匹配原round13挂接结果；临时展示扩展山体后已恢复。'}},
  runtime:{session:stat.browserSession,tab:stat.browserTab,hidden:stat.hidden,errors:stat.errors,restored:stat.restored,pictures,
    scope:stat.scope,frontmostFrameRateEvidence:false},
  separation:{excludedDefaultEngineImports:excludedProductionImports,
    laterPureCandidateEvidenceUsed:false,explicitlyExcluded:['software direct-light gate静态/rAF A/B','四档TreeSphereLodCandidate','原生灯球NativeLightSphereLod候选','后续纯风场候选试验'],
    scope:'只认可本构建对应源码与运行读取；独立候选探针、此前不同构建图和后续纯候选不算此次源码验收。'},
  limits:['这是已归档build/静态源码验收，不是前台帧率或GPU耗时验收。','两张本构建实图已归档；本audit核对来源、字节、版本与几何hash，未重新进行审美评判。',
    '风场精确只读报告无原始探针源码与时间戳，本次通过同build/session/tab、生产与打包字符串交叉确认。'],
  ownership:'仅新增此报告和audit脚本；不改生产、原报告、dist或浏览器。',command:'node scripts/audit-round15-source-cross.cjs',scriptSha256:hash(fs.readFileSync(__filename))};
fs.writeFileSync('docs/exploration/round15-source-cross-audit.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({ok:true,build:build.build,sixSourcesMatched:true,features:Object.fromEntries(Object.entries(report.features).map(([k,v])=>[k,v.accepted])),
  wrongVariableProbe,preciseWindFlag:wind.windIntegralCurrent,bundleSha256:report.build.assetSha256},null,2));
