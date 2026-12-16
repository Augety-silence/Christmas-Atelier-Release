import * as THREE from 'three';

const activeRoots = new WeakSet<THREE.Object3D>();
const surfaceNames = ['landscape-snow-ground', 'exploration-two-bank-walking-trails', 'neighbour-snow-footpath'] as const;
const lightingToken = '#include <lights_physical_fragment>';
const projectToken = '#include <project_vertex>';

export interface NaturalFootprintLayout {
  centers: THREE.Vector2[];
  inverses: THREE.Vector4[];
  bounds: THREE.Vector4;
  firstZ: number;
  stepZ: number;
  sample(x: number, z: number): number;
}

const smoothUnion = (a: number, b: number) => {
  const h = THREE.MathUtils.clamp(.5 + .5 * (b - a) / .14, 0, 1);
  return THREE.MathUtils.lerp(b, a, h) - .14 * h * (1 - h);
};
function bootDistance(x: number, y: number, index: number) {
  const side = index % 2 === 0 ? -1 : 1;
  const toe = (Math.hypot((x - side * .055) / .69, (y - .25) / .63) - 1) * .63;
  const heel = (Math.hypot((x + side * .025) / .44, (y + .59) / .31) - 1) * .31;
  return smoothUnion(toe, heel) + .012 * Math.sin(y * 9 + index * 1.7) * Math.sin(x * 7 + .4);
}

/** 世界XZ取原36印的完整二维逆变换；没有重种路径、改变足距或拟合新薄面。 */
export function createNaturalFootprintLayout(prints: readonly THREE.Mesh[]): NaturalFootprintLayout {
  if (prints.length !== 36) throw new Error('自然雪印要求原36个脚步。');
  const centers: THREE.Vector2[] = [], inverses: THREE.Vector4[] = [];
  const box = new THREE.Box2();
  for (const [index, print] of prints.entries()) {
    const e = print.matrixWorld.elements, a = e[0] * .11, b = e[4] * .11;
    const c = e[2] * .11, d = e[6] * .11, determinant = a * d - b * c;
    if (!e.every(Number.isFinite) || Math.abs(determinant) < 1e-8) throw new Error('原雪印世界XZ变换退化。');
    centers.push(new THREE.Vector2(e[12], e[14]));
    inverses.push(new THREE.Vector4(d / determinant, -b / determinant, -c / determinant, a / determinant));
    // 鞋形位于原印归一化方框内，保守检查包含抗锯齿边缘的1.12倍方框。
    for (const u of [-1.12, 1.12]) for (const v of [-1.12, 1.12])
      box.expandByPoint(new THREE.Vector2(e[12] + a * u + b * v, e[14] + c * u + d * v));
    if (index && !(centers[index - 1].y > centers[index].y)) throw new Error('原雪印Z序列应朝木屋递减。');
  }
  const firstZ = centers[0].y, stepZ = (firstZ - centers[35].y) / 35;
  if (!(stepZ > .1 && stepZ < .5) || centers.some((p, i) => Math.abs(p.y - (firstZ - i * stepZ)) > 1e-7))
    throw new Error('自然雪印只接受原等距Z脚步，不能把最近3步查询用于其它路径。');
  for (const [i, print] of prints.entries()) {
    const e = print.matrixWorld.elements;
    if ((Math.abs(e[2]) + Math.abs(e[6])) * .11 * 1.12 >= stepZ * 1.5)
      throw new Error('原印Z半径超出最近3步的严格覆盖范围。');
    if (!Number.isFinite(inverses[i].length())) throw new Error('脚步逆矩阵无效。');
  }
  return { centers, inverses, bounds: new THREE.Vector4(box.min.x, box.min.y, box.max.x, box.max.y), firstZ, stepZ,
    sample(x, z) {
      if (x < box.min.x || x > box.max.x || z < box.min.y || z > box.max.y) return 0;
      const nearest = THREE.MathUtils.clamp(Math.floor((firstZ - z) / stepZ + .5), 0, 35);
      let coverage = 0;
      for (let i = Math.max(0, nearest - 1); i <= Math.min(35, nearest + 1); i++) {
        const inverse = inverses[i], dx = x - centers[i].x, dz = z - centers[i].y;
        const distance = bootDistance(inverse.x * dx + inverse.y * dz, inverse.z * dx + inverse.w * dz, i);
        coverage = Math.max(coverage, 1 - THREE.MathUtils.smoothstep(distance, -.025, .025));
      }
      return coverage;
    } };
}

const fragmentParameters = `
varying vec3 vNaturalFootWorld;
uniform vec2 naturalFootCenters[36];
uniform vec4 naturalFootInverse[36];
uniform vec4 naturalFootBounds;
uniform vec2 naturalFootZSteps;
uniform float naturalFootEnabled;
uniform float naturalFootStrength;
float naturalFootDistance(vec2 p, int index) {
  float side = mod(float(index), 2.0) < 0.5 ? -1.0 : 1.0;
  float toe = (length((p - vec2(side * 0.055, 0.25)) / vec2(0.69, 0.63)) - 1.0) * 0.63;
  float heel = (length((p - vec2(-side * 0.025, -0.59)) / vec2(0.44, 0.31)) - 1.0) * 0.31;
  float h = clamp(0.5 + 0.5 * (heel - toe) / 0.14, 0.0, 1.0);
  return mix(heel, toe, h) - 0.14 * h * (1.0 - h)
    + 0.012 * sin(p.y * 9.0 + float(index) * 1.7) * sin(p.x * 7.0 + 0.4);
}
float naturalFootCoverage() {
  vec2 world = vNaturalFootWorld.xz;
  // 在任何逐片元bounds/nearest分支前取得连续世界坐标差分。
  vec2 worldDx = dFdx(world);
  vec2 worldDy = dFdy(world);
  if (naturalFootEnabled < 0.5 || world.x < naturalFootBounds.x || world.y < naturalFootBounds.y
    || world.x > naturalFootBounds.z || world.y > naturalFootBounds.w) return 0.0;
  int nearest = int(clamp(floor((naturalFootZSteps.x - world.y) / naturalFootZSteps.y + 0.5), 0.0, 35.0));
  float coverage = 0.0;
  for (int nearby = -1; nearby <= 1; nearby++) {
    int index = nearest + nearby;
    if (index < 0 || index >= 36) continue;
    vec2 delta = world - naturalFootCenters[index];
    vec4 inverse = naturalFootInverse[index];
    vec2 p = vec2(dot(inverse.xy, delta), dot(inverse.zw, delta));
    float distance = naturalFootDistance(p, index);
    // 对同一鞋index的距离场差分；nearest切换时不能对不同鞋距离求屏幕导数。
    vec2 pDx = vec2(dot(inverse.xy, worldDx), dot(inverse.zw, worldDx));
    vec2 pDy = vec2(dot(inverse.xy, worldDy), dot(inverse.zw, worldDy));
    float distanceDx = naturalFootDistance(p + pDx, index) - distance;
    float distanceDy = naturalFootDistance(p + pDy, index) - distance;
    float aa = max(0.025, (abs(distanceDx) + abs(distanceDy)) * 1.1);
    coverage = max(coverage, 1.0 - smoothstep(-aa, aa, distance));
  }
  return coverage;
}
`;

/** 原地表/两雪路自己的不透明片元染出鞋形；不创建覆盖面，也不声称雪坑几何。 */
export function installNaturalFootprints(root: THREE.Object3D) {
  if (activeRoots.has(root)) throw new Error('同一外景不能重复安装自然雪印。');
  const group = root.getObjectByName('snow-footprints');
  if (!group || group.children.length !== 36) throw new Error('自然雪印需要原36印组。');
  const prints = group.children as THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>[];
  const printMaterial = prints[0].material;
  if (!printMaterial?.isMeshStandardMaterial || !printMaterial.transparent || printMaterial.opacity !== .32 || prints.some(p =>
    !p.isMesh || p.material !== printMaterial || p.geometry.type !== 'CircleGeometry' ||
    p.geometry.parameters.radius !== .11 || p.geometry.parameters.segments !== 64))
    throw new Error('自然雪印仅接受原Circle64、半径0.11米及共享透明印色。');
  root.updateWorldMatrix(true, true);
  const surfaces = surfaceNames.map(name => {
    const mesh = root.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    if (!mesh?.isMesh || !mesh.geometry.attributes.position || !mesh.geometry.attributes.normal ||
      !mesh.material?.isMeshStandardMaterial || mesh.material.transparent || !mesh.material.depthWrite)
      throw new Error('自然雪印需要原地表和两条不透明真实雪路：' + name);
    return mesh;
  });
  const layout = createNaturalFootprintLayout(prints), originalVisibility = prints.map(p => p.visible);
  const expectedVisibility = originalVisibility.slice(), originals = surfaces.map(p => p.material);
  const owned: THREE.MeshStandardMaterial[] = [], attempted = new Set<THREE.Material>();
  const enabled = { value: 1 }, strength = { value: .20 };
  let finished = false, report: { restored: boolean; pending: boolean; conflicts: string[]; disposedMaterials: number } | undefined;
  let compilations = 0;
  activeRoots.add(root);
  const restore = (options: { throwOnConflict?: boolean } = {}) => {
    if (finished) return report!;
    const conflicts: string[] = [];
    surfaces.forEach((p, i) => {
      try { if (p.material === owned[i]) p.material = originals[i];
        else if (p.material !== originals[i]) conflicts.push('第三方替换雪面材质：' + p.name); }
      catch (cause) { conflicts.push('归还雪面材质失败：' + String(cause)); }
    });
    prints.forEach((p, i) => {
      try { if (p.visible === expectedVisibility[i]) p.visible = originalVisibility[i];
        else if (p.visible !== originalVisibility[i]) conflicts.push('第三方替换原印可见性：' + i); }
      catch (cause) { conflicts.push('归还原印可见性失败：' + String(cause)); }
    });
    const attached = new Set<THREE.Material>();
    root.traverse(o => { const m = (o as THREE.Mesh).material;
      for (const value of m ? (Array.isArray(m) ? m : [m]) : []) if (owned.includes(value as THREE.MeshStandardMaterial)) attached.add(value); });
    for (const material of owned) if (!attached.has(material) && !attempted.has(material)) {
      attempted.add(material); try { material.dispose(); } catch (cause) { conflicts.push('释放自有雪面材质失败：' + String(cause)); }
    }
    const ownedVisibilityPending = prints.some((p, i) => p.visible === expectedVisibility[i] && p.visible !== originalVisibility[i]);
    finished = attempted.size === owned.length && attached.size === 0 && !ownedVisibilityPending;
    if (finished) activeRoots.delete(root);
    report = { restored: finished && surfaces.every((p, i) => p.material === originals[i]) &&
      prints.every((p, i) => p.visible === originalVisibility[i]), pending: !finished, conflicts, disposedMaterials: attempted.size };
    if ((report.pending || conflicts.length) && options.throwOnConflict !== false)
      throw Object.assign(new Error(conflicts.join('；') || '自然雪印材质尚被目标持有。'), { report, restore });
    return report;
  };
  try {
    for (const [i, original] of originals.entries()) {
      const material = original.clone(); owned.push(material);
      const compile = original.onBeforeCompile;
      const key = original.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey
        ? compile.toString() : original.customProgramCacheKey();
      // 世界切换更新原Color；候选直接持有同一Color，不拷贝固定颜色或改原对象。
      material.color = original.color; material.emissive = original.emissive; material.userData = original.userData;
      material.name = original.name + ':natural-footprints';
      material.onBeforeCompile = function(shader, renderer) {
        compile.call(original, shader, renderer);
        if (shader.vertexShader.split(projectToken).length !== 2 || shader.fragmentShader.split(lightingToken).length !== 2)
          throw new Error('自然雪印需要唯一世界位置/物理光照插入点。');
        shader.uniforms.naturalFootCenters = { value: layout.centers };
        shader.uniforms.naturalFootInverse = { value: layout.inverses };
        shader.uniforms.naturalFootBounds = { value: layout.bounds };
        shader.uniforms.naturalFootZSteps = { value: new THREE.Vector2(layout.firstZ, layout.stepZ) };
        shader.uniforms.naturalFootEnabled = enabled; shader.uniforms.naturalFootStrength = strength;
        shader.vertexShader = 'varying vec3 vNaturalFootWorld;\n' + shader.vertexShader.replace(projectToken,
          `${projectToken}\nvNaturalFootWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
        shader.fragmentShader = fragmentParameters + shader.fragmentShader.replace(lightingToken,
          `float naturalFootWeight = naturalFootCoverage();
diffuseColor.rgb *= 1.0 - naturalFootStrength * naturalFootWeight;
roughnessFactor = min(1.0, roughnessFactor + 0.025 * naturalFootWeight);
${lightingToken}`);
        compilations++;
      };
      material.customProgramCacheKey = () => key + ':natural-footprints-surface-v1'; material.needsUpdate = true;
      surfaces[i].material = material;
      if (surfaces[i].material !== material) throw new Error('安装自然雪印时雪面材质被替换。');
    }
    prints.forEach((p, i) => { expectedVisibility[i] = false; p.visible = false;
      if (p.visible) throw new Error('原圆印未能隐藏。'); });
  } catch (cause) {
    const result = restore({ throwOnConflict: false });
    if (result.pending) throw Object.assign(new Error('自然雪印安装失败，归还尚未完成。', { cause }), { report: result, restore });
    throw cause;
  }
  return { layout, surfaces, materials: owned, sourceMaterials: originals, prints, enabled, strength,
    setEnabled(value: boolean) {
      if (finished) throw new Error('自然雪印已归还。');
      prints.forEach((p, i) => { if (p.visible !== expectedVisibility[i]) throw new Error('第三方修改原印可见性。');
        expectedVisibility[i] = value ? false : originalVisibility[i]; p.visible = expectedVisibility[i]; });
      enabled.value = value ? 1 : 0;
    }, restore, status: () => report ?? { restored: false, pending: true, conflicts: [], disposedMaterials: attempted.size },
    stats: () => ({ prints: 36, surfaceMaterials: owned.length, shaderCompilations: compilations, addedDraws: 0,
      addedTriangles: 0, addedTextures: 0, addedMaterials: owned.length, hiddenOriginalPrintTriangles: 2304,
      maximumBootTestsPerFragmentInTrackBounds: 3, geometryAndNormalsChanged: false,
      maximumDistanceEvaluationsPerFragmentInTrackBounds: 9,
      physicalDepression: false, scope: '原真实雪面片元鞋形压色；没有新透明覆盖面、坑壁或雪脊，暖光与薄雾继续经原物理材质计算。' }) };
}
