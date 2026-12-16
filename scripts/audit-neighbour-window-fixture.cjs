const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const baseline = JSON.parse(fs.readFileSync('docs/exploration/neighbour-route-boundary-audit.json', 'utf8')).baseline;
  const { load, THREE } = await createSceneLoader();
  // XZ、屋身、窗与门直接使用真实工厂。Y恢复上轮完整地形实测位置；本fixture不用于地基支撑结论。
  const root = load('src/lib/scene/exterior/Neighbourhood.ts')
    .createNeighbourhood(() => 0, new THREE.MeshStandardMaterial());
  baseline.homes.forEach(record => root.getObjectByName(record.name).position.fromArray(record.position));
  root.updateMatrixWorld(true);
  const { cameraObstacleBoxes, constrainCameraMove } = load('src/lib/scene/CameraCollision.ts');
  const boxes = cameraObstacleBoxes(root), home = root.getObjectByName('neighbour-house-2');
  const tests = [];
  for (const object of home.children.filter(object => ['front-door', 'lit-window', 'unlit-window', 'side-lit-window'].includes(object.name))) {
    const target = object.getWorldPosition(new THREE.Vector3());
    const startLocal = object.position.clone();
    if (object.name === 'side-lit-window') startLocal.x = -8; else startLocal.z = 8;
    const start = home.localToWorld(startLocal);
    const actual = constrainCameraMove(start, target, boxes, .23);
    const stoppedDistance = actual.distanceTo(target);
    assert(stoppedDistance > .2, '完整近邻几何集合必须阻挡尝试穿过实体门窗的相机');
    tests.push({ name: object.name, local: object.position.toArray(), target: target.toArray(), start: start.toArray(),
      stopped: actual.toArray(), stoppedDistanceM: stoppedDistance });
  }
  assert.equal(tests.length, 4);
  const areaSigned = p => p.reduce((sum, point, i) => sum + point[0] * p[(i + 1) % p.length][1]
    - p[(i + 1) % p.length][0] * point[1], 0) / 2;
  const area = p => Math.abs(areaSigned(p));
  const clip = (subject, boundary) => {
    if (!subject.length || !boundary.length) return [];
    let output = subject;
    const sign = Math.sign(areaSigned(boundary));
    for (let e = 0; e < boundary.length; e++) {
      const a = boundary[e], b = boundary[(e + 1) % boundary.length], input = output; output = [];
      if (!input.length) break;
      const value = p => sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
      for (let i = 0; i < input.length; i++) {
        const from = input[i], to = input[(i + 1) % input.length], f = value(from), t = value(to);
        if (f >= -1e-10) output.push(from);
        if ((f < 0 && t >= 0) || (f >= 0 && t < 0)) {
          const ratio = f / (f - t);
          output.push([from[0] + (to[0] - from[0]) * ratio, from[1] + (to[1] - from[1]) * ratio]);
        }
      }
    }
    return output;
  };
  const bounds = baseline.proposedBounds;
  const rectangle = [[bounds.minX, bounds.minZ], [bounds.maxX, bounds.minZ],
    [bounds.maxX, bounds.maxZ], [bounds.minX, bounds.maxZ]];
  const projection = object => {
    object.geometry.computeBoundingBox(); const b = object.geometry.boundingBox;
    return [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.max.x, b.max.z], [b.min.x, b.max.z]].map(([x, z]) => {
      const p = new THREE.Vector3(x, b.min.y, z).applyMatrix4(object.matrixWorld); return [p.x, p.z];
    });
  };
  const exactFootprints = baseline.homes.map(({ name }) => {
    const cabin = root.getObjectByName(name), roof = projection(cabin.getObjectByName('neighbour-roof'));
    const step = projection(cabin.getObjectByName('doorstep'));
    const clippedRoof = clip(roof, rectangle), clippedStep = clip(step, rectangle);
    const overlap = clip(clippedRoof, clippedStep);
    const intersectionArea = area(clippedRoof) + area(clippedStep) - area(overlap);
    return { name, roof, doorstep: step, roofIntersectionAreaXZ: area(clippedRoof),
      doorstepIntersectionAreaXZ: area(clippedStep), overlappingIntersectionAreaXZ: area(overlap),
      exactUnionIntersectionAreaXZ: intersectionArea, intersects: intersectionArea > 1e-8,
      clippedRoof, clippedDoorstep: clippedStep };
  });
  console.log(JSON.stringify({ ok: true, actualCameraCollisionFunction: true,
    fixtureCameraBoxes: boxes.length, fullWorldRunRepeated: false,
    fullWorldWindowBoxInclusionConfirmedInPriorAudit: baseline.actualNearHouseCameraBoxesIncluded,
    sourceXZAndRoofStepGeometryUsed: true, foundationSupportTested: false,
    windowAndDoorTests: tests, exactNearFootprints: exactFootprints,
    footprintMethod: '实际屋顶矩形和伸出门阶矩形的XZ并集与拟矩形裁剪；基础、门窗、烟囱投影均在该并集内。与保守AABB报告分开。' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
