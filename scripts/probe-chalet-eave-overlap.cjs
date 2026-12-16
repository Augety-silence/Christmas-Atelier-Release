const crypto = require('node:crypto'), fs = require('node:fs');
const attrSha = a => crypto.createHash('sha256').update(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength)).digest('hex');
const fileSha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/** 只读真实木顶与雪壳的三角坐标，测量共面面积；不改scene、材质、阴影或geometry。 */
function inspectChaletEaveOverlap(THREE, roof, wood, variants) {
  const read = (geometry, matrix) => {
    const p = geometry.attributes.position, ix = geometry.index;
    return Array.from({ length: (ix?.count ?? p.count) / 3 }, (_, id) => {
      const points = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(p, ix ? ix.getX(id * 3 + j) : id * 3 + j).applyMatrix4(matrix));
      const triangle = new THREE.Triangle(...points), normal = triangle.getNormal(new THREE.Vector3());
      return { id, points, normal, box: new THREE.Box3().setFromPoints(points), area: triangle.getArea() };
    });
  };
  const overlapArea = (a, b) => {
    const n = a.normal, axis = Math.abs(n.x) > Math.abs(n.y) && Math.abs(n.x) > Math.abs(n.z) ? 'x' : Math.abs(n.y) > Math.abs(n.z) ? 'y' : 'z';
    const project = p => axis === 'x' ? [p.y, p.z] : axis === 'y' ? [p.x, p.z] : [p.x, p.y];
    let polygon = a.points.map(project); const clip = b.points.map(project);
    const cross = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
    const sign = Math.sign(cross(...clip));
    for (let j = 0; j < 3 && polygon.length; j++) {
      const u = clip[j], v = clip[(j + 1) % 3], out = [];
      for (let i = 0; i < polygon.length; i++) {
        const q = polygon[i], r = polygon[(i + 1) % polygon.length], dq = sign * cross(u, v, q), dr = sign * cross(u, v, r);
        if (dq >= 0) out.push(q);
        if ((dq < 0) !== (dr < 0)) { const t = dq / (dq - dr); out.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); }
      }
      polygon = out;
    }
    const projected = Math.abs(polygon.reduce((sum, q, i) => { const r = polygon[(i + 1) % polygon.length]; return sum + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
    return projected / Math.max(Math.abs(n[axis]), 1e-12);
  };
  const woodFaces = read(wood.geometry, wood.matrixWorld), woodBounds = new THREE.Box3().setFromObject(wood);
  const results = [];
  for (const [name, geometry] of Object.entries(variants)) {
    const faces = read(geometry, roof.matrixWorld), byPlane = new Map(), samples = [];
    let pairCount = 0, pairArea = 0, minimumPositiveParallelPlaneSeparation = Infinity;
    for (const a of faces) for (const b of woodFaces) {
      if (a.normal.clone().cross(b.normal).lengthSq() > 1e-12) continue;
      const depth = Math.abs(b.normal.dot(a.points[0].clone().sub(b.points[0])));
      if (depth > 1e-7) {
        if (depth < .04 && a.box.clone().expandByScalar(.04).intersectsBox(b.box)) minimumPositiveParallelPlaneSeparation = Math.min(minimumPositiveParallelPlaneSeparation, depth);
        continue;
      }
      if (!a.box.intersectsBox(b.box)) continue;
      const area = overlapArea(a, b); if (area <= 1e-10) continue;
      pairCount++; pairArea += area;
      const axis = Math.abs(b.normal.x) > .99 ? 'x' : Math.abs(b.normal.z) > .99 ? 'z' : 'sloped';
      const coordinate = axis === 'sloped' ? null : b.points[0][axis];
      const key = axis + ':' + coordinate, plane = byPlane.get(key) ?? { axis, coordinate, pairCount: 0, summedPairOverlapArea: 0,
        overlapYMin: Infinity, overlapYMax: -Infinity };
      plane.pairCount++; plane.summedPairOverlapArea += area;
      plane.overlapYMin = Math.min(plane.overlapYMin, Math.max(a.box.min.y, b.box.min.y));
      plane.overlapYMax = Math.max(plane.overlapYMax, Math.min(a.box.max.y, b.box.max.y)); byPlane.set(key, plane);
      if (samples.length < 12) samples.push({ snowFace: a.id, woodFace: b.id, axis, coordinate, area, planeDistance: depth });
    }
    results.push({ name, triangles: faces.length, positionSha256: attrSha(geometry.attributes.position),
      indexSha256: geometry.index ? attrSha(geometry.index) : null, coplanarTrianglePairCount: pairCount,
      summedPairOverlapArea: pairArea, byPlane: [...byPlane.values()], samples,
      minimumPositiveParallelPlaneSeparation: Number.isFinite(minimumPositiveParallelPlaneSeparation) ? minimumPositiveParallelPlaneSeparation : null });
  }
  return { schemaVersion: 1, recordedUtc: new Date().toISOString(), readOnly: true,
    actualWoodMesh: wood.name, actualSnowMesh: roof.name, woodPositionSha256: attrSha(wood.geometry.attributes.position),
    woodBounds: { min: woodBounds.min.toArray(), max: woodBounds.max.toArray() }, woodTriangles: woodFaces.length,
    coplanarPlaneDistanceTolerance: 1e-7, overlapAreaThreshold: 1e-10, results,
    interpretation: '真实主木顶侧封面与旧雪盖/v1雪壳若位于同一x=±3.05或z=±2.75平面且有正面积重叠，是实际可产生深度竞争的几何条件；不是由图像暗纹反推坐标。v2外挑可分离这些封面。',
    limits: ['共面面积为三角对面积和；原8882雪面可能重复，不能当作唯一联合覆盖面积。',
      '测量只涵盖真实主木顶与雪壳；没有执行阴影/封檐/材质消融，不能确认可见规则细斜纹全部由该共面重叠造成。',
      '候选几何与材质/阴影从未安装到scene；当前为CPU只读诊断，不能代替实际同构建八图。'] };
}

module.exports = { inspectChaletEaveOverlap };
if (require.main === module) (async () => {
  const { createSceneLoader } = require('./scene-test-loader.cjs');
  const { load, THREE } = await createSceneLoader(); const root = load('src/lib/scene/chalet.ts').createChalet().root; root.updateMatrixWorld(true);
  const roof = root.getObjectByName('chalet-roof-snow'), wood = root.getObjectByName('chalet-roof-timber');
  const v1 = load('scripts/fixtures/chalet-snow-shell-v1-source.ts').createChaletSnowShellCandidate(roof.geometry);
  const v2 = load('src/lib/scene/exterior/ChaletSnowShellCandidate.ts').createChaletSnowShellCandidate(roof.geometry);
  const report = inspectChaletEaveOverlap(THREE, roof, wood, { original8882: roof.geometry, shellV1: v1.geometry, shellV2: v2.geometry });
  report.moduleBindings = { v1: fileSha('scripts/fixtures/chalet-snow-shell-v1-source.ts'), v2: fileSha('src/lib/scene/exterior/ChaletSnowShellCandidate.ts') };
  console.log(JSON.stringify(report, null, 2)); v1.geometry.dispose(); v2.geometry.dispose();
})().catch(error => { console.error(error); process.exitCode = 1; });
