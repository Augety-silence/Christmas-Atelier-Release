import * as THREE from 'three';

export interface GroundHazeParameters {
  density: number;
  height: number;
  nearStart: number;
  nearEnd: number;
  maxOpacity: number;
}
export const DEFAULT_GROUND_HAZE: Readonly<GroundHazeParameters> = Object.freeze({
  density: 0.008, height: 1.25, nearStart: 8, nearEnd: 28, maxOpacity: 0.16,
});
type Point = { x: number; y: number; z: number };
type Shader = { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> };

function parameters(input: Partial<GroundHazeParameters> = {}): GroundHazeParameters {
  const p = { ...DEFAULT_GROUND_HAZE, ...input };
  if (!Object.values(p).every(Number.isFinite) || p.density < 0 || p.density > 0.02 ||
      p.height < 0.1 || p.height > 10 || p.nearStart < 0 || p.nearEnd <= p.nearStart ||
      p.nearEnd > 1000 || p.maxOpacity < 0 || p.maxOpacity > 0.35) {
    throw new Error('地表薄雾参数超出有限、低密度候选范围。');
  }
  return p;
}
const finitePoint = (p: Point) => [p.x, p.y, p.z].every(v => Number.isFinite(v) && Math.abs(v) <= 1e6);

// q非负；小量级用泰勒式避免1-exp(-q)的抵消，不把斜视近水平线除以dy。
function phi(q: number) {
  return q < 0.001 ? 1 - q / 2 + q * q / 6 - q * q * q / 24 : -Math.expm1(-q) / q;
}

/** 对整段射线积分exp(-max(y,0)/height)，返回米；不是端点高度近似。 */
export function groundHazeHeightIntegral(camera: Point, surface: Point, height = DEFAULT_GROUND_HAZE.height) {
  if (!finitePoint(camera) || !finitePoint(surface) || !Number.isFinite(height) || height < 0.1 || height > 10) return 0;
  const distance = Math.hypot(surface.x - camera.x, surface.y - camera.y, surface.z - camera.z);
  if (!(distance <= 1e6)) return 0;
  const a = Math.min(camera.y, surface.y), b = Math.max(camera.y, surface.y);
  if (b <= 0) return distance;
  if (a >= 0) return distance * Math.exp(-a / height) * phi((b - a) / height);
  return distance * (-a + b * phi(b / height)) / (b - a);
}

/** 近景淡入是艺术权重；先算真实高度积分，再独立控制近处与不透明度上限。 */
export function groundHazeOpacity(camera: Point, surface: Point, input: Partial<GroundHazeParameters> = {}) {
  const p = parameters(input);
  if (!finitePoint(camera) || !finitePoint(surface)) return 0;
  const distance = Math.hypot(surface.x - camera.x, surface.y - camera.y, surface.z - camera.z);
  const integral = groundHazeHeightIntegral(camera, surface, p.height);
  const fade = THREE.MathUtils.smoothstep(distance, p.nearStart, p.nearEnd);
  return Math.min(p.maxOpacity, -Math.expm1(-p.density * integral) * fade);
}

// 固定r170原文。previous hook之后检查；未知fog/project chunk或替换fog的山体hook保守跳过。
const expectedChunks = {
  fog_pars_vertex: '#ifdef USE_FOG\n\tvarying float vFogDepth;\n#endif',
  fog_vertex: '#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n#endif',
  fog_pars_fragment: '#ifdef USE_FOG\n\tuniform vec3 fogColor;\n\tvarying float vFogDepth;\n\t#ifdef FOG_EXP2\n\t\tuniform float fogDensity;\n\t#else\n\t\tuniform float fogNear;\n\t\tuniform float fogFar;\n\t#endif\n#endif',
  fog_fragment: '#ifdef USE_FOG\n\t#ifdef FOG_EXP2\n\t\tfloat fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );\n\t#else\n\t\tfloat fogFactor = smoothstep( fogNear, fogFar, vFogDepth );\n\t#endif\n\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );\n#endif',
  project_vertex: 'vec4 mvPosition = vec4( transformed, 1.0 );\n#ifdef USE_BATCHING\n\tmvPosition = batchingMatrix * mvPosition;\n#endif\n#ifdef USE_INSTANCING\n\tmvPosition = instanceMatrix * mvPosition;\n#endif\nmvPosition = modelViewMatrix * mvPosition;\ngl_Position = projectionMatrix * mvPosition;',
};
const fragmentParameters = `
#ifdef USE_FOG
varying vec3 vGroundHazeWorldPosition;
uniform vec4 groundHazeParams;
uniform float groundHazeCap;
uniform float groundHazeEnabled;
float groundHazePhi(float q) {
  if (q < 0.001) return 1.0 - q * 0.5 + q * q / 6.0 - q * q * q / 24.0;
  return (1.0 - exp(-q)) / q;
}
float groundHazeIntegral(float distance, float y0, float y1, float height) {
  float a = min(y0, y1), b = max(y0, y1);
  if (b <= 0.0) return distance;
  if (a >= 0.0) return distance * exp(-a / height) * groundHazePhi((b - a) / height);
  return distance * (-a + b * groundHazePhi(b / height)) / (b - a);
}
float groundHazeAmount(vec3 surface) {
  float distance = length(surface - cameraPosition);
  if (!(distance >= 0.0 && distance <= 1000000.0) ||
      !all(lessThanEqual(abs(cameraPosition), vec3(1000000.0))) ||
      !all(lessThanEqual(abs(surface), vec3(1000000.0)))) return 0.0;
  float integral = groundHazeIntegral(distance, cameraPosition.y, surface.y, groundHazeParams.y);
  float fade = smoothstep(groundHazeParams.z, groundHazeParams.w, distance);
  return min(groundHazeCap, (1.0 - exp(-groundHazeParams.x * integral)) * fade);
}
#endif
`;
const vertexPosition = `
#ifdef USE_FOG
vec4 groundHazeWorld = vec4(transformed, 1.0);
#ifdef USE_BATCHING
groundHazeWorld = batchingMatrix * groundHazeWorld;
#endif
#ifdef USE_INSTANCING
groundHazeWorld = instanceMatrix * groundHazeWorld;
#endif
vGroundHazeWorldPosition = (modelMatrix * groundHazeWorld).xyz;
#endif
`;
const extraFog = `
#ifdef USE_FOG
if (groundHazeEnabled > 0.5) {
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, groundHazeAmount(vGroundHazeWorldPosition));
}
#endif
`;

/** 纯源码候选；不修改输入shader或任何THREE全局chunk。 */
export function patchGroundHazeShader(source: Pick<Shader, 'vertexShader' | 'fragmentShader'>) {
  const unchanged = (reason: string) => ({ ...source, patched: false, reason });
  if (THREE.REVISION !== '170') return unchanged('unknown-three-revision');
  for (const key of Object.keys(expectedChunks) as Array<keyof typeof expectedChunks>) {
    if (THREE.ShaderChunk[key] !== expectedChunks[key]) return unchanged(`unknown-${key}-chunk`);
  }
  const count = (text: string, token: string) => text.split(token).length - 1;
  for (const key of ['fog_pars_vertex', 'fog_vertex', 'project_vertex']) {
    if (count(source.vertexShader, `#include <${key}>`) !== 1) return unchanged(`unknown-${key}-source`);
  }
  for (const key of ['fog_pars_fragment', 'fog_fragment']) {
    if (count(source.fragmentShader, `#include <${key}>`) !== 1) return unchanged(`unknown-${key}-source`);
  }
  if (/GroundHaze|groundHaze|#\s*(?:define|undef)\s+(?:USE_FOG|FOG_EXP2|fog\w*|cameraPosition|transformed|mvPosition|model\w*Matrix|instanceMatrix|batchingMatrix)\b/.test(source.vertexShader + source.fragmentShader) ||
      /\b(?:gl_Position|mvPosition|transformed|modelMatrix|modelViewMatrix|instanceMatrix|batchingMatrix)\s*(?:[+*/-])?=/.test(source.vertexShader) ||
      /\b(?:fogColor|fogDensity|vFogDepth)\s*(?:[+*/-])?=/.test(source.fragmentShader)) return unchanged('unknown-fog-or-position-override');
  return {
    vertexShader: source.vertexShader.replace('#include <fog_pars_vertex>', '#include <fog_pars_vertex>\n#ifdef USE_FOG\nvarying vec3 vGroundHazeWorldPosition;\n#endif')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n' + vertexPosition),
    fragmentShader: source.fragmentShader.replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\n' + fragmentParameters)
      .replace('#include <fog_fragment>', '#include <fog_fragment>\n' + extraFog),
    patched: true, reason: null,
  };
}

type Hook = THREE.Material['onBeforeCompile'];
type CacheKey = THREE.Material['customProgramCacheKey'];
type State = {
  holds: number; enabled: boolean; config: string; generation: number; previous: Hook; previousKey: CacheKey;
  hook: Hook; key: CacheKey; hookDescriptor?: PropertyDescriptor; keyDescriptor?: PropertyDescriptor;
  uniforms: { groundHazeParams: THREE.IUniform<THREE.Vector4>; groundHazeCap: THREE.IUniform<number>; groundHazeEnabled: THREE.IUniform<number> };
  patched: number; skipped: Record<string, number>;
};
const installed = new WeakMap<THREE.Material, State>();
let nextGeneration = 0;
const protectedName = /window|glass|doorway|bulb|lamp|lantern|candle|fire|flame|glow|memory|photo/i;
const restoreProperty = (object: object, key: string, descriptor?: PropertyDescriptor) => {
  if (descriptor) Object.defineProperty(object, key, descriptor); else Reflect.deleteProperty(object, key);
};

/** 只给明确的world根安装候选；共享保护材质整项排除，不复制材质或资源。 */
export function installGroundHazeCandidate(worldRoot: THREE.Object3D, options: {
  parameters?: Partial<GroundHazeParameters>; protectedRoots?: readonly THREE.Object3D[];
} = {}) {
  const p = parameters(options.parameters), config = JSON.stringify(p);
  const protectedMaterials = new Set<THREE.Material>();
  const values = (object: THREE.Object3D) => {
    const material = (object as THREE.Mesh).material;
    return material ? Array.isArray(material) ? material : [material] : [];
  };
  for (const root of options.protectedRoots ?? []) root.traverse(object => values(object).forEach(material => protectedMaterials.add(material)));
  const owners = new Map<THREE.Material, THREE.Object3D[]>();
  worldRoot.traverse(object => {
    for (const material of values(object)) {
      const list = owners.get(material) ?? []; list.push(object); owners.set(material, list);
      let parent: THREE.Object3D | null = object;
      while (parent) {
        if (protectedName.test(parent.name)) { protectedMaterials.add(material); break; }
        if (parent === worldRoot) break; parent = parent.parent;
      }
    }
  });
  const eligible: THREE.MeshStandardMaterial[] = [], excluded: Record<string, number> = {};
  for (const material of owners.keys()) {
    const m = material as THREE.MeshStandardMaterial;
    const reason = protectedMaterials.has(m) ? 'protected-or-shared-material' :
      !m.isMeshStandardMaterial || (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial ? 'not-standard' :
      m.transparent || m.opacity !== 1 || !m.depthWrite || m.blending !== THREE.NormalBlending ? 'transparent-or-special-blend' :
      !m.fog ? 'fog-disabled' : m.emissive.r !== 0 || m.emissive.g !== 0 || m.emissive.b !== 0 ? 'emissive' : null;
    if (reason) excluded[reason] = (excluded[reason] ?? 0) + 1; else eligible.push(m);
  }
  // 先检查全部共享状态再安装，避免参数冲突只修改一半材质。
  for (const material of eligible) {
    const state = installed.get(material);
    if (state && state.config !== config) throw new Error('同一材质已持有不同地表薄雾参数；先释放原候选。');
    if (state && (material.onBeforeCompile !== state.hook || material.customProgramCacheKey !== state.key)) {
      throw new Error('候选持有期间外部修改了材质hook或缓存键，不能再次覆盖。');
    }
  }
  const held: Array<{ material: THREE.Material; state: State }> = [];
  for (const material of eligible) {
    let state = installed.get(material);
    if (!state) {
      const previous = material.onBeforeCompile, previousKey = material.customProgramCacheKey;
      state = { holds: 0, enabled: true, config, generation: ++nextGeneration, previous, previousKey, hook: previous, key: previousKey,
        hookDescriptor: Object.getOwnPropertyDescriptor(material, 'onBeforeCompile'), keyDescriptor: Object.getOwnPropertyDescriptor(material, 'customProgramCacheKey'),
        uniforms: { groundHazeParams: { value: new THREE.Vector4(p.density, p.height, p.nearStart, p.nearEnd) }, groundHazeCap: { value: p.maxOpacity }, groundHazeEnabled: { value: 1 } },
        patched: 0, skipped: {} };
      const active = state;
      active.hook = function(shader, renderer) {
        previous.call(this, shader, renderer);
        if (!active.enabled) return;
        const result = patchGroundHazeShader(shader);
        if (!result.patched) { const reason = result.reason ?? 'unknown'; active.skipped[reason] = (active.skipped[reason] ?? 0) + 1; return; }
        shader.vertexShader = result.vertexShader; shader.fragmentShader = result.fragmentShader;
        Object.assign(shader.uniforms, active.uniforms); active.patched++;
      };
      active.key = function() {
        const base = previousKey === THREE.Material.prototype.customProgramCacheKey ? previous.toString() : previousKey.call(this);
        // 重装必须使用新key：旧缓存shader持有已归零的enabled uniform，不能复用另一安装的uniform对象。
        return active.enabled ? `${base}:ground-height-haze-r170-v1:${active.generation}:${config}:${previous.toString()}` : base;
      };
      material.onBeforeCompile = active.hook; material.customProgramCacheKey = active.key;
      material.needsUpdate = true; installed.set(material, active);
    }
    state.holds++; held.push({ material, state });
  }
  let disposed = false;
  return {
    parameters: Object.freeze({ ...p }),
    stats: () => ({ worldMaterials: owners.size, eligibleMaterials: held.length, eligibleObjects: eligible.reduce((sum, m) => sum + (owners.get(m)?.length ?? 0), 0),
      excluded: { ...excluded }, patchedCompilations: held.reduce((sum, item) => sum + item.state.patched, 0),
      skippedCompilations: held.reduce((sum, item) => sum + Object.values(item.state.skipped).reduce((a, b) => a + b, 0), 0),
      skippedReasons: held.flatMap(item => Object.entries(item.state.skipped).map(([reason, count]) => ({ material: item.material.name, reason, count }))),
      hookCountersIncludeSyntheticFactorySamples: true,
      addedDraws: 0, addedGeometry: 0, addedTextures: 0 }),
    dispose() {
      if (disposed) return; disposed = true;
      for (const { material, state } of held) {
        if (--state.holds > 0) continue;
        state.enabled = false; state.uniforms.groundHazeEnabled.value = 0;
        if (material.onBeforeCompile === state.hook) restoreProperty(material, 'onBeforeCompile', state.hookDescriptor);
        if (material.customProgramCacheKey === state.key) restoreProperty(material, 'customProgramCacheKey', state.keyDescriptor);
        installed.delete(material); material.needsUpdate = true;
      }
    },
  };
}
