import * as THREE from 'three';
import { installGroundHazeCandidate, type GroundHazeParameters } from './GroundHazeCandidate';

const activeRoots = new WeakSet<THREE.Object3D>();
const expectedBlend = 'mix(gl_FragColor.rgb, fogColor, groundHazeAmount(vGroundHazeWorldPosition))';

/** 独立散射色实验；原高度积分与基础fog保持，额外颜色不声称物理光照求解。 */
export function installGroundHazeScatteringCandidate(root: THREE.Object3D, options: {
  color: THREE.Color; parameters?: Partial<GroundHazeParameters>; protectedRoots?: readonly THREE.Object3D[];
}) {
  if (!options.color?.isColor || !options.color.toArray().every(value => Number.isFinite(value) && value >= 0 && value <= 1))
    throw new Error('薄雾散射需要有限0至1线性颜色。');
  if (activeRoots.has(root)) throw new Error('同一外景已有散射候选，必须先释放。');
  const before = new Map<THREE.Material, THREE.Material['onBeforeCompile']>();
  root.traverse(object => {
    const material = (object as THREE.Mesh).material;
    for (const value of material ? Array.isArray(material) ? material : [material] : []) before.set(value, value.onBeforeCompile);
  });
  const installed = installGroundHazeCandidate(root, options);
  const held: Array<{ material: THREE.Material; base: THREE.Material['onBeforeCompile'];
    key: THREE.Material['customProgramCacheKey']; hook: THREE.Material['onBeforeCompile'];
    cacheKey: THREE.Material['customProgramCacheKey']; color: THREE.IUniform<THREE.Color> }> = [];
  let patched = 0, skipped = 0, disposed = false;
  const release = () => {
    for (const entry of held) {
      if (entry.material.onBeforeCompile === entry.hook) entry.material.onBeforeCompile = entry.base;
      if (entry.material.customProgramCacheKey === entry.cacheKey) entry.material.customProgramCacheKey = entry.key;
    }
    installed.dispose(); activeRoots.delete(root);
  };
  try {
    for (const [material, original] of before) {
      if (material.onBeforeCompile === original) continue;
      const base = material.onBeforeCompile, key = material.customProgramCacheKey;
      const color = { value: options.color.clone() };
      const hook: THREE.Material['onBeforeCompile'] = function(this: THREE.Material, shader, renderer) {
        base.call(this, shader, renderer);
        if (disposed) return;
        if (shader.fragmentShader.split(expectedBlend).length !== 2) { skipped++; return; }
        shader.uniforms.groundHazeScatterColor = color;
        shader.fragmentShader = shader.fragmentShader.replace('uniform float groundHazeEnabled;',
          'uniform float groundHazeEnabled;\nuniform vec3 groundHazeScatterColor;')
          .replace(expectedBlend, 'mix(gl_FragColor.rgb, groundHazeScatterColor, groundHazeAmount(vGroundHazeWorldPosition))');
        patched++;
      };
      const cacheKey: THREE.Material['customProgramCacheKey'] = function(this: THREE.Material) {
        return `${key.call(this)}:ground-scatter-color-v1:${color.value.toArray().join(',')}`;
      };
      held.push({ material, base, key, hook, cacheKey, color });
      material.onBeforeCompile = hook; material.customProgramCacheKey = cacheKey; material.needsUpdate = true;
    }
    activeRoots.add(root);
  } catch (error) { disposed = true; release(); throw error; }
  return {
    parameters: installed.parameters, color: options.color.clone(),
    stats: () => ({ ...installed.stats(), scatteringMaterials: held.length, scatteringCompilations: patched,
      scatteringSkipped: skipped, scope: '解析高度积分加固定线性散射色，非体积光照；编译hook计数不是GPU program数量。' }),
    dispose() { if (disposed) return; disposed = true; release(); },
  };
}
