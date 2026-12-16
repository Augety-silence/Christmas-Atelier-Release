import * as THREE from 'three';

/** 杯口附近的短散热气：一层一次绘制，粒子随年龄扩散后消失。 */
export function addHotDrinkSteam(room: THREE.Group) {
  const cups: THREE.Object3D[] = [];
  room.traverse(object => {
    if (object.userData.detailProp === 'coffee-cup' && object instanceof THREE.Group)
      cups.push(object);
  });
  const positions: number[] = [], anchors: number[] = [], phases: number[] = [];
  const uvs: number[] = [], indices: number[] = [];
  const puffs = 5, height = .18;
  const point = new THREE.Vector3(), bounds = new THREE.Box3();
  room.updateWorldMatrix(true, true);
  cups.forEach((cup, cupIndex) => {
    point.set(0, .1303, 0); cup.localToWorld(point); room.worldToLocal(point);
    bounds.expandByPoint(point.clone().add(new THREE.Vector3(-.13, -.025, -.13)));
    bounds.expandByPoint(point.clone().add(new THREE.Vector3(.13, .24, .13)));
    for (let puff = 0; puff < puffs; puff++) {
      const start = positions.length / 3;
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        positions.push(point.x, point.y, point.z);
        anchors.push(point.x, point.y, point.z);
        phases.push(puff / puffs + cupIndex * .137);
        uvs.push(x, y);
      }
      indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('anchor', new THREE.Float32BufferAttribute(anchors, 3));
  geometry.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 1));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.boundingBox = bounds;
  geometry.boundingSphere = bounds.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 0) : bounds.getBoundingSphere(new THREE.Sphere());
  const material = new THREE.ShaderMaterial({
    name: 'warm-drink-vapour', transparent: true, depthWrite: false,
    depthTest: true, side: THREE.DoubleSide,
    uniforms: { time: { value: 0 }, vapourCycle: { value: 0 }, vapourColor: { value: new THREE.Color('#e9dfcd') } },
    vertexShader: `
      attribute vec3 anchor;
      attribute float phase;
      uniform float vapourCycle;
      varying vec2 vPuffUv;
      varying float vAge;
      void main() {
        float age = fract(vapourCycle + phase);
        vec3 centre = anchor;
        centre.y += 0.018 + 0.15 * age;
        centre.x += sin(phase * 19.0 + age * 3.5) * (0.006 + age * 0.025);
        centre.z += cos(phase * 23.0 + age * 2.5) * (0.005 + age * 0.018);
        vec4 view = modelViewMatrix * vec4(centre, 1.0);
        float size = 0.024 + 0.060 * age;
        view.xy += (uv - 0.5) * vec2(size, size * 1.15);
        gl_Position = projectionMatrix * view;
        vPuffUv = uv; vAge = age;
      }`,
    fragmentShader: `
      uniform vec3 vapourColor;
      varying vec2 vPuffUv;
      varying float vAge;
      void main() {
        vec2 p = (vPuffUv - 0.5) * 2.0;
        float radius = dot(p, p);
        float soft = exp(-radius * 3.5) * (1.0 - smoothstep(0.5, 1.0, radius));
        float life = smoothstep(0.0, 0.12, vAge) * (1.0 - smoothstep(0.25, 1.0, vAge));
        gl_FragColor = vec4(vapourColor, soft * life * 0.075);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.visible = cups.length > 0;
  mesh.name = 'hot-drink-steam';
  mesh.raycast = () => {};
  mesh.renderOrder = 3;
  mesh.userData = { cups: cups.length, puffsPerCup: puffs, verticesPerCup: puffs * 4,
    triangles: indices.length / 3, newDraws: cups.length ? 1 : 0,
    newTextures: 0, newLights: 0, perFrameBufferUploads: 0, heightMetres: height,
    deterministic: true, walkObstacle: false };
  room.add(mesh);
  return {
    mesh,
    update(time: number, reducedMotion = false) {
      mesh.visible = cups.length > 0 && !reducedMotion;
      const safeTime = Number.isFinite(time) ? Math.max(0, time) : 0;
      // 先用 CPU 双精度求有界相位，避免长会话把大秒数传入 Shader 后失去小数精度。
      // 保留原时间字段供摄影定位/审计使用；恢复动态效果直接从绝对时间求值，不累加帧步长。
      material.uniforms.time.value = safeTime;
      material.uniforms.vapourCycle.value = (safeTime * 0.23) % 1;
    },
  };
}
