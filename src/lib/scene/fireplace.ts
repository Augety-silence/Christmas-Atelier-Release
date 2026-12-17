import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { atmosphereAt } from './cpuAtmosphere';
import { mineralSurface, randomSource, softParticleTexture, surfaceTexture, woodSurface } from './materials';
import { createCandle } from './props/Candle';
import { attachFireSparkLifetime } from './FireSparkLifetime';
import { addMantelStockings } from './home/MantelStockings';
import { addMantelEvergreen } from './home/MantelEvergreen';

let forgedIron: THREE.MeshStandardMaterial | undefined;
function ironSurface() {
  if (forgedIron) return forgedIron;
  const relief = mineralSurface('#ffffff', 'metal').bumpMap;
  forgedIron = new THREE.MeshStandardMaterial({
    name: 'hearth-forged-iron', color: '#413b35', metalness: .6,
    roughness: .87, bumpMap: relief, roughnessMap: relief,
    bumpScale: .00014, envMapIntensity: .8,
  });
  return forgedIron;
}

export function createFireplace() {
  const root = new THREE.Group();
  root.name = 'fireplace';
  root.userData.fireplace = true;
  root.userData.burning = true;
  const rand = randomSource(809);
  const stone = mineralSurface('#9c8c76');
  const timber = woodSurface('#a78a64',37);
  timber.name = 'interior-oak-mantel';
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m: THREE.Material = stone,
  ) => {
    const o = new THREE.Mesh(m===stone?new RoundedBoxGeometry(w,h,d,1,Math.min(.009,h/6,w/6)):new THREE.BoxGeometry(w,h,d), m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    root.add(o);
    return o;
  };
  box(2.7, 0.17, 1.25, 0, 0.085, 0.3);
  box(
    1.7,
    1.35,
    0.1,
    0,
    0.8,
    -0.28,
    new THREE.MeshStandardMaterial({ color: '#211917', roughness: 1 }),
  );
  const mortar = new THREE.MeshStandardMaterial({
    color: '#a4947f',
    roughness: 1,
  });
  // 灰浆完全收进石块体积；只在砖缝露出，外侧面不会共面闪烁。
  for (const side of [-1, 1])
    box(0.334, 1.3, 0.742, side * 1.02, 0.84, 0.045, mortar);
  const masonryCore = box(2.498, 1.21, 0.48, 0, 2.10, -0.131, mortar);
  masonryCore.name = 'recessed-masonry-core';
  // 保留一次实例绘制，微鼓石面和不等边缘削弱规则积木感。
  const stoneGeometry=new RoundedBoxGeometry(1,1,1,3,.026);
  const stonePoints=stoneGeometry.getAttribute('position');
  for(let i=0;i<stonePoints.count;i++){
    const x=stonePoints.getX(i),y=stonePoints.getY(i),z=stonePoints.getZ(i);
    const face=Math.max(0,1-4*x*x)*Math.max(0,1-4*y*y);
    const edgeX = .007 * (Math.sin(y * 7 + z * 5) * .6 + Math.cos(y * 11 - z * 3) * .4);
    const edgeY = .006 * (Math.sin(x * 8 - z * 4) * .7 + Math.cos(x * 13 + z * 5) * .3);
    const faceRelief = .013 * face * (1 + .42 * Math.sin(x * 7 + y * 4) + .27 * Math.cos(x * 5 - y * 8));
    stonePoints.setXYZ(i, x + edgeX, y + edgeY, z + Math.sign(z) * faceRelief);
  }
  stoneGeometry.computeVertexNormals();
  stoneGeometry.computeBoundingBox();
  const masonry = new THREE.InstancedMesh(
    stoneGeometry,
    stone,
    42,
  );
  masonry.name = 'fireplace-stones';
  masonry.castShadow = masonry.receiveShadow = true;
  const block = new THREE.Object3D();
  let stoneIndex = 0;
  const addStone = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
  ) => {
    block.position.set(x, y, z);
    block.scale.set(w, h, d);
    block.rotation.y=stoneIndex%2?Math.PI:0;
    block.updateMatrix();
    masonry.setMatrixAt(stoneIndex, block.matrix);
    masonry.setColorAt(
      stoneIndex++,
      new THREE.Color().setScalar(0.9 + rand() * 0.16),
    );
  };
  for (const side of [-1, 1])
    for (let row = 0; row < 6; row++)
      addStone(0.36 + rand() * 0.004, 0.222 + rand() * 0.003, 0.753 + rand() * 0.004,
        side * 1.02, 0.29 + row * 0.23 + (rand() - 0.5) * 0.0015, 0.05);
  const courseWeights = [
    [0.76, 1.11, 0.90, 1.06, 0.93, 1.24],
    [1.16, 0.83, 1.20, 0.74, 1.05, 1.02],
    [0.92, 1.19, 0.72, 1.14, 1.04, 0.99],
    [1.20, 0.78, 1.10, 0.92, 1.18, 0.82],
    [0.81, 1.14, 1.02, 0.77, 1.16, 1.10],
  ];
  const courseHeights = [0.236, 0.246, 0.240, 0.249, 0.236];
  const joint = 0.009;
  let courseBottom = 1.512;
  for (let row = 0; row < 5; row++) {
    const weights = courseWeights[row].map(weight => weight + (rand() - 0.5) * 0.05);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let left = -1.26;
    for (let col = 0; col < 6; col++) {
      const width = (2.52 - joint * 5) * weights[col] / total;
      addStone(width, courseHeights[row] + (rand() - 0.5) * 0.002,
        0.492 + rand() * 0.004, left + width / 2,
        courseBottom + courseHeights[row] / 2 + (rand() - 0.5) * 0.0015, -0.13 + rand() * 0.002);
      left += width + joint;
    }
    courseBottom += courseHeights[row] + 0.008;
  }
  masonry.userData.courseJoint = joint;
  masonry.userData.fixedStoneCount = 42;
  root.add(masonry);
  // 炉罩、收口、烟管和顶板形成连续烟道，烟管实际穿入天花板。
  const iron = ironSurface();
  const hoodGeometry = new THREE.BufferGeometry();
  hoodGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        -1.285, -0.225, -0.47, 1.285, -0.225, -0.47, 1.285, -0.225, 0.47,
        -1.285, -0.225, 0.47, -0.29, 0.225, -0.24, 0.29, 0.225, -0.24, 0.29,
        0.225, 0.24, -0.29, 0.225, 0.24,
      ],
      3,
    ),
  );
  hoodGeometry.setIndex([
    0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0, 4,
    7, 6, 4, 6, 5,
  ]);
  const hoodFaces = hoodGeometry.toNonIndexed();
  hoodFaces.computeVertexNormals();
  const hoodPoints = hoodFaces.getAttribute('position');
  const hoodNormals = hoodFaces.getAttribute('normal');
  const hoodUvs: number[] = [];
  for (let i = 0; i < hoodPoints.count; i++) {
    const nx = Math.abs(hoodNormals.getX(i));
    const ny = Math.abs(hoodNormals.getY(i));
    const nz = Math.abs(hoodNormals.getZ(i));
    hoodUvs.push((nx > ny && nx > nz ? hoodPoints.getZ(i) : hoodPoints.getX(i)) / .08,
      (ny > nx && ny > nz ? hoodPoints.getZ(i) : hoodPoints.getY(i)) / .08);
  }
  hoodFaces.setAttribute('uv', new THREE.Float32BufferAttribute(hoodUvs, 2));
  hoodGeometry.dispose();
  const hood = new THREE.Mesh(hoodFaces, iron);
  hood.name = 'chimney-hood';
  hood.position.set(0, 2.96, -0.13);
  hood.castShadow = true;
  root.add(hood);
  box(2.65, 0.065, 0.97, 0, 2.755, -0.13, iron);
  const flue = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.19, 0.73, 64),
    iron,
  );
  flue.name = 'continuous-flue';
  flue.position.set(0, 3.5, -0.13);
  flue.castShadow = true;
  root.add(flue);
  for (const y of [3.15, 3.46, 3.74]) {
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.218, 0.218, 0.04, 64),
      iron,
    );
    collar.position.set(0, y, -0.13);
    root.add(collar);
  }
  box(0.61, 0.045, 0.61, 0, 3.76, -0.13, iron);
  box(2.65, 0.16, 0.95, 0, 1.48, 0.15, timber);
  const ember = new THREE.MeshStandardMaterial({
    color: '#25180f',
    map: surfaceTexture('bark'),
    bumpMap: stone.bumpMap,
    bumpScale: .00065,
    roughnessMap: stone.roughnessMap,
    emissive: '#8c2309',
    emissiveIntensity: 0.12,
    roughness: 1,
  });
  for (let i = 0; i < 6; i++) {
    const log = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.12, 0.94, 32),
      ember,
    );
    log.rotation.set(Math.PI / 2, 0, i % 2 ? 0.35 : -0.35);
    log.position.set(
      ((i % 3) - 1) * 0.28,
      0.28 + Math.floor(i / 3) * 0.14,
      0.28,
    );
    root.add(log);
  }
  const flameMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, flameSway: { value: 0 }, strength: { value: .54 } },
    vertexShader:
      'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `varying vec2 vUv; uniform float time; uniform float flameSway; uniform float strength;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      void main(){
        vec2 p=vUv;
        float coarse=noise(vec2(p.x*5.0,p.y*3.2-time*1.35));
        float detail=noise(vec2(p.x*12.0+coarse,p.y*7.0-time*2.15));
        float width=pow(1.0-p.y,1.2)*.42;
        float center=.5+sin(p.y*5.0-flameSway)*p.y*.11;
        float edge=abs(p.x-center)+(coarse-.5)*.18+(detail-.5)*.055;
        float a=1.0-smoothstep(width-.045,width+.045,edge);
        a*=1.0-smoothstep(.40+coarse*.37,1.0,p.y);
        a*=smoothstep(0.0,.12,p.y)*(.48+detail*.52);
        float core=pow(1.0-p.y,2.4)*(1.0-smoothstep(.0,.30,abs(p.x-center)));
        vec3 color=mix(vec3(1.10,.16,.012),vec3(1.30,.74,.21),core);
        gl_FragColor=vec4(color,a*strength);
      }`,
  });
  const fire = new THREE.Group();
  fire.name = 'firebox-flames';
  fire.userData.dynamic = true;
  for (let i = 0; i < 5; i++) {
    const flame = new THREE.Mesh(
      new THREE.PlaneGeometry(0.68 + (i % 3) * 0.13, 0.92 + (i % 2) * 0.22),
      flameMaterial,
    );
    flame.position.set((i - 2) * 0.17, 0.69 + (i % 2) * 0.10, 0.24 + (i % 2) * 0.06);
    flame.rotation.y = (i * Math.PI) / 5;
    fire.add(flame);
  }
  root.add(fire);
  const sparks = new THREE.Points(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.Float32BufferAttribute(new Float32Array(54 * 3), 3),
    ),
    new THREE.PointsMaterial({
      color: '#ffc166',
      map: softParticleTexture(),
      size: 0.022,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  sparks.name = 'firebox-sparks';
  const sparkTime = attachFireSparkLifetime(sparks.geometry, sparks.material);
  root.add(sparks);
  const light = new THREE.PointLight('#ffac52', 12, 11, 2);
  light.position.set(0, 0.85, 0.7);
  root.add(light);

  const mantelCandles = [-1.12, 1.12].map(x => {
    const candle = createCandle({ name: 'mantel-candle' });
    candle.root.position.set(x, 1.56, 0.31);
    candle.root.scale.setScalar(1.1);
    root.add(candle.root);
    return candle;
  });
  addMantelStockings(root, iron);
  addMantelEvergreen(root, timber);
  let burning = true;
  let reducedMotion = false;
  return {
    root,
    light,
    setBurning(value: boolean) {
      burning = value;
      root.userData.burning = value;
      fire.visible = value;
      sparks.visible = value && !reducedMotion;
      ember.emissiveIntensity = value ? 0.12 : 0;
      light.visible = value;
      for (const candle of mantelCandles) candle.setBurning(value);
    },
    update(time: number, reduced = false) {
      reducedMotion = reduced;
      const phase = reduced || !Number.isFinite(time) ? 0 : time;
      for (const candle of mantelCandles) candle.update(phase, reduced);
      flameMaterial.uniforms.time.value = phase;
      // 摆动只需要一个角周期；在CPU求余，保留原时间字段及燃烧纹理的时间逻辑。
      const sway = (phase * 1.4) % (Math.PI * 2);
      flameMaterial.uniforms.flameSway.value = Number.isFinite(sway) ? sway : 0;
      sparkTime.value = phase;
      sparks.visible = burning && !reduced;
      if (!burning) return;
      light.intensity = 10.5 * atmosphereAt(phase).fireGlow;
      // 保留静态暖光和火焰；飞火星隐藏后不再上传位置缓冲。
      if (reduced) return;
      const p = sparks.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const t = (phase * 0.22 + i * 0.173) % 1;
        p.setXYZ(
          i,
          Math.sin(i * 7 + t) * 0.46 * (1 - t),
          0.35 + t * 1.6,
          0.3 + Math.cos(i) * 0.15,
        );
      }
      p.needsUpdate = true;
    },
  };
}
