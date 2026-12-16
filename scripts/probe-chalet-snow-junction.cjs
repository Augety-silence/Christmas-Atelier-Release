const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');
const { createChaletSnowBaselineFixture } = require('./chalet-snow-baseline-fixture.cjs');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fileSha = path => sha(fs.readFileSync(path));
const attributeSha = attribute => sha(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength));
const pitch = 1.5 / 2.55, porchSlope = .28 / 1.04, porchCosine = Math.cos(Math.atan(porchSlope));
const mainTop = x => 4.72 - Math.abs(x) * pitch;
const porchTop = z => 2.87 - (z - 2.87) * porchSlope + .092 / porchCosine;
const porchWoodTop = z => 2.87 - (z - 2.87) * porchSlope + .05 / porchCosine;
const key = point => point.toArray().map(value => Math.round(value * 1e5)).join(',');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const root = load('src/lib/scene/chalet.ts').createChalet().root;
  // 复用实际landscape内的主屋变换，全部修改仅在本脚本新创建的场景中。
  root.position.set(5.6, -.04, -4.8); root.rotation.y = -.14; root.scale.setScalar(1.06); root.updateMatrixWorld(true);
  const roof = root.getObjectByName('chalet-roof-snow'), timber = root.getObjectByName('porch-roof-timber');
  const current = roof.geometry; assert.equal(current.attributes.position.count / 3, 8882);
  const sources = ['src/lib/scene/landscape.ts', 'src/lib/scene/chalet.ts', 'src/lib/scene/chaletJoinery.ts',
    'src/lib/scene/exterior/ChaletSnowRimCandidate.ts', 'src/lib/scene/exterior/ChaletSnowDepositionCandidate.ts'];
  const sourceBefore = Object.fromEntries(sources.map(path => [path, fileSha(path)]));
  const originalAttributes = { position: attributeSha(current.attributes.position), normal: attributeSha(current.attributes.normal) };
  const joineryPath = 'src/lib/scene/chaletJoinery.ts', joineryText = fs.readFileSync(joineryPath, 'utf8');
  const ast = ts.createSourceFile(joineryPath, joineryText, ts.ScriptTarget.ES2022, true);
  const joinedFunction = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'joinedSnowRoofGeometry');
  assert(joinedFunction);
  const functionText = joinedFunction.getText(ast);
  // 仅注入审计标签；记录每次volume生成的实际多边形与上下表面，追溯真实三角。
  const instrument = text => text
    .replace('const vertices: number[] = [];', "const vertices: number[] = []; const auditVolumes: any[] = []; let auditRegion = 'cell-union';")
    .replace('const upper = polygon.map(', `auditVolumes.push({ region: auditRegion, firstTriangle: vertices.length / 9,
      triangleCount: polygon.length * 4 - 4, polygon: polygon.map(p => [p.x, p.z]),
      upper: polygon.map(p => [p.x, top(p), p.z]), lower: polygon.map(p => [p.x, bottom(p), p.z]) });\n    const upper = polygon.map(`)
    .replace('for (const sign of [-1, 1]) {', "auditRegion = 'side-lip'; for (const sign of [-1, 1]) {")
    .replace('return geometry;', 'geometry.userData.auditVolumes = auditVolumes; return geometry;');
  const compileFunction = text => vm.runInNewContext(ts.transpileModule(text,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText + '\njoinedSnowRoofGeometry;', { THREE });
  const bounds = roof.userData.porchSnowBounds;
  const original = compileFunction(instrument(functionText))(bounds);
  const fixture = createChaletSnowBaselineFixture(THREE);
  assert.equal(attributeSha(original.attributes.position), attributeSha(fixture.attributes.position), '带审计标签的原304tri坐标必须与固定fixture逐字节一致');
  const rim = load('src/lib/scene/exterior/ChaletSnowRimCandidate.ts').createChaletSnowRimCandidate(original).geometry;
  const rebuilt = load('src/lib/scene/exterior/ChaletSnowDepositionCandidate.ts').createChaletSnowDepositionCandidate(rim).geometry;
  assert.equal(attributeSha(rebuilt.attributes.position), originalAttributes.position);
  assert.equal(attributeSha(rebuilt.attributes.normal), originalAttributes.normal);
  // 原私有函数AST中最后一个for即附加包口；删去它构成几何诊断对照，不作为候选安装。
  const lastFor = [...joinedFunction.body.statements].reverse().find(node => ts.isForOfStatement(node));
  assert(lastFor && lastFor.getText(ast).includes('2.825') && lastFor.getText(ast).includes('2.895'));
  const noLipText = functionText.replace(lastFor.getText(ast), '');
  const noLip = compileFunction(instrument(noLipText))(bounds);
  const basic = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(roof.matrixWorld);
  const faceList = geometry => {
    const position = geometry.attributes.position, normal = geometry.attributes.normal, index = geometry.index, count = index?.count ?? position.count;
    return Array.from({ length: count / 3 }, (_, face) => {
      const ids = [0, 1, 2].map(offset => index ? index.getX(face * 3 + offset) : face * 3 + offset);
      const points = ids.map(id => new THREE.Vector3().fromBufferAttribute(position, id));
      const triangle = new THREE.Triangle(...points), geometricNormal = triangle.getNormal(new THREE.Vector3());
      const normals = ids.map(id => new THREE.Vector3().fromBufferAttribute(normal, id));
      return { face, points, triangle, normal: geometricNormal, normals, center: triangle.getMidpoint(new THREE.Vector3()),
        area: triangle.getArea(), plane: new THREE.Plane().setFromNormalAndCoplanarPoint(geometricNormal, points[0]) };
    });
  };
  const originalFaces = faceList(original);
  for (const volume of original.userData.auditVolumes) for (let offset = 0; offset < volume.triangleCount; offset++) {
    const face = originalFaces[volume.firstTriangle + offset];
    face.region = volume.region; face.volume = volume.firstTriangle;
    face.surface = offset < 2 * (volume.polygon.length - 2) ? (offset % 2 ? 'bottom' : 'top') : 'side';
  }
  const contains = (face, point, tolerance = .000003) => {
    if (Math.abs(face.plane.distanceToPoint(point)) > tolerance) return false;
    const bary = face.triangle.getBarycoord(point, new THREE.Vector3());
    return bary && Math.min(bary.x, bary.y, bary.z) >= -.00005 && Math.max(bary.x, bary.y, bary.z) <= 1.00005;
  };
  const areaXZ = polygon => polygon.reduce((sum, point, index) => {
    const next = polygon[(index + 1) % polygon.length]; return sum + point[0] * next[1] - next[0] * point[1];
  }, 0) / 2;
  const polygonIntersectionXZ = (subjectFace, clipFace) => {
    let polygon = subjectFace.points.map(point => [point.x, point.z]);
    const clipper = clipFace.points.map(point => [point.x, point.z]), sign = Math.sign(areaXZ(clipper));
    for (let i = 0; i < clipper.length; i++) {
      const a = clipper[i], b = clipper[(i + 1) % clipper.length], next = [];
      const distance = point => sign * ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]));
      for (let j = 0; j < polygon.length; j++) {
        const c = polygon[j], d = polygon[(j + 1) % polygon.length], dc = distance(c), dd = distance(d);
        if (dc >= -1e-12) next.push(c);
        if ((dc < -1e-12 && dd > 1e-12) || (dc > 1e-12 && dd < -1e-12)) {
          const t = dc / (dc - dd); next.push([c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t]);
        }
      }
      polygon = next;
    }
    return polygon;
  };
  const partialTopOverlaps = [];
  for (const lip of originalFaces.filter(face => face.region === 'side-lip' && face.surface === 'top'))
    for (const base of originalFaces.filter(face => face.region === 'cell-union' && face.surface === 'top')) {
      if (lip.normal.dot(base.normal) < .999999 || Math.abs(base.plane.distanceToPoint(lip.points[0])) > .000003) continue;
      const polygon = polygonIntersectionXZ(lip, base), projectedArea = Math.abs(areaXZ(polygon));
      if (projectedArea <= 1e-7) continue; // 排除Float32共边形成的微小数值薄片。
      partialTopOverlaps.push({ lip304Face: lip.face, base304Face: base.face, polygonXZ: polygon,
        projectedArea, surfaceArea: projectedArea / Math.abs(lip.normal.y), sameDirection: true,
        lipVertices: lip.points.map(point => point.toArray()), baseVertices: base.points.map(point => point.toArray()) });
    }
  assert(partialTopOverlaps.length > 0, '包口和主并集的部分共面重叠需有实际交集面积支持');
  const camera = new THREE.PerspectiveCamera(43, 1470 / 695, .1, 200);
  camera.position.set(11.3, 7.8, 3); camera.lookAt(5.6, 3, -4.1); camera.updateMatrixWorld(true);
  const project = point => { const p = point.clone().applyMatrix4(roof.matrixWorld).project(camera);
    return [(p.x + 1) * 735, (1 - p.y) * 347.5, p.z]; };
  const roi = [770, 480, 845, 550], samplePixels = [[814, 509], [809, 526], [799, 536], [830, 513], [821, 525], [811, 501]];
  const meshFor = geometry => { const mesh = new THREE.Mesh(geometry, basic); mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(roof.matrix); mesh.matrixWorld.copy(roof.matrixWorld); return mesh; };
  const worldToLocal = roof.matrixWorld.clone().invert();
  const rayAtPixel = (mesh, pixel) => {
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(pixel[0] / 735 - 1, 1 - pixel[1] / 347.5), camera);
    return ray.intersectObject(mesh);
  };
  const serializeFace = face => ({ face: face.face, vertices: face.points.map(point => point.toArray()),
    screen: face.points.map(project), normal: face.normal.toArray(), vertexNormals: face.normals.map(normal => normal.toArray()),
    maximumFaceVertexNormalErrorDegrees: Math.max(...face.normals.map(normal => face.normal.angleTo(normal) * 180 / Math.PI)),
    area: face.area, region: face.region, surface: face.surface, volume: face.volume,
    verticesAboveMainTop: face.points.map(point => point.y - mainTop(point.x)),
    verticesAbovePorchTop: face.points.map(point => point.y - porchTop(point.z)) });
  const stages = [];
  for (const [name, geometry] of [['joined-304', original], ['rim-1972', rim], ['current-8882', current], ['diagnostic-without-side-lip', noLip]]) {
    const mesh = meshFor(geometry), faces = faceList(geometry), roiHits = new Map(), probeSamples = [];
    let coincidentTopSamples = 0, geometryRaisedSamples = 0, totalRoiSnowHits = 0;
    for (let x = roi[0] + 1.17; x < roi[2]; x += 3.37) for (let y = roi[1] + .63; y < roi[3]; y += 3.13) {
      const hits = rayAtPixel(mesh, [x, y]); if (!hits.length) continue;
      const hit = hits[0], point = hit.point.clone().applyMatrix4(worldToLocal), face = faces[hit.faceIndex];
      if (!face || Math.abs(face.normal.y) < .1) continue;
      totalRoiSnowHits++; roiHits.set(hit.faceIndex, (roiHits.get(hit.faceIndex) ?? 0) + 1);
      if (point.z < 2.75 && point.y - mainTop(point.x) > .02) geometryRaisedSamples++;
      // 直接比较真实三角同一平面的内部支持，避开共边样本；同向支持不属于上下薄层的正常厚度。
      const samePlane = faces.filter(other => other.normal.dot(face.normal) > .999999 && contains(other, point));
      if (samePlane.length > 1) coincidentTopSamples++;
    }
    for (const pixel of samplePixels) {
      const hits = rayAtPixel(mesh, pixel); if (!hits.length) { probeSamples.push({ pixel, noSnow: true }); continue; }
      const hit = hits[0], local = hit.point.clone().applyMatrix4(worldToLocal), face = faces[hit.faceIndex];
      const inherited = originalFaces.filter(old => face.points.every(point => contains(old, point)));
      const coplanar = faces.filter(other => other.normal.dot(face.normal) > .999999 && contains(other, local));
      probeSamples.push({ pixel, local: local.toArray(), world: hit.point.toArray(), distance: hit.distance,
        face: serializeFace(face), inheritedFrom304: inherited.map(old => ({ face: old.face, region: old.region, surface: old.surface, volume: old.volume })),
        samePlaneSupportingFaces: coplanar.map(other => other.face), aboveMain: local.y - mainTop(local.x),
        abovePorch: local.y - porchTop(local.z), abovePorchWood: local.y - porchWoodTop(local.z),
        faceNormalWorld: face.normal.clone().applyMatrix3(normalMatrix).normalize().toArray(),
        geometricRayIndependentOfLighting: true });
    }
    const duplicates = new Map();
    for (const face of faces) { const k = face.points.map(key).sort().join('|'), group = duplicates.get(k) ?? []; group.push(face.face); duplicates.set(k, group); }
    const raisedRoiFaces = [...roiHits.entries()].filter(([index]) => faces[index].points.some(point => point.z < 2.75 && point.y - mainTop(point.x) > .02))
      .sort((a, b) => b[1] - a[1]).slice(0, 18).map(([index, pixels]) => ({ pixels, ...serializeFace(faces[index]),
        inheritedFrom304: originalFaces.filter(old => faces[index].points.every(point => contains(old, point)))
          .map(old => ({ face: old.face, region: old.region, surface: old.surface })) }));
    stages.push({ name, triangles: faces.length, positionSha256: attributeSha(geometry.attributes.position),
      totalRoiSnowHits, geometryRaisedSamples, coincidentTopSamples, exactDuplicateTriangleGroups: [...duplicates.values()].filter(group => group.length > 1).length,
      raisedRoiFaces, probeSamples });
  }
  const woodBasic = new THREE.Mesh(timber.geometry, basic); woodBasic.matrixAutoUpdate = false;
  woodBasic.matrix.copy(timber.matrix); woodBasic.matrixWorld.copy(timber.matrixWorld);
  const horizontalSamples = [];
  for (const sign of [-1, 1]) for (const z of [2.27, 2.315, 2.4, 2.55, 2.7]) {
    const timberY = porchWoodTop(z), belowWoodTop = timberY - .02;
    for (const y of [3.0576, belowWoodTop]) {
      const origin = new THREE.Vector3(sign * 3.6, y, z).applyMatrix4(root.matrixWorld);
      const direction = new THREE.Vector3(-sign, 0, 0).transformDirection(root.matrixWorld);
      const ray = new THREE.Raycaster(origin, direction);
      const woodHit = ray.intersectObject(woodBasic)[0];
      const coverHits = Object.fromEntries([['current', current], ['withoutSideLip', noLip]].map(([name, geometry]) => {
        const hit = ray.intersectObject(meshFor(geometry))[0];
        return [name, hit ? { local: hit.point.clone().applyMatrix4(worldToLocal).toArray(),
          distance: hit.distance, beforeWood: !woodHit || hit.distance < woodHit.distance - .000001 } : null];
      }));
      horizontalSamples.push({ sign, z, y, timberTop: timberY, woodHit: woodHit ? { local: woodHit.point.clone().applyMatrix4(worldToLocal).toArray(), distance: woodHit.distance } : null, ...coverHits });
    }
  }
  const supportSamples = [];
  for (const x of [2.825, 2.855, 2.874, 2.885, 2.895]) for (const z of [bounds.min.z + .001, 2.315, 2.4, 2.55, 2.7, 2.749]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 6, z).applyMatrix4(root.matrixWorld), new THREE.Vector3(0, -1, 0));
    const snowHit = ray.intersectObject(meshFor(current))[0], woodHit = ray.intersectObject(woodBasic)[0];
    if (!snowHit) continue;
    const local = snowHit.point.clone().applyMatrix4(worldToLocal), woodLocal = woodHit?.point.clone().applyMatrix4(worldToLocal);
    supportSamples.push({ x, z, snowTop: local.y, mainTop: mainTop(x), porchTop: porchTop(z), timberSupport: Boolean(woodHit),
      woodTop: woodLocal?.y ?? null, snowAboveWood: woodLocal ? local.y - woodLocal.y : null,
      snowAboveMain: local.y - mainTop(x), timberTopAboveMain: woodLocal ? woodLocal.y - mainTop(x) : null });
  }
  const airSamples = [];
  for (const x of [-.6, 0, .6]) for (const y of [3.4, 3.7, 4]) {
    const origin = new THREE.Vector3(x, y, 2.8).applyMatrix4(root.matrixWorld), direction = new THREE.Vector3(0, 0, -1).transformDirection(root.matrixWorld);
    const ray = new THREE.Raycaster(origin, direction); ray.far = .5;
    const hits = ray.intersectObject(meshFor(current)); assert.equal(hits.length, 0);
    airSamples.push({ x, y, z: 2.8, snowHitsInHalfMeter: hits.length });
  }
  assert.deepEqual(Object.fromEntries(sources.map(path => [path, fileSha(path)])), sourceBefore);
  assert.equal(attributeSha(current.attributes.position), originalAttributes.position); assert.equal(attributeSha(current.attributes.normal), originalAttributes.normal);
  const currentStage = stages.find(stage => stage.name === 'current-8882'), diagnosticStage = stages.at(-1);
  const source208 = originalFaces[208], source210 = originalFaces[210], source172 = originalFaces[172], side299 = originalFaces[299];
  assert(source208.region === 'cell-union' && source210.region === 'cell-union' && source172.region === 'cell-union');
  assert(side299.region === 'side-lip' && side299.surface === 'side');
  assert.equal(stages[0].geometryRaisedSamples, diagnosticStage.geometryRaisedSamples,
    '删包口后真主坡上方的门廊楔面仍在，不能把整个凸片归因给包口');
  const lostCoverage = horizontalSamples.filter(sample => sample.woodHit && sample.current?.beforeWood && !sample.withoutSideLip?.beforeWood);
  assert.equal(lostCoverage.length, 8);
  const mainNormal = new THREE.Vector3(pitch, 1, 0).normalize(), porchNormal = new THREE.Vector3(0, 1, porchSlope).normalize();
  const report = { ok: true, script: 'scripts/probe-chalet-snow-junction.cjs', scriptSha256: fileSha('scripts/probe-chalet-snow-junction.cjs'),
    inputs: { sourceSha256: sourceBefore, image: 'docs/exploration/evidence/round19-source-roof-oblique.jpg',
      imageSha256: fileSha('docs/exploration/evidence/round19-source-roof-oblique.jpg'), currentAttributes: originalAttributes,
      rootPosition: root.position.toArray(), rootRotationY: root.rotation.y, rootScale: root.scale.toArray(), rootMatrixWorld: root.matrixWorld.toArray(), porchBounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
      camera: { position: camera.position.toArray(), target: [5.6, 3, -4.1], fov: 43, width: 1470, height: 695 }, roi },
    exactReproduction: { privateJoinedFunctionInstrumentedPositionMatchesFixed304: true, current8882MatchesRebuiltV2PositionAndNormal: true,
      sourceFilesAndCurrentGeometryUnchanged: true, diagnosticNoLipTriangles: noLip.attributes.position.count / 3 },
    materialAndShadow: { type: roof.material.type, side: roof.material.side, color: roof.material.color.getHexString(), roughness: roof.material.roughness,
      map: Boolean(roof.material.map), bumpMap: Boolean(roof.material.bumpMap), normalMap: Boolean(roof.material.normalMap), displacementMap: Boolean(roof.material.displacementMap),
      flatShading: roof.material.flatShading, castShadow: roof.castShadow, receiveShadow: roof.receiveShadow,
      limit: '本脚本不渲染，不能定量归因截图的明暗给阴影。所有几何射线使用DoubleSide MeshBasicMaterial，命中坐标与凸起仍存在；材质/阴影不创造这些三角坐标。' },
    stages, originalSideLipVolumes: original.userData.auditVolumes.filter(volume => volume.region === 'side-lip'), partialTopOverlaps,
    supportSamples, horizontalSamples, centralGableAirSamples: airSamples,
    diagnosis: { status: '原屋面交接具有真实楔形坡差，包口另有局部重叠和外侧硬封边；不是v2雪枕新增，阴影贡献尚未消融',
      geometry: '当前6602/6766/6768三角分别继承原304的172/208/210，均在门廊解析坡面；投影落入指定凸片。主坡与门廊坡面取外包络形成楔面和法线折线，删7cm包口后这些主并集三角仍在。',
      measuredFoldDegrees: mainNormal.angleTo(porchNormal) * 180 / Math.PI,
      mainWedge304Faces: [serializeFace(source172), serializeFace(source208), serializeFace(source210)],
      maximumOriginalWedgeVertexAboveMainMeters: Math.max(...[source172, source208, source210].flatMap(face => face.points.map(point => point.y - mainTop(point.x)))),
      externalSide304Face: serializeFace(side299), externalSideCurrentFace: 8877,
      externalSideHeightMeters: Math.max(...side299.points.map(point => point.y)) - Math.min(...side299.points.map(point => point.y)),
      geometryRaisedRoiSamplesWithAndWithoutLip: [currentStage.geometryRaisedSamples, diagnosticStage.geometryRaisedSamples],
      overlap: '同向顶面确有部分共面重叠，三角划分不同所以整三角哈希未检出重复。current8882在ROI内28个离散样本有多个共面支持；原304为29，删包口对照为1。明确几何冗余存在，仍不能单独证明JPEG暗片由z-fighting造成。',
      partialOverlapPairs: partialTopOverlaps.length,
      coverage: '直接删包口在20条侧向探针的8条失去先于真实木顶的雪覆盖；例z=2.315/y=3.0576，当前先击中x=2.895雪侧，删段后先可见x=2.875木侧。',
      lostSideCoverageSamples: lostCoverage.length,
      material: '原雪材质没有贴图、凹凸或位移；凸片顶面三角面法线与顶点法线最大误差小于0.001度，顶面内部三角法线插值没有v1那种偏差。主坡/门廊间的真实坡折及x=2.895外侧法线仍是硬折。',
      shadow: '原雪接收和投射阴影；本脚本不包含WebGL阴影消融，无法把任何具体暗片定量归因给阴影。' },
    candidateDirection: { productionChanged: false,
      prerequisite: '必须保留门廊木顶覆盖、沿法线3mm嵌入及中央9条半米空气射线；纯删除包口只用于诊断，侧向木顶暴露由horizontalSamples检验。',
      direction: '最小候选先把包口和主并集的重叠顶面/内部封面做真实外边界合并，保留x=±2.895木侧遮挡；再仅在主坡=门廊坡面附近做有限宽度的平滑外包络，顶面可微量抬升并圆顺外侧上缘，底面/中心空气带保持。单独删包口不能消除主并集楔面。',
      initialExplorationBounds: { creaseBlendHalfWidthMeters: [.06, .1], maximumExtraTopLiftMeters: .015, outerEdgeRadiusMeters: [.01, .02],
        status: '建议起始探索值，未生成、未验收候选', preserveWoodSideX: [-2.895, 2.895], minimumRemainingSnowAboveActualWoodMeters: .01 },
      supportExample: { x: 2.874, z: 2.315, actualWoodTopAboveMainMeters: .04179174382661488,
        originalSnowAboveWoodMeters: .04349553187182975, implication: '削到主坡高度会穿进真实木顶约4.18cm；局部圆顺须受木顶支持限制。' },
      scopeLimit: '不填满两屋面间空气，不削到主坡解析高度；平滑外包络只缓解真实坡折，外侧轮廓是否减轻仍需A/B。此方向含拓扑合并，需要用严于偶数边配对的外边界/覆盖专项验证。' },
    limits: ['相机与坐标匹配记录，但本脚本未读取实际像素深度，不把射线命中称像素归因。',
      '几何对照不更改灯或WebGL阴影；重叠可能影响明暗，需独立渲染消融确认。', '不安装任何候选，所有原生产及稳定雪模块保持。'] };
  fs.writeFileSync('docs/exploration/chalet-snow-junction-diagnosis.json', JSON.stringify(report, null, 2) + '\n');
  for (const geometry of [original, fixture, rim, rebuilt, noLip]) geometry.dispose(); basic.dispose();
  console.log(JSON.stringify({ ok: true, report: 'docs/exploration/chalet-snow-junction-diagnosis.json',
    scriptSha256: report.scriptSha256, stages: stages.map(({ name, triangles, totalRoiSnowHits, geometryRaisedSamples, coincidentTopSamples }) =>
      ({ name, triangles, totalRoiSnowHits, geometryRaisedSamples, coincidentTopSamples })),
    maximumWedgeAboveMainMeters: report.diagnosis.maximumOriginalWedgeVertexAboveMainMeters,
    foldDegrees: report.diagnosis.measuredFoldDegrees, outerSideHeightMeters: report.diagnosis.externalSideHeightMeters,
    partialOverlapPairs: partialTopOverlaps.length, summedPairOverlapAreaLocalSquareMeters: partialTopOverlaps.reduce((sum, pair) => sum + pair.surfaceArea, 0),
    lostSideCoverageSamples: lostCoverage.length, centralAirSamples: airSamples.length }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
