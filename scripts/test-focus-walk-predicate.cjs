const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),ts=require('typescript');
const {createSceneLoader}=require('./scene-test-loader.cjs');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const files=['src/lib/scene/FocusWalkPredicate.ts','src/lib/scene/ExhibitFocus.ts','src/lib/scene/FocusGridSearch.ts','src/lib/scene/WalkControls.ts'];
const fingerprint=()=>Object.fromEntries(files.map(f=>[f,hash(fs.readFileSync(f))]));
const percentile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
(async()=>{
  const sourceBefore=fingerprint(),{load,THREE}=await createSceneLoader();
  // 算法与数值函数放在同一Node上下文，避免VM跨上下文调用放大五次函数调用的成本。
  const cache=new Map();
  const sameContext=relative=>{const file=path.resolve(relative);if(cache.has(file))return cache.get(file);
    const exports={};cache.set(file,exports);
    const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    vm.runInThisContext(`(function(exports,require){${code}\n})`,{filename:file})(exports,name=>name==='three'?THREE:sameContext(path.resolve(path.dirname(file),name+'.ts')));
    return exports;};
  const {ExhibitFocus}=sameContext('src/lib/scene/ExhibitFocus.ts');
  const {canWalkAt}=sameContext('src/lib/scene/WalkControls.ts');
  const {canWalkAtFor,createFocusWalkPredicate}=sameContext('src/lib/scene/FocusWalkPredicate.ts');
  const room=load('src/lib/scene/interior.ts').createInterior({loadAssets:false});await room.readyPromise;
  const {createBasement,BASEMENT_BOUNDS}=load('src/lib/scene/Basement.ts'),basement=createBasement();
  const collect=root=>{const result=[];root.visible=true;root.updateWorldMatrix(true,true);root.traverse(o=>{
    if(o.userData.walkObstacle){const b=new THREE.Box3().setFromObject(o);if(!b.isEmpty())result.push({minX:b.min.x,maxX:b.max.x,minZ:b.min.z,maxZ:b.max.z});}});return result;};
  const upperBounds={minX:-5.65,maxX:5.65,minZ:-4.27,maxZ:5.12};
  const layers=[{name:'upper',bounds:upperBounds,obstacles:collect(room.root)},
    {name:'basement',bounds:{...BASEMENT_BOUNDS},obstacles:collect(basement.root)}];
  assert.equal(layers[0].obstacles.length,20);
  const make=(mode,layer,camera=new THREE.PerspectiveCamera(),controls={target:new THREE.Vector3(0,1.55,-2.9),enabled:true,update(){}})=>{
    const walk=mode==='for'?canWalkAtFor:canWalkAt;
    const focus=new ExhibitFocus(camera,controls,(x,z)=>walk(x,z,true,layer.obstacles,layer.bounds),layer.bounds);
    if(mode==='fused'){const predicate=createFocusWalkPredicate(true,layer.obstacles,layer.bounds,layer.bounds);focus.safe=p=>predicate(p.x,p.z);}
    return focus;};
  const adjacent=(value,direction)=>{if(Number.isNaN(value)||value===direction*Infinity)return value;if(value===0)return direction*Number.MIN_VALUE;
    const b=Buffer.alloc(8);b.writeDoubleLE(value);let bits=b.readBigUInt64LE();bits+=(value>0?direction:-direction)>0?1n:-1n;b.writeBigUInt64LE(bits);return b.readDoubleLE();};
  const counts={grid:0,boundary:0,random:0,illegal:0,dynamic:0};let seed=104729;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  const pointCheck=(focuses,x,z,kind)=>{const p={x,z},expected=focuses[0].safe(p);
    assert.equal(focuses[1].safe(p),expected,`for ${kind} ${x},${z}`);
    assert.equal(focuses[2].safe(p),expected,`fused ${kind} ${x},${z}`);counts[kind]++;};
  for(const layer of layers){const focuses=['original','for','fused'].map(m=>make(m,layer));
    for(let ix=0;ix<=Math.ceil((layer.bounds.maxX-layer.bounds.minX)/.04);ix++)
      for(let iz=0;iz<=Math.ceil((layer.bounds.maxZ-layer.bounds.minZ)/.04);iz++)
        pointCheck(focuses,layer.bounds.minX+ix*.04,layer.bounds.minZ+iz*.04,'grid');
    for(const b of [...layer.obstacles,layer.bounds]){
      const xs=[b.minX-.2,b.maxX+.2,b.minX,b.maxX],zs=[b.minZ-.2,b.maxZ+.2,b.minZ,b.maxZ];
      const expanded=values=>values.flatMap(v=>[-.01,0,.01].flatMap(d=>{const q=v+d;return [adjacent(q,-1),q,adjacent(q,1)];}));
      for(const x of expanded(xs))for(const z of expanded(zs))pointCheck(focuses,x,z,'boundary');
    }
    for(let i=0;i<10000;i++)pointCheck(focuses,(random()-.5)*18,(random()-.5)*18,'random');
  }
  // 非有限坐标、反向/非有限边界、障碍非法数值与默认/室外边界，保持原布尔结果。
  const values=[NaN,Infinity,-Infinity,-0,0,Number.MIN_VALUE,-Number.MIN_VALUE,1,-1,22,-22,25,-23];
  const allBounds=[upperBounds,{minX:1,maxX:-1,minZ:1,maxZ:-1},
    {minX:-Infinity,maxX:Infinity,minZ:-Infinity,maxZ:Infinity},
    {minX:NaN,maxX:5,minZ:-5,maxZ:5}];
  for(const inside of [true,false])for(const focusBounds of allBounds)for(const walkBounds of [undefined,...allBounds]){
    const obstacles=[{minX:NaN,maxX:1,minZ:-1,maxZ:1},{minX:Infinity,maxX:Infinity,minZ:0,maxZ:1},
      {minX:2,maxX:-2,minZ:2,maxZ:-2}];
    const camera=new THREE.PerspectiveCamera(),controls={target:new THREE.Vector3(),enabled:true,update(){}};
    const original=new ExhibitFocus(camera,controls,(x,z)=>canWalkAt(x,z,inside,obstacles,walkBounds),focusBounds);
    const forFocus=new ExhibitFocus(camera,controls,(x,z)=>canWalkAtFor(x,z,inside,obstacles,walkBounds),focusBounds);
    const fused=createFocusWalkPredicate(inside,obstacles,focusBounds,walkBounds);
    for(const x of values)for(const z of values){const expected=original.safe({x,z});assert.equal(forFocus.safe({x,z}),expected);assert.equal(fused(x,z),expected);
      assert.equal(canWalkAtFor(x,z,inside,obstacles,walkBounds),canWalkAt(x,z,inside,obstacles,walkBounds));counts.illegal++;}
  }
  const wide={minX:-100,maxX:100,minZ:-100,maxZ:100},sparse=[];sparse[3]={minX:-1,maxX:1,minZ:-1,maxZ:1};
  for(const [x,z] of [[0,0],[2,2],[NaN,0],[Infinity,0]])assert.equal(canWalkAtFor(x,z,false,sparse),canWalkAt(x,z,false,sparse));
  const cornerObstacle=[{minX:.205,maxX:.209,minZ:.205,maxZ:.209}];
  assert.equal(createFocusWalkPredicate(true,cornerObstacle,wide,wide)(0,0),true,'十字五点允许靠近斜角');
  assert.equal(canWalkAt(.01,.01,true,cornerObstacle,wide),false,'矩形角点会额外阻塞，不能扩大为矩形');
  const dynamicLayer={name:'dynamic',bounds:upperBounds,obstacles:layers[0].obstacles.map(b=>({...b}))};
  const dynamicFocuses=['original','for','fused'].map(m=>make(m,dynamicLayer));
  const dynamicStages=[];
  for(const stage of ['initial','push','move','delete']){
    if(stage==='push')dynamicLayer.obstacles.push({minX:-.4,maxX:.4,minZ:2,maxZ:3});
    if(stage==='move'){const b=dynamicLayer.obstacles.at(-1);b.minX=3;b.maxX=4;b.minZ=3;b.maxZ=4;}
    if(stage==='delete')dynamicLayer.obstacles.pop();
    const outcomes=[];for(const [x,z] of [[0,2.5],[3.5,3.5],[0,4.4],[2.2,-2.56]]){pointCheck(dynamicFocuses,x,z,'dynamic');outcomes.push(dynamicFocuses[0].safe({x,z}));}
    dynamicStages.push({stage,outcomes});
  }
  assert.notDeepEqual(dynamicStages[0].outcomes,dynamicStages[1].outcomes);assert.deepEqual(dynamicStages[0].outcomes,dynamicStages[3].outcomes);
  const desk=room.root.getObjectByName('arc-memory-desk').userData.roomFocus,laptop=room.root.getObjectByName('arc-desk-mac-laptop').userData.roomFocus;
  const routes=[{id:'desk',from:[0,2.05,4.4],to:desk.position,target:desk.target},
    {id:'photos',from:[0,2.05,4.4],to:new THREE.Vector3(2.2,1.85,-2.56),target:desk.target},
    {id:'laptop',from:[0,2.05,4.4],to:laptop.position,target:laptop.target},
    {id:'showcase',from:[0,2.05,4.4],to:new THREE.Vector3(3.9,1.45,-1.4),target:desk.target},
    {id:'bookshelf-desk',from:[-4.9,1.7,-3.15],to:desk.position,target:desk.target}];
  const modes=['original','for','fused'],benchmarks=[];
  const runPlan=(mode,layer,from,to)=>{const start=performance.now();const focus=make(mode,layer);const result=focus.planPath(from,to);const ms=performance.now()-start;
    return {ms,result,pathHash:hash(JSON.stringify(result?.map(p=>p.toArray())))};};
  for(const route of routes){const from=new THREE.Vector3(...route.from),runs=Object.fromEntries(modes.map(m=>[m,[]]));let originalHash;
    for(let cycle=0;cycle<11;cycle++)for(let k=0;k<3;k++){
      const mode=modes[(k+cycle)%3],record=runPlan(mode,layers[0],from,route.to);assert(record.result);
      if(!originalHash)originalHash=record.pathHash;assert.equal(record.pathHash,originalHash,`${route.id}路径所有坐标相同`);
      if(cycle>=3)runs[mode].push({ms:record.ms,pathHash:record.pathHash,points:record.result.length});
    }
    const stats=Object.fromEntries(modes.map(m=>[m,{p50Ms:percentile(runs[m].map(r=>r.ms),.5),p95Ms:percentile(runs[m].map(r=>r.ms),.95),runs:runs[m]}]));
    benchmarks.push({id:route.id,pathHash:originalHash,stats,fusedP50ChangePercent:(stats.fused.p50Ms/stats.original.p50Ms-1)*100,
      forP50ChangePercent:(stats.for.p50Ms/stats.original.p50Ms-1)*100});
    console.log(JSON.stringify({route:route.id,p50:Object.fromEntries(modes.map(m=>[m,stats[m].p50Ms]))}));
  }
  // 动态障碍与原五路线，每次重新规划；已有候选工厂读取同一数组实时变化。
  const dynamicRoutes=[];const from=new THREE.Vector3(...routes[0].from);
  for(const stage of ['initial','push','move','delete']){
    if(stage==='push')dynamicLayer.obstacles.push({minX:-1,maxX:1,minZ:2,maxZ:3});
    if(stage==='move'){const b=dynamicLayer.obstacles.at(-1);b.minX=3;b.maxX=4;b.minZ=2;b.maxZ=3;}
    if(stage==='delete')dynamicLayer.obstacles.pop();
    for(const route of routes){const paths=dynamicFocuses.map(f=>f.planPath(new THREE.Vector3(...route.from),route.to));
      const hashes=paths.map(p=>hash(JSON.stringify(p?.map(q=>q.toArray()))));assert(hashes.every(h=>h===hashes[0]));dynamicRoutes.push({stage,id:route.id,pathHash:hashes[0],points:paths[0]?.length??0});}
  }
  // 地下室原模型点判定与真实可达路线，保持坐标、边缘采样和运动终态。
  const basementPoints=[];for(let x=-5;x<=5;x+=1)for(let z=-4;z<=4;z+=1)if(make('original',layers[1]).safe({x,z}))basementPoints.push(new THREE.Vector3(x,-2,z));
  assert(basementPoints.length>2);const basementRoutes=[];
  for(const goal of basementPoints.filter((_,i)=>i%Math.max(1,Math.floor(basementPoints.length/5))===0).slice(0,5)){
    const records=modes.map(m=>runPlan(m,layers[1],basementPoints[0],goal));assert(records.every(r=>r.pathHash===records[0].pathHash));
    basementRoutes.push({from:basementPoints[0].toArray(),to:goal.toArray(),points:records[0].result?.length??0,pathHash:records[0].pathHash});}
  const movement=[];
  for(const route of routes)for(const mode of ['original','fused'])for(const motion of ['60hz','slow','reduced']){
    const camera=new THREE.PerspectiveCamera();camera.position.set(...route.from);const controls={target:new THREE.Vector3(0,1.55,-2.9),enabled:true,update(){camera.position.x+=.004;this.target.x+=.004;}};
    const focus=make(mode,layers[0],camera,controls);assert.equal(focus.request(route.id,route.to,route.target),'moving');let frames=0;
    while(focus.busy&&frames<180){focus.update(motion==='slow'?9:1/60,motion==='reduced');assert(make('original',layers[0]).safe(camera.position));frames++;}
    assert(!focus.busy&&controls.enabled);assert(camera.position.distanceTo(route.to)<1e-8);assert(controls.target.distanceTo(route.target)<1e-8);assert.equal(focus.focusedId,route.id);
    movement.push({id:route.id,mode,motion,frames,arrived:true});
  }
  const dynamicFlights=[];
  for(const change of ['push','move-into','move-away'])for(const mode of modes){
    const layer={bounds:upperBounds,obstacles:layers[0].obstacles.map(b=>({...b}))},b={minX:80,maxX:81,minZ:80,maxZ:81};
    if(change!=='push')layer.obstacles.push(b);
    const camera=new THREE.PerspectiveCamera();camera.position.set(...routes[0].from);
    const controls={target:new THREE.Vector3(),enabled:true,update(){}};
    const focus=make(mode,layer,camera,controls);assert.equal(focus.request('dynamic-flight',routes[0].to,routes[0].target),'moving');
    const points=focus.plannedPath,mid=points[1].clone().lerp(points[2],.5);
    Object.assign(b,{minX:mid.x-.02,maxX:mid.x+.02,minZ:mid.z-.02,maxZ:mid.z+.02});
    if(change==='push')layer.obstacles.push(b);
    if(change==='move-away')Object.assign(b,{minX:80,maxX:81,minZ:80,maxZ:81});
    focus.update(9);assert(!focus.busy&&controls.enabled);
    if(change==='move-away')assert(camera.position.distanceTo(routes[0].to)<1e-8);
    else {assert(camera.position.distanceTo(new THREE.Vector3(...routes[0].from))<1e-8);assert.equal(focus.focusedId,null);}
    dynamicFlights.push({change,mode,cancelled:change!=='move-away',arrived:change==='move-away'});
  }
  const sourceAfter=fingerprint();assert.deepEqual(sourceAfter,sourceBefore);
  const report={ok:true,sameSources:true,sourceBefore,sourceAfter,counts,layers:layers.map(l=>({name:l.name,bounds:l.bounds,obstacles:l.obstacles})),
    originalNumericalOperationsPreserved:true,crossIsNotExpandedRectangle:true,sparseArraysPreserved:true,dynamicStages,dynamicRoutes,dynamicFlights,basementRoutes,movement,benchmarks,
    equivalence:'原五点均无任何障碍碰撞，等价于每个障碍均与五点无碰撞；只交换两层有限布尔量词，保留严格不等号、侧点与障碍的原浮点操作。边界仍检查原侧点极值，不以移动障碍边界替代移动采样点。',
    timing:{measuredRunsPerRouteAndMode:8,warmupRuns:3,includesPredicateAndFocusAndCameraConstruction:true,singleNodeContext:true,
      modelConstructionExcluded:true,alternatingOrder:true},
    scope:'独立纯数值候选；未修改engine、ExhibitFocus、WalkControls或集成导航。',
    limitations:['基准为Node CPU，不代表浏览器或用户设备耗时。','等价范围为普通数值障碍对象；getter、proxy及异步副作用求值顺序未承诺。',
      '工厂保留数组和bounds引用；新增、移动、删除实时可见，若替换数组容器需重新创建工厂。']};
  fs.writeFileSync('docs/exploration/focus-walk-predicate-qa.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({ok:true,counts,obstacles:layers.map(l=>l.obstacles.length),benchmarks:benchmarks.map(b=>({id:b.id,fusedP50ChangePercent:b.fusedP50ChangePercent,forP50ChangePercent:b.forP50ChangePercent})),movement:movement.length}));
})().catch(error=>{console.error(error);process.exitCode=1;});
