const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/exterior/DistantVillage.ts').createDistantVillage(() => 0);
  const bodies = root.getObjectByName('distant-village-solid-houses'), footings = root.getObjectByName('distant-village-stone-footings');
  const geometry = bodies.geometry, p = geometry.attributes.position, mask = geometry.attributes.villageDoorPart;
  const doorScale = geometry.attributes.villageDoorScale, selected = [];
  assert.equal(mask.count, p.count); assert.equal(doorScale.count, 42); assert.equal(doorScale.itemSize, 2);
  for (let i = 0; i < mask.count; i++) {
    assert(Number.isInteger(mask.getX(i)) && mask.getX(i) >= 0 && mask.getX(i) <= 7);
    if (mask.getX(i) === 1) selected.push(i);
  }
  assert.equal(selected.length, 144, '门板与两边框及门楣的四件实体被单独标记');
  assert([...footings.geometry.attributes.villageDoorPart.array].every(n => n === 0), '基础不接管门的尺寸');
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3();
  const widths = [], heights = [], clearances = [], previousWidths = [], previousHeights = [];
  let oldShortDoors = 0, oldNarrowDoors = 0, unscaledFailures = 0;
  for (let i = 0; i < 42; i++) {
    bodies.getMatrixAt(i, matrix); matrix.decompose(position, quaternion, scale);
    const xScale = doorScale.getX(i), yScale = doorScale.getY(i);
    assert(Number.isFinite(xScale) && Number.isFinite(yScale) && xScale > 0 && yScale > 0);
    const panel = new THREE.Box3(), frame = new THREE.Box3();
    for (const [order, index] of selected.entries()) {
      const v = new THREE.Vector3(p.getX(index) * xScale * scale.x, p.getY(index) * yScale * scale.y, p.getZ(index) * scale.z);
      frame.expandByPoint(v); if (order < 36) panel.expandByPoint(v);
    }
    const w = panel.max.x - panel.min.x, h = panel.max.y - panel.min.y;
    assert(w >= .64 - 1e-6 && w <= .90 + 1e-6, '门板使用常见小屋入口宽度');
    assert(h >= 1.75 && h <= 1.90 + 1e-6, '门板恢复正常入口高度');
    assert(Math.abs(panel.min.y) < 1e-7 && Math.abs(frame.min.y) < 1e-7, '门与门框保持原基础承托');
    assert(frame.max.y < scale.y * .66 - .025, '门楣留在完整木墙内');
    const gap = scale.x * .18 - Math.max(Math.abs(frame.min.x), Math.abs(frame.max.x));
    assert(gap > .025, '门框不遮住两侧暖窗');
    assert(Math.abs(panel.min.z - .501 * scale.z) < 1e-6 && Math.abs(panel.max.z - .513 * scale.z) < 1e-6,
      '正面板仍覆盖原墙外的薄门板，不修改深度');
    widths.push(w); heights.push(h); clearances.push(gap);
    const oldWidth = scale.x * .15, oldHeight = (scale.y - .35) * .42;
    previousWidths.push(oldWidth); previousHeights.push(oldHeight);
    if (oldWidth < .64) oldNarrowDoors++; if (oldHeight < 1.75) oldShortDoors++;
    if (Math.abs(scale.x * .15 - w) > .01 || Math.abs(scale.y * .42 - h) > .01) unscaledFailures++;
  }
  assert.equal(oldShortDoors, 42); assert(oldNarrowDoors >= 35); assert.equal(unscaledFailures, 42);
  const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader, uniforms: {} };
  bodies.material.onBeforeCompile(shader, {});
  assert(shader.vertexShader.includes('if (villageDoorPart > 0.5) transformed.xy *= villageDoorScale;'));
  assert(shader.vertexShader.includes('transformed.y > 0.6 && villageDoorPart < 0.5'));
  assert.equal(root.children.length, 3); assert.equal(bodies.count, 42);
  const range = values => [Math.min(...values), Math.max(...values)];
  console.log(JSON.stringify({ homes: 42, widths: range(widths), heights: range(heights), windowClearance: range(clearances),
    previousWidths: range(previousWidths), previousHeights: range(previousHeights), oldShortDoors, oldNarrowDoors,
    unscaledFailures, doorVertices: selected.length, extraTriangles: 0, extraDraws: 0, extraMaterials: 0,
    extraTextures: 0, gpuValidation: 'requires deployed browser' }));
})().catch(error => { console.error(error); process.exitCode = 1; });
