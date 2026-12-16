import * as THREE from 'three';
import { createFootprintSnowSurfaces } from './SnowFootprintContactCandidate';

export type SnowFootprintNormalMode = 'closure-weld' | 'support-interpolated';
type SupportSample = { source: string; faceIndex: number; height: number; normal: THREE.Vector3; topFaceNormalFlipped: boolean };

/** 只读取原地表和两条不透明雪路的实际 buffer normal，不取物件或全局平法线。 */
export function createFootprintSupportNormalSampler(root: THREE.Object3D,
  terrainHeight: (x: number, z: number) => number) {
  root.updateWorldMatrix(true, true);
  const terrain = root.getObjectByName('landscape-snow-ground') as THREE.Mesh<THREE.PlaneGeometry>;
  if (!terrain?.isMesh || terrain.geometry.parameters.width !== 180 || terrain.geometry.parameters.height !== 180 ||
    terrain.geometry.parameters.widthSegments !== 160 || terrain.geometry.parameters.heightSegments !== 160 ||
    !terrain.matrixWorld.equals(new THREE.Matrix4())) throw new Error('法线候选要求原160×160、无世界偏移的地表。');
  const surfaces = createFootprintSnowSurfaces(root, terrainHeight);
  const meshes = new Map<string, THREE.Mesh<THREE.BufferGeometry>>([
    ['terrain', terrain],
    ...(['exploration-two-bank-walking-trails', 'neighbour-snow-footpath'] as const)
      .map(name => [name, root.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry>] as const),
  ]);
  const matrices = new Map([...meshes].map(([name, mesh]) => {
    if (!mesh.geometry.index || !mesh.geometry.attributes.normal) throw new Error('承托面缺少真实索引或法线。');
    return [name, new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)];
  }));
  const interpolate = (source: string, faceIndex: number, points: THREE.Vector3[], x: number, z: number) => {
    const [a, b, c] = points;
    const determinant = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(determinant) < 1e-14) throw new Error('承托面水平投影退化。');
    const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / determinant;
    const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / determinant;
    const weights = [u, v, 1 - u - v];
    if (Math.min(...weights) < -1e-9) return null;
    const mesh = meshes.get(source)!, index = mesh.geometry.index!, normal = new THREE.Vector3();
    weights.forEach((weight, k) => normal.addScaledVector(new THREE.Vector3().fromBufferAttribute(
      mesh.geometry.attributes.normal, index.getX(faceIndex * 3 + k)), weight));
    normal.applyMatrix3(matrices.get(source)!).normalize();
    // 邻居雪路原索引朝下、DoubleSide；渲染顶部时Three会翻转背面法线。
    const topFaceNormalFlipped = normal.y < 0;
    if (topFaceNormalFlipped) {
      const material = (mesh as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material;
      if (material.side !== THREE.DoubleSide) throw new Error('朝下承托法线不是原双面雪路。');
      normal.negate();
    }
    if (![normal.x, normal.y, normal.z].every(Number.isFinite) || normal.lengthSq() < .99)
      throw new Error('承托插值法线无效。');
    return { source, faceIndex, height: a.y * u + b.y * v + c.y * weights[2], normal, topFaceNormalFlipped };
  };
  return { surfaces, sample(x: number, z: number): SupportSample {
    if (x < -90 || x > 90 || z < -90 || z > 90) throw new Error('法线采样超出原地表。');
    const column = Math.min(159, Math.floor((x + 90) / 1.125));
    const row = Math.min(159, Math.floor((z + 90) / 1.125));
    const index = terrain.geometry.index!, position = terrain.geometry.attributes.position;
    let result: SupportSample | null = null;
    for (const faceIndex of [(row * 160 + column) * 2, (row * 160 + column) * 2 + 1]) {
      const points = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position, index.getX(faceIndex * 3 + k)));
      result = interpolate('terrain', faceIndex, points, x, z); if (result) break;
    }
    if (!result || Math.abs(result.height - terrainHeight(x, z)) > 1e-7)
      throw new Error('真实地表三角与原高度采样器不一致。');
    for (const triangle of surfaces.triangles) {
      if (x < triangle.minX - 1e-10 || x > triangle.maxX + 1e-10 || z < triangle.minZ - 1e-10 || z > triangle.maxZ + 1e-10) continue;
      const sample = interpolate(triangle.source, triangle.faceIndex, triangle.points, x, z);
      if (sample && sample.height > result.height) result = sample;
    }
    if (Math.abs(result.height - surfaces.heightAt(x, z)) > 1e-7)
      throw new Error('法线来源不是实际最高承托面。');
    return result;
  } };
}

/** 必须先装真实v4；本消融只替换法线，不改position/UV/index/矩阵/材质。 */
export function installSnowFootprintCreaseNormalCandidate(root: THREE.Object3D,
  terrainHeight: (x: number, z: number) => number, mode: SnowFootprintNormalMode) {
  if (mode !== 'closure-weld' && mode !== 'support-interpolated') throw new Error('未知法线消融。');
  root.updateWorldMatrix(true, true);
  const group = root.getObjectByName('snow-footprints');
  if (!group || group.children.length !== 36) throw new Error('法线候选需要原36印。');
  const prints = group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
  if (prints.some(p => !p.isMesh || p.geometry.attributes.position.count !== 66 || p.geometry.index?.count !== 192 ||
    !p.geometry.attributes.uv || !p.geometry.attributes.normal || p.material.name !== 'qa-snow-boot-contact-shading' ||
    !p.material.transparent || p.material.opacity !== .32)) throw new Error('法线消融只接受已安装的v4雪印。');
  const sourceGeometries = prints.map(p => p.geometry), matrices = prints.map(p => p.matrix.clone());
  const materials = prints.map(p => p.material), geometries: THREE.BufferGeometry[] = [];
  const sampler = mode === 'support-interpolated' ? createFootprintSupportNormalSampler(root, terrainHeight) : null;
  const perPrint: Array<{ index: number; changedVertices: number; maximumNormalAngle: number;
    sources: Record<string, number>; sourceSwitches: number; maximumSourceBoundaryNormalAngle: number;
    samples: Array<{ vertex: number; source: string; faceIndex: number; height: number; worldNormal: number[]; topFaceNormalFlipped: boolean }> }> = [];
  let disposed = false;
  const restore = () => {
    if (disposed) return { restored: prints.every((p, i) => p.geometry === sourceGeometries[i]), alreadyDisposed: true, conflicts: [] as number[] };
    disposed = true;
    const conflicts: number[] = [];
    prints.forEach((p, i) => {
      if (p.geometry === geometries[i]) p.geometry = sourceGeometries[i];
      else if (p.geometry !== sourceGeometries[i]) conflicts.push(i);
    });
    geometries.forEach(g => g.dispose());
    return { restored: conflicts.length === 0 && prints.every((p, i) => p.geometry === sourceGeometries[i] &&
      p.matrix.equals(matrices[i]) && p.material === materials[i]), alreadyDisposed: false, conflicts, disposedGeometries: geometries.length };
  };
  const angle = (a: THREE.Vector3, b: THREE.Vector3) => THREE.MathUtils.radToDeg(a.angleTo(b));
  try {
    for (const [printIndex, p] of prints.entries()) {
      const geometry = p.geometry.clone(); geometries.push(geometry);
      const position = geometry.attributes.position, normal = geometry.attributes.normal;
      if (new THREE.Vector3().fromBufferAttribute(position, 1).distanceTo(new THREE.Vector3().fromBufferAttribute(position, 65)) > 1e-7)
        throw new Error('原Circle64闭环顶点不再共点。');
      const sources: Record<string, number> = {}, samples: typeof perPrint[number]['samples'] = [];
      if (mode === 'closure-weld') {
        const welded = new THREE.Vector3().fromBufferAttribute(normal, 1)
          .add(new THREE.Vector3().fromBufferAttribute(normal, 65)).normalize();
        normal.setXYZ(1, welded.x, welded.y, welded.z); normal.setXYZ(65, welded.x, welded.y, welded.z);
      } else {
        // M的法线逆变换是M的左上3×3转置；不能把世界法线直接写进原旋转印面。
        const inverseNormal = new THREE.Matrix3().setFromMatrix4(p.matrixWorld).transpose();
        for (let vertex = 0; vertex < position.count; vertex++) {
          const world = new THREE.Vector3().fromBufferAttribute(position, vertex).applyMatrix4(p.matrixWorld);
          const sample = sampler!.sample(world.x, world.z), local = sample.normal.clone().applyMatrix3(inverseNormal).normalize();
          normal.setXYZ(vertex, local.x, local.y, local.z);
          sources[sample.source] = (sources[sample.source] ?? 0) + 1;
          samples.push({ vertex, source: sample.source, faceIndex: sample.faceIndex, height: sample.height,
            worldNormal: sample.normal.toArray(), topFaceNormalFlipped: sample.topFaceNormalFlipped });
        }
      }
      let changedVertices = 0, maximumNormalAngle = 0, sourceSwitches = 0, maximumSourceBoundaryNormalAngle = 0;
      for (let vertex = 0; vertex < normal.count; vertex++) {
        const a = new THREE.Vector3().fromBufferAttribute(sourceGeometries[printIndex].attributes.normal, vertex);
        const b = new THREE.Vector3().fromBufferAttribute(normal, vertex);
        if (!Number.isFinite(b.length()) || Math.abs(b.length() - 1) > 1e-6) throw new Error('候选法线不是有限单位向量。');
        if (a.distanceTo(b) > 1e-7) changedVertices++;
        maximumNormalAngle = Math.max(maximumNormalAngle, angle(a, b));
      }
      for (let i = 1; i < 65 && samples.length; i++) if (samples[i].source !== samples[i + 1].source) {
        sourceSwitches++;
        maximumSourceBoundaryNormalAngle = Math.max(maximumSourceBoundaryNormalAngle, angle(
          new THREE.Vector3().fromArray(samples[i].worldNormal), new THREE.Vector3().fromArray(samples[i + 1].worldNormal)));
      }
      normal.needsUpdate = true; p.geometry = geometry;
      perPrint.push({ index: printIndex, changedVertices, maximumNormalAngle, sources, sourceSwitches, maximumSourceBoundaryNormalAngle, samples });
    }
  } catch (error) { restore(); throw error; }
  return { mode, prints, geometries, sourceGeometries, sampler, restore, stats: () => ({ mode, disposed,
    changedPrints: perPrint.filter(p => p.changedVertices > 0).length, replacedGeometries: geometries.length,
    addedDraws: 0, addedTriangles: 0, addedTextures: 0, replacedMaterials: 0, perPrint,
    scope: mode === 'closure-weld' ? '仅令重复闭环顶点1/65共享归一化平均法线，内部陡扇形几何不变。'
      : '只用真实最高地表/雪路三角buffer normal的重心插值；原双面且朝下的邻居雪路按顶部有效法线翻转，同一索引表面连续，真实路缘来源变化保留，不保证路缘连续。',
    gpuNeeded: '尚未验证细斜线消失；position/UV/index/XZ/矩阵/shader/opacity保持v4。' }) };
}
