import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';
import { createChalet } from './chalet';
import { firGeometry, firMaterial } from './foliage';
import { cylinderBetween, randomSource, surfaceTexture } from './materials';
import type { WorldId } from './types';
import { createNeighbourhood, NEIGHBOUR_HOMES } from './exterior/Neighbourhood';
import { createExplorationWorld } from './exterior/ExplorationWorld';
import { clearNeighbourTrail } from './exterior/NeighbourTrailClearance';
import { createForestRootContact } from './exterior/ForestRootContact';
import { clearNeighbourTrailStones } from './exterior/NeighbourStoneClearance';
import { openNeighbourTrailFence } from './exterior/NeighbourTrailOpening';

const noise = new ImprovedNoise();
let granularSurface: THREE.DataTexture | undefined;

/** 雪粒与石面只复用一张线性微表面；颜色图不承担高度或粗糙度。 */
function landscapeMicroSurface() {
  if (granularSurface) return granularSurface;
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2;
    const grain = Math.sin(u * 43 + Math.sin(v * 11)) * Math.sin(v * 47 + Math.sin(u * 7));
    const soft = Math.cos(u * 9 + v * 13) * Math.cos(v * 17 - u * 5);
    const i = (y * size + x) * 4;
    pixels[i] = Math.round(128 + grain * 9 + soft * 4);
    pixels[i + 1] = Math.round(244 + grain * 3);
    pixels[i + 2] = 128;
    pixels[i + 3] = 255;
  }
  granularSurface = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  granularSurface.name = 'landscape-granular-linear-micro-surface';
  granularSurface.colorSpace = THREE.NoColorSpace;
  granularSurface.wrapS = granularSurface.wrapT = THREE.RepeatWrapping;
  granularSurface.repeat.set(24, 24);
  granularSurface.minFilter = THREE.LinearMipmapLinearFilter;
  granularSurface.magFilter = THREE.LinearFilter;
  granularSurface.generateMipmaps = true;
  granularSurface.anisotropy = 4;
  granularSurface.needsUpdate = true;
  return granularSurface;
}

/** 以原雪地180米的UV尺度采样微表面，避免小雪堆/石块把整幅纹理挤进自身。 */
function matchLandscapeMicroScale(material: THREE.MeshStandardMaterial) {
  const previousCompile = material.onBeforeCompile;
  const previousCacheKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    shader.vertexShader = 'varying vec2 vLandscapeMicroUv;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 landscapeMicroWorld = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        landscapeMicroWorld = instanceMatrix * landscapeMicroWorld;
      #endif
      landscapeMicroWorld = modelMatrix * landscapeMicroWorld;
      vLandscapeMicroUv = vec2( landscapeMicroWorld.x + 90.0, 90.0 - landscapeMicroWorld.z ) * ( 24.0 / 180.0 );`,
    );
    shader.fragmentShader = 'varying vec2 vLandscapeMicroUv;\n' + shader.fragmentShader
      .replace('#include <bumpmap_pars_fragment>',
        THREE.ShaderChunk.bumpmap_pars_fragment.replaceAll('vBumpMapUv', 'vLandscapeMicroUv'))
      .replace('#include <roughnessmap_fragment>',
        THREE.ShaderChunk.roughnessmap_fragment.replaceAll('vRoughnessMapUv', 'vLandscapeMicroUv'));
  };
  material.customProgramCacheKey = () => `${previousCacheKey()}:landscape-world-micro-v1`;
}

/** 山脊处于更远的背景层；保留距离雾，以宽缓的空气色读出北向三层轮廓。 */
function matchMountainDepth(material: THREE.MeshStandardMaterial) {
  const previousCompile = material.onBeforeCompile;
  const previousCacheKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>',
      THREE.ShaderChunk.fog_fragment.replace('fogDensity * fogDensity', 'fogDensity * fogDensity * 0.16'));
  };
  material.customProgramCacheKey = () => `${previousCacheKey()}:winter-mountain-depth-v1`;
}

function terrainHeight(x: number, z: number) {
  const radius = Math.sqrt(x * x + z * z);
  const fade = THREE.MathUtils.smoothstep(radius, 4.5, 12);
  return (
    (noise.noise(x * 0.08, z * 0.08, 1) * 1.3 +
      noise.noise(x * 0.23, z * 0.23, 6) * 0.3) *
      fade -
    0.08
  );
}

/** 只把侵入原西岸雪路的林木向西移开；不重排随机实例或裁改共享松枝。 */
function clearWestTrail(forest: THREE.InstancedMesh, trunks: THREE.InstancedMesh,
  exploration: THREE.Group, groundHeight: (x: number, z: number) => number) {
  const trail = exploration.getObjectByName('exploration-two-bank-walking-trails') as
    THREE.Mesh<THREE.BufferGeometry> | undefined;
  const positions = trail?.geometry.attributes.position;
  if (!positions || positions.count < 650) throw new Error('西岸净空需要原两岸雪路网格');
  // 每条原路65行、每行5点，第二条的中列就是西岸真实中心线。
  const centerline = Array.from({ length: 65 }, (_, row) =>
    new THREE.Vector3().fromBufferAttribute(positions, 325 + row * 5 + 2));
  const clearance = .55 + .23;
  const corridor = centerline.slice(1).map((point, index) => {
    const previous = centerline[index];
    return new THREE.Box3(
      new THREE.Vector3(Math.min(previous.x, point.x) - clearance, -Infinity,
        Math.min(previous.z, point.z) - clearance),
      new THREE.Vector3(Math.max(previous.x, point.x) + clearance, Infinity,
        Math.max(previous.z, point.z) + clearance),
    );
  });
  forest.geometry.computeBoundingBox();
  const localBounds = forest.geometry.boundingBox;
  if (!localBounds) throw new Error('西岸净空需要真实松枝边界');
  const crownMatrix = new THREE.Matrix4(), trunkMatrix = new THREE.Matrix4();
  const crownBounds = new THREE.Box3();
  const intersectsTrail = () => corridor.some(segment => segment.intersectsBox(crownBounds));
  let moved = false;
  for (let i = 0; i < forest.count; i++) {
    forest.getMatrixAt(i, crownMatrix);
    crownBounds.copy(localBounds).applyMatrix4(crownMatrix);
    if (!intersectsTrail()) continue;
    trunks.getMatrixAt(i, trunkMatrix);
    const originalX = crownMatrix.elements[12], z = crownMatrix.elements[14];
    const trunkOffset = trunkMatrix.elements[13] - crownMatrix.elements[13];
    let clear = false;
    for (let step = 1; step <= 128; step++) {
      const x = originalX - step * .25;
      crownMatrix.elements[12] = x;
      crownMatrix.elements[13] = groundHeight(x, z);
      crownBounds.copy(localBounds).applyMatrix4(crownMatrix);
      if (intersectsTrail() || NEIGHBOUR_HOMES.some(home =>
        Math.hypot(x - home.x, z - home.z) <= 5.3 * home.scale) || Math.hypot(x - 5.6, z + 4.8) <= 5.3) continue;
      clear = true;
      break;
    }
    if (!clear) throw new Error(`西岸林木${i}无法保持住宅与雪路净空`);
    trunkMatrix.elements[12] = crownMatrix.elements[12];
    trunkMatrix.elements[13] = crownMatrix.elements[13] + trunkOffset;
    forest.setMatrixAt(i, crownMatrix);
    trunks.setMatrixAt(i, trunkMatrix);
    moved = true;
  }
  if (moved) {
    forest.instanceMatrix.needsUpdate = true;
    trunks.instanceMatrix.needsUpdate = true;
    forest.boundingBox = forest.boundingSphere = null;
    trunks.boundingBox = trunks.boundingSphere = null;
  }
}

export function createLandscape() {
  const root = new THREE.Group();
  const rand = randomSource(11839);
  const texture = surfaceTexture('snow');
  texture.repeat.set(24, 24);
  texture.anisotropy = 4;
  const microSurface = landscapeMicroSurface();
  const snowMaterial = new THREE.MeshStandardMaterial({
    name: 'landscape-soft-snow',
    color: '#dce7e9',
    map: texture,
    bumpMap: microSurface,
    roughnessMap: microSurface,
    bumpScale: 0.004,
    roughness: 0.98,
  });
  matchLandscapeMicroScale(snowMaterial);
  const terrain = new THREE.PlaneGeometry(180, 180, 160, 160);
  terrain.rotateX(-Math.PI / 2);
  const positions = terrain.attributes.position;
  for (let i = 0; i < positions.count; i++)
    positions.setY(i, terrainHeight(positions.getX(i), positions.getZ(i)));
  terrain.computeVertexNormals();
  const ground = new THREE.Mesh(terrain, snowMaterial);
  ground.name = 'landscape-snow-ground';
  ground.userData.cameraObstacle = false;
  ground.receiveShadow = true;
  root.add(ground);
  // 按真实三角网格插值，远景基础和雪路不使用噪声函数近似地面。
  const groundHeight = (x: number, z: number) => {
    const column = THREE.MathUtils.clamp((x + 90) / 1.125, 0, 159.999999);
    const row = THREE.MathUtils.clamp((z + 90) / 1.125, 0, 159.999999);
    const cx = Math.floor(column), rz = Math.floor(row), u = column - cx, v = row - rz;
    const a = rz * 161 + cx, b = a + 161, c = b + 1, d = a + 1;
    return u + v <= 1
      ? positions.getY(a) * (1 - u - v) + positions.getY(b) * v + positions.getY(d) * u
      : positions.getY(b) * (1 - u) + positions.getY(d) * (1 - v) + positions.getY(c) * (u + v - 1);
  };
  const bark = surfaceTexture('bark');
  bark.anisotropy = 4;
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.055, 0.14, 5.55, 32),
    new THREE.MeshStandardMaterial({
      name: 'landscape-fir-bark',
      color: '#615548',
      map: bark,
      roughness: 1,
    }),
    58,
  );
  trunks.name = 'landscape-fir-trunks';
  const forestMaterial = firMaterial();
  const forest = new THREE.InstancedMesh(firGeometry(), forestMaterial, 58);
  forest.name = 'landscape-frosted-firs';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 58; i++) {
    let x = 0, z = 0;
    for (let attempt = 0; attempt < 40; attempt++) {
      const angle = rand() * Math.PI * 2;
      const radius = 10 + rand() * 34;
      x = Math.cos(angle) * radius;
      z = Math.sin(angle) * radius;
      if (NEIGHBOUR_HOMES.every(home => Math.hypot(x - home.x, z - home.z) > 5.3 * home.scale) &&
        Math.hypot(x - 5.6, z + 4.8) > 5.3) break;
    }
    const scale = 0.58 + rand() * 0.95;
    dummy.position.set(x, terrainHeight(x, z), z);
    dummy.rotation.y = rand() * Math.PI * 2;
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    forest.setMatrixAt(i, dummy.matrix);
    dummy.position.y += 2.775 * scale;
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
  }
  forest.castShadow = false;
  trunks.castShadow = false;
  root.add(forest, trunks);
  const mountains = new THREE.Group();
  mountains.name = 'winter-layered-mountain-ridges';
  const mountainColors = [['#627887', '#9fafb9'], ['#879eaf', '#bdcbd4'], ['#a4b7c6', '#d2dce1']];
  for (let ridge = 0; ridge < 3; ridge++) {
    const geometry = new THREE.PlaneGeometry(220, 50, 100, 25);
    geometry.rotateX(-Math.PI / 2);
    const p = geometry.attributes.position;
    const colors: number[] = [], low = new THREE.Color(mountainColors[ridge][0]), high = new THREE.Color(mountainColors[ridge][1]);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const edge = Math.sin(((z + 25) / 50) * Math.PI);
      const mound = (center: number, width: number) => Math.exp(-(((x - center) / width) ** 2));
      // 近层两侧宽峰把木屋后的低山口留出来；远层逐级抬高，避免同一剪影重复三次。
      const broadPeak = ridge === 0 ? 7 + 18 * mound(-38, 28) + 14 * mound(40, 30)
        : ridge === 1 ? 12 + 16 * mound(-55, 38) + 21 * mound(22, 32)
        : 18 + 21 * mound(-16, 44) + 11 * mound(60, 38);
      const peak = broadPeak + noise.noise(x * .025, ridge * .37, 4) * 1.3
        + noise.noise(x * .06, ridge * .42, 7) * .6;
      const height = peak * edge;
      p.setY(i, height - 2);
      const tint = low.clone().lerp(high, .24 + .62 * THREE.MathUtils.clamp(height / (ridge === 0 ? 27 : ridge === 1 ? 35 : 42), 0, 1));
      colors.push(tint.r, tint.g, tint.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 1 });
    matchMountainDepth(material);
    const mountain = new THREE.Mesh(geometry, material);
    mountain.name = `winter-mountain-ridge-${ridge + 1}`;
    mountain.position.z = -58 - ridge * 22;
    mountains.add(mountain);
  }
  root.add(mountains);
  const chalet = createChalet();
  chalet.root.position.set(5.6, -0.04, -4.8);
  chalet.root.rotation.y = -0.14;
  chalet.root.scale.setScalar(1.06);
  root.add(chalet.root);
  const neighbourhood = createNeighbourhood(groundHeight, snowMaterial);
  root.add(neighbourhood);
  const fence = new THREE.Group();
  const fenceMaterial = new THREE.MeshStandardMaterial({
    name: 'landscape-weathered-fence',
    color: '#89755d',
    map: bark,
    roughness: 0.95,
  });
  const posts = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.052, 0.068, 1, 32),
    fenceMaterial,
    21,
  );
  posts.name = 'landscape-fence-posts';
  const rails = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.03, 0.037, 1, 32),
    fenceMaterial,
    38,
  );
  let postIndex = 0;
  let railIndex = 0;
  for (let i = 0; i < 22; i++) {
    if (i === 0) continue;
    const x = i < 11 ? -14 + i * 0.9 : 9.4 + (i - 11) * 0.9;
    const z = -3.8 + Math.sin(x * 0.16) * 0.35;
    const y = terrainHeight(x, z);
    dummy.position.set(x, y + 0.55, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1.1, 1);
    dummy.updateMatrix();
    posts.setMatrixAt(postIndex++, dummy.matrix);
    if (i !== 10 && i !== 21)
      for (const height of [0.33, 0.82]) {
        const nextX = x + 0.9;
        const nextZ = -3.8 + Math.sin(nextX * 0.16) * 0.35;
        cylinderBetween(
          new THREE.Vector3(x, y + height, z),
          new THREE.Vector3(nextX, terrainHeight(nextX, nextZ) + height, nextZ),
          1,
          dummy,
        );
        rails.setMatrixAt(railIndex++, dummy.matrix);
      }
  }
  posts.castShadow = true;
  rails.castShadow = true;
  fence.add(posts, rails);
  root.add(fence);
  const rocks = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 2),
    new THREE.MeshStandardMaterial({ name: 'landscape-matte-stones', color: '#aab8b7',
      bumpMap: microSurface, roughnessMap: microSurface, bumpScale: 0.003, roughness: 0.98 }),
    18,
  );
  rocks.name = 'landscape-snow-side-stones';
  matchLandscapeMicroScale(rocks.material as THREE.MeshStandardMaterial);
  for (let i = 0; i < 18; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = 3.8 + rand() * 15;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    dummy.position.set(x, terrainHeight(x, z) - 0.06, z);
    dummy.rotation.set(rand(), rand() * 3, rand());
    dummy.scale.set(
      0.2 + rand() * 0.65,
      0.12 + rand() * 0.24,
      0.22 + rand() * 0.5,
    );
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
  }
  rocks.castShadow = true;
  root.add(rocks);
  const footprints = new THREE.Group();
  footprints.name = 'snow-footprints';
  footprints.userData.cameraObstacle = false;
  const trackMaterial = new THREE.MeshStandardMaterial({
    color: '#a0b2bc',
    roughness: 1,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const footprintGeometry = new THREE.CircleGeometry(0.11, 64);
  for (let i = 0; i < 36; i++) {
    const t = i / 35;
    const x = 2.8 + t * 2.2 + Math.sin(t * 4) * 0.35 + (i % 2 ? 0.11 : -0.11);
    const z = 8 - t * 8.4;
    const print = new THREE.Mesh(footprintGeometry, trackMaterial);
    print.rotation.x = -Math.PI / 2;
    print.rotation.z = -0.2;
    print.scale.y = 1.65;
    print.position.set(x, terrainHeight(x, z) + 0.008, z);
    footprints.add(print);
  }
  root.add(footprints);
  const snowbanks = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 48, 32),
    snowMaterial,
    24,
  );
  for (let i = 0; i < 24; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = 3.0 + rand() * 12;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    dummy.position.set(x, terrainHeight(x, z) - 0.08, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(
      0.35 + rand() * 0.9,
      0.1 + rand() * 0.14,
      0.35 + rand() * 0.7,
    );
    dummy.updateMatrix();
    snowbanks.setMatrixAt(i, dummy.matrix);
  }
  snowbanks.receiveShadow = true;
  root.add(snowbanks);
  chalet.root.updateWorldMatrix(true, false);
  const porchApproach = chalet.root.localToWorld(new THREE.Vector3(0, 0, 4.33));
  const exploration = createExplorationWorld(groundHeight, snowMaterial, rocks.material as THREE.MeshStandardMaterial,
    { x: porchApproach.x, z: porchApproach.z });
  root.add(exploration.root);
  clearWestTrail(forest, trunks, exploration.root, groundHeight);
  clearNeighbourTrail(forest, trunks, root, groundHeight);
  clearNeighbourTrailStones(rocks, root, groundHeight);
  openNeighbourTrailFence(posts, rails, root.getObjectByName('neighbour-snow-footpath') as THREE.Mesh<THREE.BufferGeometry>);
  root.add(createForestRootContact(trunks, ground));
  function setWorld(world: WorldId) {
    chalet.root.visible = true;
    fence.visible = chalet.root.visible;
    footprints.visible = chalet.root.visible;
    mountains.visible = world !== 'chalet';
    snowMaterial.color.set(world === 'alpine' ? '#edf1ee' : '#dce7e9');
  }
  return {
    root,
    chalet,
    snowMaterial,
    forestMaterial,
    terrainHeight: groundHeight,
    groundHeight: exploration.walkHeight,
    walkObstacles: exploration.walkObstacles,
    exploration,
    setWorld,
    update: chalet.update,
  };
}
