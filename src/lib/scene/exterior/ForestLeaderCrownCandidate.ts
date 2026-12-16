import * as THREE from 'three';
import { randomSource } from '../materials';

const textureWidth = 256, textureHeight = 128;
const installedForests = new WeakSet<THREE.InstancedMesh>();
type Stroke = { a: [number, number]; b: [number, number]; width: number; alpha: number };

/** 单张静态短松梢；保留连通主枝与不等长细针，透明边避免新增卡片格栅。 */
export function drawForestLeaderPineSpray(ctx: CanvasRenderingContext2D) {
  const rand = randomSource(42361), strokes: Stroke[] = [];
  const stroke = (points: [number, number][], width: number, color: string, alpha = 1) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.stroke();
    for (let i = 1; i < points.length; i++) strokes.push({ a: points[i - 1], b: points[i], width, alpha });
  };
  ctx.clearRect(0, 0, textureWidth, textureHeight); ctx.lineCap = 'round';
  const stemY = (x: number) => 64 - 2 * Math.sin((x - 8) / 240 * Math.PI);
  for (const [a, b, width] of [[8, 100, 2.6], [100, 196, 1.9], [196, 248, 1.1]])
    stroke(Array.from({ length: 9 }, (_, i) => {
      const x = a + (b - a) * i / 8; return [x, stemY(x)] as [number, number];
    }), width, '#52614a');
  let twigs = 0, needles = 0;
  for (let branch = 0; branch < 26; branch++) {
    const x = 9 + branch / 27 * 231 + (rand() - .5) * 3;
    const radius = 6 + 41 * Math.sin(branch / 27 * Math.PI) ** .82;
    for (const sign of [-1, 1]) {
      const y = stemY(x), ex = Math.min(247, x + 15 + rand() * 14);
      const ey = y + sign * radius * (.83 + rand() * .17);
      stroke([[x, y], [ex, ey]], 1.05, '#526d53'); twigs++;
      const dx = ex - x, dy = ey - y, length = Math.hypot(dx, dy), tx = dx / length, ty = dy / length;
      for (let needle = 0; needle < 10; needle++) {
        const t = (needle + .12 + rand() * .55) / 10, nx = x + dx * t, ny = y + dy * t;
        for (const flip of [-1, 1]) {
          const n = 4.8 + rand() * 5.1, angle = .42 + rand() * .55;
          const px = THREE.MathUtils.clamp(nx + (tx * Math.cos(angle) - ty * Math.sin(angle) * flip) * n, 5, 250);
          const py = THREE.MathUtils.clamp(ny + (ty * Math.cos(angle) + tx * Math.sin(angle) * flip) * n, 5, 123);
          const frost = rand() < .25, alpha = frost ? .78 + rand() * .22 : 1;
          const color = frost ? `rgba(212,226,215,${alpha})`
            : `rgb(${26 + rand() * 20},${58 + rand() * 32},${37 + rand() * 20})`;
          stroke([[nx, ny], [px, py]], .78 + rand() * .42, color, alpha); needles++;
        }
      }
    }
  }
  return { seed: 42361, twigs, needles, strokes, pixels: [textureWidth, textureHeight] };
}

/** 只为现有58棵树创建附加短枝；所有原实例与材质/纹理保持。 */
export function createForestLeaderCrownCandidate(forest: THREE.InstancedMesh, trunks: THREE.InstancedMesh) {
  if (!forest.isInstancedMesh || !trunks.isInstancedMesh || forest.count !== 58 || trunks.count !== 58
      || forest.instanceColor || trunks.instanceColor || forest.parent !== trunks.parent)
    throw new Error('顶梢候选需要同父级完整58棵原树冠/树干实例。');
  if (forest.children.some(child => child.userData.forestLeaderCrownCandidate))
    throw new Error('原松林已有顶梢候选，不能重复附加。');
  if (!forest.matrix.equals(trunks.matrix)) throw new Error('顶梢候选需要树冠/干使用相同局部变换。');
  const source = forest.geometry.getAttribute('position');
  const p = (trunks.geometry as THREE.CylinderGeometry).parameters;
  const material = forest.material as THREE.MeshStandardMaterial;
  if (!source || (forest.geometry.index?.count ?? source.count) / 3 !== 376
      || p.height !== 5.55 || p.radiusBottom !== .14 || (p.radiusTop !== .055 && p.radiusTop !== .022)
      || !material.isMeshStandardMaterial || material.alphaTest !== .36 || material.side !== THREE.DoubleSide)
    throw new Error('顶梢候选需要原376tri树冠与5.55m树干、双面alpha材质。');
  const sourceBounds = new THREE.Box3().setFromBufferAttribute(source);
  const tipY = Math.min(5.625, sourceBounds.max.y - .008);
  if (tipY <= 5.55 || sourceBounds.min.x >= -.4 || sourceBounds.max.x <= .4)
    throw new Error('原树冠范围不足以容纳克制顶梢。');
  const positions: number[] = [], uv: number[] = [];
  const treeBounds: Array<{ instance: number; minimum: number[]; maximum: number[]; sourceMinimum: number[]; sourceMaximum: number[] }> = [];
  const matrix = new THREE.Matrix4(), trunkMatrix = new THREE.Matrix4();
  let minRootClearance = Infinity, maxRadius = 0;
  for (let instance = 0; instance < 58; instance++) {
    forest.getMatrixAt(instance, matrix); trunks.getMatrixAt(instance, trunkMatrix);
    if (!matrix.elements.every(Number.isFinite) || !trunkMatrix.elements.every(Number.isFinite)) throw new Error('原林木矩阵含无效值。');
    const relative = matrix.clone().invert().multiply(trunkMatrix);
    const root = new THREE.Vector3().setFromMatrixPosition(relative);
    const unit = new THREE.Vector3().setFromMatrixScale(relative);
    if (Math.hypot(root.x, root.z) > .00002 || Math.abs(root.y - 2.775) > .00002
        || unit.distanceTo(new THREE.Vector3(1, 1, 1)) > .00002)
      throw new Error('原树冠/树干实例必须保持同根、同尺度。');
    const local: THREE.Vector3[] = [], rand = randomSource(57013 + instance * 73);
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, u0 = 0, u1 = 1) => {
      for (const [point, tex] of [[a, [u0, 0]], [b, [u1, 0]], [d, [u0, 1]],
        [b, [u1, 0]], [c, [u1, 1]], [d, [u0, 1]]] as const) {
        local.push(point); positions.push(...point.clone().applyMatrix4(matrix).toArray()); uv.push(...tex);
      }
    };
    const phase = instance * 2.3999 + (rand() - .5) * .26;
    for (let card = 0; card < 6; card++) {
      const angle = phase + card * Math.PI / 3 + (rand() - .5) * .09;
      const radial = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const axis = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle));
      const base = radial.clone().multiplyScalar(.074); base.y = 5.02;
      const shoulder = radial.clone().multiplyScalar(.078); shoulder.y = 5.53;
      const tip = radial.clone().multiplyScalar(.008).add(new THREE.Vector3(.009, 0, -.006)); tip.y = tipY;
      const edge = (center: THREE.Vector3, radius: number, sign: number) => center.clone().addScaledVector(axis, radius * sign);
      quad(edge(base, .085, -1), edge(shoulder, .095, -1), edge(shoulder, .095, 1), edge(base, .085, 1), .02, .53);
      quad(edge(shoulder, .095, -1), edge(tip, .004, -1), edge(tip, .004, 1), edge(shoulder, .095, 1), .53, 1);
    }
    for (const [band, count, y, length, width] of [[0, 3, 4.94, .38, .09], [1, 2, 5.2, .25, .067], [2, 1, 5.45, .145, .046]]) {
      for (let branch = 0; branch < count; branch++) {
        const angle = phase + band * 2.3999 + branch / count * Math.PI * 2 + (rand() - .5) * .25;
        const radius = length * (.9 + rand() * .2), rise = .06 + rand() * .035;
        const start = new THREE.Vector3(Math.cos(angle) * .012, y + (rand() - .5) * .032, Math.sin(angle) * .012);
        const end = start.clone().add(new THREE.Vector3(Math.cos(angle) * radius, rise, Math.sin(angle) * radius));
        const direction = end.clone().sub(start).normalize();
        for (let cross = 0; cross < 2; cross++) {
          const axis = new THREE.Vector3(-Math.sin(angle), .2, Math.cos(angle)).normalize().applyAxisAngle(direction, cross * 1.23);
          quad(start.clone().addScaledVector(axis, -width), end.clone().addScaledVector(axis, -width * .18),
            end.clone().addScaledVector(axis, width * .18), start.clone().addScaledVector(axis, width));
        }
      }
    }
    const localBounds = new THREE.Box3().setFromPoints(local);
    if (!sourceBounds.containsBox(localBounds)) throw new Error('新增顶梢必须处于原树冠包围范围。');
    const originalTree = sourceBounds.clone().applyMatrix4(matrix), candidateTree = localBounds.clone().applyMatrix4(matrix);
    treeBounds.push({ instance, minimum: candidateTree.min.toArray(), maximum: candidateTree.max.toArray(),
      sourceMinimum: originalTree.min.toArray(), sourceMaximum: originalTree.max.toArray() });
    minRootClearance = Math.min(minRootClearance, localBounds.min.y * new THREE.Vector3().setFromMatrixScale(matrix).y);
    for (const point of local) maxRadius = Math.max(maxRadius, Math.hypot(point.x, point.z));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geometry.computeVertexNormals();
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const canvas = document.createElement('canvas'); canvas.width = textureWidth; canvas.height = textureHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) { geometry.dispose(); throw new Error('无法创建静态顶梢素材。'); }
  const textureAudit = drawForestLeaderPineSpray(ctx), texture = new THREE.CanvasTexture(canvas);
  texture.name = 'forest-leader-static-short-pine-spray'; texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  const candidateMaterial = material.clone(); candidateMaterial.map = texture;
  candidateMaterial.onBeforeCompile = material.onBeforeCompile; candidateMaterial.customProgramCacheKey = material.customProgramCacheKey;
  candidateMaterial.name = 'forest-leader-crown-candidate-material';
  const mesh = new THREE.Mesh(geometry, candidateMaterial); mesh.name = 'forest-leader-crown-candidate';
  mesh.castShadow = false; mesh.receiveShadow = forest.receiveShadow;
  mesh.userData.forestLeaderCrownCandidate = true; mesh.userData.cameraObstacle = false;
  // 视觉附加不截获照片或通行交互射线；专项可直接调用原Mesh.raycast审计真实三角遮挡。
  mesh.raycast = () => {};
  const stats = { candidateVersion: 1, instances: 58, trianglesPerTree: 48, totalTriangles: positions.length / 9,
    triangleBudget: 3000, addedDraws: 1, addedMaterials: 1, addedTextures: 1, texturePixels: [textureWidth, textureHeight],
    textureBaseRgbaBytes: textureWidth * textureHeight * 4, addedLights: 0, perFrameUploads: 0,
    sourceCrownTop: sourceBounds.max.y, sourceTrunkTop: 5.55, candidateTip: tipY, leaderBase: 5.02,
    minimumHeightAboveRoot: minRootClearance, maximumLocalRadius: maxRadius,
    treeBounds, scope: '原58最终实例矩阵上的克制收尖顶梢与三带短枝；仅附加、原冠/干/根与主要树保留；1draw/2784tri/1静态小素材。' };
  if (stats.totalTriangles !== 2784 || stats.totalTriangles > 3000) {
    geometry.dispose(); candidateMaterial.dispose(); texture.dispose(); throw new Error('顶梢候选必须保持2784tri/3000上限。');
  }
  let disposed = false;
  return { mesh, stats, textureAudit, dispose() {
    if (disposed) return;
    if (mesh.parent) throw new Error('附加顶梢仍在场景，先归还挂载关系再释放。');
    geometry.dispose(); candidateMaterial.dispose(); texture.dispose(); disposed = true;
  } };
}

export function installForestLeaderCrownCandidate(forest: THREE.InstancedMesh, trunks: THREE.InstancedMesh) {
  if (installedForests.has(forest)) throw new Error('同一原松林不能重复附加顶梢。');
  const candidate = createForestLeaderCrownCandidate(forest, trunks); forest.add(candidate.mesh);
  installedForests.add(forest);
  let restored = false;
  return { ...candidate, restore() {
    if (restored) return;
    if (candidate.mesh.parent && candidate.mesh.parent !== forest)
      throw new Error('顶梢已由第三方重挂，保留其更改并等待归还。');
    forest.remove(candidate.mesh); candidate.dispose(); installedForests.delete(forest); restored = true;
  } };
}
