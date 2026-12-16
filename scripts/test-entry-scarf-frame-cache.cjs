const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createSceneLoader } = require('./scene-test-loader.cjs');

const modelFile = 'src/lib/scene/props/EntryAccessories.ts';
const expectedGeometry = 'd4df68414cad6fcfe01d86877d6217ec5b31fa1d76907ae801a049ff80c00853';
const plain = value => JSON.parse(JSON.stringify(value));

async function loadVariant(original, observe = false) {
  const loader = await createSceneLoader();
  const read = fs.readFileSync;
  fs.readFileSync = function (file, ...args) {
    let source = read.call(this, file, ...args);
    if (!String(file).endsWith(`/${modelFile}`) || typeof source !== 'string') return source;
    if (original) {
      const cache = `  const frames=new Map<number,Map<number,{point:THREE.Vector3;normal:THREE.Vector3}>>();
  const fn=(u:number,t:number,depth=0)=>{
    let row=frames.get(u),frame=row?.get(t);
    if(!frame){
      const epsilon=.0001;
      const across=sheet(Math.min(1,u+epsilon),t).sub(sheet(Math.max(0,u-epsilon),t));
      const along=sheet(u,Math.min(1,t+epsilon)).sub(sheet(u,Math.max(0,t-epsilon)));
      const normal=across.cross(along).normalize();
      frame={point:sheet(u,t),normal};
      if(!row){row=new Map();frames.set(u,row);}row.set(t,frame);
    }
    // 厚度沿真实布面法线展开；固定Z偏移会在U形顶端变成零厚度并互相穿过。
    return frame.point.clone().addScaledVector(frame.normal,thickness/2-depth);
  };`;
      const uncached = `  const fn=(u:number,t:number,depth=0)=>{
    const epsilon=.0001;
    const across=sheet(Math.min(1,u+epsilon),t).sub(sheet(Math.max(0,u-epsilon),t));
    const along=sheet(u,Math.min(1,t+epsilon)).sub(sheet(u,Math.max(0,t-epsilon)));
    const normal=across.cross(along).normalize();
    // 厚度沿真实布面法线展开；固定Z偏移会在U形顶端变成零厚度并互相穿过。
    return sheet(u,t).addScaledVector(normal,thickness/2-depth);
  };`;
      assert(source.includes(cache), '原工厂对照必须命中实际围巾局部框架缓存');
      source = source.replace(cache, uncached);
    }
    if (observe) {
      source = source.replace('function scarf(monochrome:boolean) {',
        'function scarf(monochrome:boolean) {const auditStartCalls=auditFrameCalls,auditStartComputations=auditFrameComputations;');
      source = source.replace('const fn=(u:number,t:number,depth=0)=>{', 'const fn=(u:number,t:number,depth=0)=>{auditFrameCalls++;');
      source = source.replace('const normal=across.cross(along).normalize();', 'auditFrameComputations++;const normal=across.cross(along).normalize();');
      const marker = "root.userData.accessory=monochrome?'black-white-scarf':'pastel-scarf';";
      assert(source.includes(marker), '观察两条实际围巾独立的曲面求值次数');
      source = source.replace(marker, `auditScarfFrames.push({monochrome,calls:auditFrameCalls-auditStartCalls,
        computations:auditFrameComputations-auditStartComputations});${marker}`);
      source += '\nlet auditFrameCalls=0,auditFrameComputations=0;export const auditScarfFrames:any[]=[];\n';
    }
    return source;
  };
  try { return { ...loader, api: loader.load(modelFile) }; }
  finally { fs.readFileSync = read; }
}

function snapshot(root) {
  const geometry = crypto.createHash('sha256'), metadata = crypto.createHash('sha256'), materials = crypto.createHash('sha256');
  const textures = new Map();
  const appendArray = array => geometry.update(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
  function describeTexture(texture) {
    if (!texture) return null;
    if (textures.has(texture)) return textures.get(texture);
    const image = texture.image, data = image?.data;
    const description = { name: texture.name, colorSpace: texture.colorSpace, anisotropy: texture.anisotropy,
      wrapS: texture.wrapS, wrapT: texture.wrapT, repeat: texture.repeat.toArray(), offset: texture.offset.toArray(),
      flipY: texture.flipY, channel: texture.channel, minFilter: texture.minFilter, magFilter: texture.magFilter,
      userData: texture.userData, width: image?.width, height: image?.height,
      pixels: data ? crypto.createHash('sha256').update(Buffer.from(data.buffer, data.byteOffset, data.byteLength)).digest('hex') : undefined };
    textures.set(texture, description); return description;
  }
  root.traverse(object => {
    geometry.update(object.name); geometry.update(JSON.stringify(object.matrix.toArray()));
    metadata.update(JSON.stringify({ name: object.name, type: object.type, userData: object.userData,
      castShadow: object.castShadow, receiveShadow: object.receiveShadow, visible: object.visible, renderOrder: object.renderOrder }));
    if (!object.isMesh) return;
    for (const [name, attribute] of Object.entries(object.geometry.attributes)) { geometry.update(name); appendArray(attribute.array); }
    if (object.geometry.index) appendArray(object.geometry.index.array);
    if (object.instanceMatrix) appendArray(object.instanceMatrix.array);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      const values = { name: material.name, type: material.type };
      for (const key of ['roughness', 'metalness', 'bumpScale', 'sheen', 'sheenRoughness', 'specularIntensity', 'envMapIntensity',
        'transparent', 'alphaTest', 'depthWrite', 'side', 'polygonOffset', 'polygonOffsetFactor']) values[key] = material[key];
      for (const key of ['color', 'sheenColor', 'emissive']) if (material[key]) values[key] = material[key].toArray();
      for (const key of ['map', 'bumpMap', 'roughnessMap', 'normalMap']) values[key] = describeTexture(material[key]);
      materials.update(JSON.stringify(values));
    }
  });
  return { geometry: geometry.digest('hex'), metadata: metadata.digest('hex'), materials: materials.digest('hex') };
}

function materialArguments(loader) {
  const { woodSurface, textileSurface } = loader.load('src/lib/scene/materials.ts');
  const { THREE } = loader;
  return [woodSurface('#c4a67e', 37), woodSurface('#e0cbaa', 38), woodSurface('#987652', 39),
    new THREE.MeshStandardMaterial({ color: '#b3936b', metalness: .36, roughness: .58 }),
    new THREE.MeshStandardMaterial({ color: '#f0e6d5', roughness: .74 }), textileSurface('#c6b59d')];
}

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length / 2;
  return { samplesMs: values, minMs: sorted[0], medianMs: (sorted[middle - 1] + sorted[middle]) / 2, maxMs: sorted.at(-1) };
}

(async () => {
  const current = await loadVariant(false), original = await loadVariant(true);
  const newMaterials = materialArguments(current), oldMaterials = materialArguments(original);
  const oldFactory = () => original.api.createEntryAccessories(oldMaterials[1], oldMaterials[3]);
  const newFactory = () => current.api.createEntryAccessories(newMaterials[1], newMaterials[3]);
  const before = oldFactory(), after = newFactory(), oldSnapshot = snapshot(before), newSnapshot = snapshot(after);
  assert.equal(oldSnapshot.geometry, expectedGeometry, '原帽子/围巾/针脚/挂钩完整属性、UV、顶点色、索引及矩阵快照');
  assert.deepEqual(newSnapshot, oldSnapshot, '缓存后所有几何/元数据/材质/程序贴图像素SHA保持原值');
  assert.deepEqual(snapshot(newFactory()), oldSnapshot, '下一配饰实例保持完整快照');
  assert.deepEqual(plain(after.userData), plain(before.userData), '原挂持、拾取和预算审计保持原值');
  const observedOld = await loadVariant(true, true), observedNew = await loadVariant(false, true);
  const makeObserved = loader => loader.api.createEntryAccessories(new loader.THREE.MeshStandardMaterial(), new loader.THREE.MeshStandardMaterial());
  makeObserved(observedOld); makeObserved(observedNew); makeObserved(observedNew);
  assert.deepEqual(plain(observedOld.api.auditScarfFrames), [
    { monochrome: false, calls: 11282, computations: 11282 }, { monochrome: true, calls: 11236, computations: 11236 },
  ], '原两条围巾逐次计算相同曲面框架');
  const perInstance = [{ monochrome: false, calls: 11282, computations: 4821 }, { monochrome: true, calls: 11236, computations: 4777 }];
  assert.deepEqual(plain(observedNew.api.auditScarfFrames), [...perInstance, ...perInstance],
    '两条围巾与下一实例各用独立缓存；精确参数求值数量不变');
  const result = { snapshots: newSnapshot, scarfFrames: perInstance, unchangedScarfCalls: true, cachePerScarfPerInstance: true };
  if (process.argv.includes('--benchmark')) {
    const oldDetails = original.load('src/lib/scene/interiorDetails.ts').addInteriorDetails;
    const newDetails = current.load('src/lib/scene/interiorDetails.ts').addInteriorDetails;
    const makeDetails = (loader, make, args) => {
      const root = new loader.THREE.Group(); root.name = 'upper-home'; make(root, ...args); return root;
    };
    const factories = [['entry-accessories', oldFactory, newFactory],
      ['interior-details', () => makeDetails(original, oldDetails, oldMaterials), () => makeDetails(current, newDetails, newMaterials)]];
    result.cpu = {};
    for (const [name, uncached, cached] of factories) {
      for (let i = 0; i < 2; i++) { uncached(); cached(); }
      const samples = [[], []];
      for (let i = 0; i < 6; i++) for (const index of (i % 2 ? [1, 0] : [0, 1])) {
        const start = performance.now(), root = [uncached, cached][index]();
        samples[index].push(performance.now() - start);
        if (name === 'interior-details') {
          const key = snapshot(root);
          if (!result.detailsSnapshot) result.detailsSnapshot = key;
          else assert.deepEqual(key, result.detailsSnapshot, '实际InteriorDetails完整几何/元数据/材质快照保持原值');
        }
      }
      result.cpu[name] = { original: summarize(samples[0]), cached: summarize(samples[1]) };
    }
    result.environment = 'Node同步生产工厂与原参数；无观察计数器，warmup2、交替重复6；不含加载/渲染/本机GPU帧率';
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
