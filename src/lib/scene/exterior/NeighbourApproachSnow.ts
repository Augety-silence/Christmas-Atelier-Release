import * as THREE from 'three';

type SnowPath = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
interface Plane { x: number; z: number; c: number }
const applied = new WeakMap<THREE.Material, { path: SnowPath; main: SnowPath; state: NeighbourApproachSnowState }>();
export interface NeighbourApproachSnowState {
  enabled: { value: number };
  join: number;
  entry: number;
  restore: number;
  mainTriangle: number;
  across: Plane;
  width: Plane;
  attributeBytes: number;
  setEnabled(value: boolean): void;
}

/** 当前SnowTrailBlend在map前保存主路core；只接受可复核的常量RGB前置变色。 */
function mainCoreColor(main: SnowPath, renderer: THREE.WebGLRenderer) {
  // 当前标准hook只读取这三项；该合成对象不支持读取其它程序配置的任意hook。
  const shader = { uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
    vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader } as Parameters<THREE.MeshStandardMaterial['onBeforeCompile']>[0];
  shader.uniforms.diffuse.value = main.material.color;
  main.material.onBeforeCompile.call(main.material, shader, renderer);
  const marker = 'vec3 snowTrailCenterDiffuse = diffuseColor.rgb;';
  const start = 'vec4 diffuseColor = vec4( diffuse, opacity );';
  const fragment = shader.fragmentShader.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, match => match.replace(/[^\r\n]/g, ' '));
  if (fragment.split(marker).length !== 2 || fragment.split(start).length !== 2
    || fragment.indexOf(marker) > fragment.indexOf('#include <map_fragment>'))
    throw new Error('路头颜色继承需要当前主路map前core保存顺序');
  const prefix = fragment.slice(fragment.indexOf(start) + start.length, fragment.indexOf(marker));
  if (/\b(?:if|for|while|switch)\s*\(/.test(prefix))
    throw new Error('主路core前置控制流不受支持，无法按常量RGB顺序解释');
  const color = (shader.uniforms.diffuse.value as THREE.Color).clone();
  const operation = /diffuseColor\.rgb\s*(\*=|\+=|=)\s*vec3\(\s*([\d.eE+\-]+)\s*(?:,\s*([\d.eE+\-]+)\s*,\s*([\d.eE+\-]+)\s*)?\)\s*;/g;
  let match: RegExpExecArray | null;
  while ((match = operation.exec(prefix))) {
    const values = [Number(match[2]), Number(match[3] ?? match[2]), Number(match[4] ?? match[2])];
    if (values.some(value => !Number.isFinite(value))) throw new Error('主路core常量RGB必须有限');
    const original = color.toArray();
    color.setRGB(...values.map((value, i) => match![1] === '*=' ? original[i] * value
      : match![1] === '+=' ? original[i] + value : value) as [number, number, number]);
  }
  if (/diffuseColor\.(?:rgb|r|g|b)\b/.test(prefix.replace(operation, '')))
    throw new Error('主路core前置变色只支持常量vec3赋值、乘法或加法');
  return color;
}

/** 沿真实旧雪路的首个交叠三角面延拓跨向，片元中再计算边缘压实权重。 */
export function applyNeighbourApproachSnow(path: SnowPath, main: SnowPath) {
  const material = path.material, previous = applied.get(material);
  if (previous) {
    if (previous.path !== path || previous.main !== main) throw new Error('近邻路头雪面已绑定另一组道路');
    return previous.state;
  }
  const p = path.geometry.getAttribute('position'), mp = main.geometry.getAttribute('position');
  const cross = main.geometry.getAttribute('snowTrailCross'), index = main.geometry.index;
  if (p?.count !== 130 || !index || mp?.count !== 975 || cross?.count !== 975
    || !material.userData.neighbourSnowSurface || !material.map || !main.material.map
    || material.map.source !== main.material.map.source || !material.color.equals(main.material.color))
    throw new Error('近邻路头需要现有同源雪色、原65行双列近邻路与325点主木屋连接路');
  path.updateWorldMatrix(true, false); main.updateWorldMatrix(true, false);
  const point = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number, matrix: THREE.Matrix4) =>
    new THREE.Vector3().fromBufferAttribute(attribute, i).applyMatrix4(matrix);
  const start = point(p, 0, path.matrixWorld).add(point(p, 1, path.matrixWorld)).multiplyScalar(.5);
  let selected: { id: number; points: THREE.Vector3[]; ids: number[] } | undefined;
  for (let offset = 3072; offset < index.count; offset += 3) {
    const ids = [0, 1, 2].map(i => index.getX(offset + i)), points = ids.map(i => point(mp, i, main.matrixWorld));
    const [a, b, c] = points, d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(d) < 1e-12) continue;
    const u = ((b.z - c.z) * (start.x - c.x) + (c.x - b.x) * (start.z - c.z)) / d;
    const v = ((c.z - a.z) * (start.x - c.x) + (a.x - c.x) * (start.z - c.z)) / d;
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) { selected = { id: offset / 3, points, ids }; break; }
  }
  if (!selected) throw new Error('近邻路头未落在原主木屋连接路三角面');
  const plane = (values: number[]): Plane => {
    const [a, b, c] = selected.points, [va, vb, vc] = values;
    const determinant = (b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z);
    const x = ((vb-va)*(c.z-a.z)-(vc-va)*(b.z-a.z))/determinant;
    const z = ((b.x-a.x)*(vc-va)-(c.x-a.x)*(vb-va))/determinant;
    return { x, z, c: va-x*a.x-z*a.z };
  };
  const acrossPlane = plane(selected.ids.map(i => cross.getX(i))), widthPlane = plane(selected.ids.map(i => cross.getY(i)));
  const distances: number[] = [], centers: THREE.Vector3[] = []; let distance = 0;
  for (let row = 0; row < 65; row++) {
    const center = point(p, row*2, path.matrixWorld).add(point(p, row*2+1, path.matrixWorld)).multiplyScalar(.5);
    if (row) distance += Math.hypot(center.x-centers[row-1].x, center.z-centers[row-1].z);
    centers.push(center); distances.push(distance);
  }
  const join = Math.fround(distances[16]), values: number[] = [];
  for (let row = 0; row < 65; row++) for (const side of [0, 1]) {
    const q = point(p, row*2+side, path.matrixWorld);
    values.push(Math.min(distances[row], join), THREE.MathUtils.clamp(acrossPlane.x*q.x+acrossPlane.z*q.z+acrossPlane.c, -2, 2),
      THREE.MathUtils.clamp(widthPlane.x*q.x+widthPlane.z*q.z+widthPlane.c, .1, 1));
  }
  const attribute = new THREE.Float32BufferAttribute(values, 3);
  path.geometry.setAttribute('neighbourApproachGrounding', attribute);
  const enabled = { value: 1 }, state: NeighbourApproachSnowState = { enabled, join, entry: .75, restore: 2,
    mainTriangle: selected.id, across: acrossPlane, width: widthPlane, attributeBytes: attribute.array.byteLength,
    setEnabled(value) { enabled.value = value ? 1 : 0; } };
  const previousCompile = material.onBeforeCompile, previousKey = material.customProgramCacheKey;
  material.onBeforeCompile = function(shader, renderer) {
    previousCompile.call(this, shader, renderer);
    const map = 'vec3 neighbourSnowDiffuse = neighbourSnowColor * texture2D(neighbourSnowMap, neighbourWorldMapUv).rgb;';
    const rough = 'roughnessFactor = mix(neighbourSnowSurfaceRoughness, roughness, neighbourCompaction);';
    const bump = 'dHdxy_fwd() * (1.0 - neighbourCompaction)';
    for (const patch of [map, rough, bump]) if (shader.fragmentShader.split(patch).length !== 2)
      throw new Error('近邻路头雪面需要唯一匹配现有真实雪面hook');
    if (shader.vertexShader.split('#include <project_vertex>').length !== 2) throw new Error('近邻路头缺少唯一顶点投影位置');
    shader.uniforms.neighbourApproachEnabled = enabled;
    shader.uniforms.neighbourApproachJoin = { value: join };
    shader.uniforms.neighbourApproachCenterColor = { value: material.color };
    shader.uniforms.neighbourApproachMainCoreColor = { value: mainCoreColor(main, renderer) };
    shader.uniforms.neighbourApproachMainRoughness = { value: main.material.roughness };
    shader.vertexShader = 'attribute vec3 neighbourApproachGrounding;\nvarying vec3 vNeighbourApproachGrounding;\n'
      + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvNeighbourApproachGrounding = neighbourApproachGrounding;');
    shader.fragmentShader = `varying vec3 vNeighbourApproachGrounding;
uniform float neighbourApproachEnabled;
uniform float neighbourApproachJoin;
uniform vec3 neighbourApproachCenterColor;
uniform vec3 neighbourApproachMainCoreColor;
uniform float neighbourApproachMainRoughness;
` + shader.fragmentShader.replace(map, `vec3 neighbourSnowTexel = texture2D(neighbourSnowMap, neighbourWorldMapUv).rgb;
vec3 neighbourSnowDiffuse = neighbourSnowColor * neighbourSnowTexel;
float neighbourFront = clamp(neighbourApproachEnabled, 0.0, 1.0)
  * (1.0 - smoothstep(neighbourApproachJoin - 2.0, neighbourApproachJoin, vNeighbourApproachGrounding.x));
float neighbourEntry = smoothstep(0.0, 0.75, vNeighbourApproachGrounding.x);
if (neighbourFront > 0.0) {
  float neighbourMainCompaction = smoothstep(0.02, 0.14,
    vNeighbourApproachGrounding.z - abs(vNeighbourApproachGrounding.y) + neighbourNoise);
  vec3 neighbourApproachCenter = mix(neighbourApproachMainCoreColor,
    neighbourApproachCenterColor * neighbourSnowTexel, neighbourEntry);
  neighbourCenterDiffuse = mix(neighbourCenterDiffuse, neighbourApproachCenter, neighbourFront);
  neighbourCompaction = mix(neighbourCompaction,
    mix(neighbourMainCompaction, neighbourCompaction * 0.7, neighbourEntry), neighbourFront);
}`).replace(rough, `float neighbourCenterRoughness = roughness;
if (neighbourFront > 0.0) neighbourCenterRoughness = mix(roughness, neighbourApproachMainRoughness,
  neighbourFront * (1.0 - neighbourEntry));
roughnessFactor = mix(neighbourSnowSurfaceRoughness, neighbourCenterRoughness, neighbourCompaction);`)
      .replace(bump, 'dHdxy_fwd() * (1.0 - neighbourCompaction + neighbourFront * neighbourCompaction * 0.25)');
  };
  material.customProgramCacheKey = function() {
    const key = previousKey === THREE.Material.prototype.customProgramCacheKey ? previousCompile.toString() : previousKey.call(this);
    return `${key}:neighbour-approach-snow-v1`;
  };
  material.userData.neighbourApproachSnow = state; material.needsUpdate = true;
  applied.set(material, { path, main, state });
  return state;
}
