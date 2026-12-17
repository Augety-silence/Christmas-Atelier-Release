import * as THREE from 'three';
import { atmosphereAt } from '../cpuAtmosphere';
import { createSmokeWispTexture } from './SmokeWispsCandidate';

/** 三户共用24个静态四边形；CPU只更新有界相位与风向，不上传粒子位置。 */
export function addNeighbourSmoke(neighbourhood: THREE.Group) {
  const homes = neighbourhood.children.filter(o => o.name.startsWith('neighbour-house-'));
  neighbourhood.updateWorldMatrix(true, true);
  const origins: number[] = [], phases: number[] = [];
  const envelope = new THREE.Box3();
  for (const [i, home] of homes.entries()) {
    const mouth = neighbourhood.worldToLocal(home.localToWorld(new THREE.Vector3(-1.2, 4.3, -.5)));
    envelope.expandByPoint(mouth);
    for (let n = 0; n < 8; n++) { origins.push(...mouth.toArray()); phases.push(n / 8 + i * .07); }
  }
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.attributes.position);
  geometry.setAttribute('uv', quad.attributes.uv);
  geometry.setAttribute('smokeOrigin', new THREE.InstancedBufferAttribute(new Float32Array(origins), 3));
  geometry.setAttribute('smokeOffset', new THREE.InstancedBufferAttribute(new Float32Array(phases), 1));
  geometry.instanceCount = phases.length;
  // GPU位移不能由单位四边形自动推断；覆盖最高烟团和最强风下的完整包络。
  geometry.boundingBox = envelope.expandByScalar(4);
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  const material = new THREE.ShaderMaterial({
    name: 'neighbour-soft-chimney-smoke', transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      smokeCycle: { value: 0 }, smokeWind: { value: new THREE.Vector2(.18, 0) },
      smokeMap: { value: createSmokeWispTexture() }, smokeColor: { value: new THREE.Color('#aab9bc') },
    }]),
    vertexShader: `
      uniform float smokeCycle;
      uniform vec2 smokeWind;
      attribute vec3 smokeOrigin;
      attribute float smokeOffset;
      varying vec2 vUv;
      varying float vSmokeOpacity;
      #include <fog_pars_vertex>
      void main() {
        float phase = fract(smokeCycle + smokeOffset);
        float age = phase / 0.15;
        vec3 center = smokeOrigin;
        center.xz += smokeWind * age + vec2(sin(phase * 5.0 + smokeOffset * 11.0),
          cos(phase * 4.0 + smokeOffset * 7.0)) * phase * 0.10;
        center.y += phase * 2.55;
        vec4 mvPosition = modelViewMatrix * vec4(center, 1.0);
        float size = 0.30 + phase * 0.75;
        mvPosition.xy += position.xy * vec2(size * 0.78, size * 1.12);
        vUv = uv;
        vSmokeOpacity = smoothstep(0.0, 0.10, phase) * (1.0 - smoothstep(0.60, 1.0, phase)) * 0.115;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D smokeMap;
      uniform vec3 smokeColor;
      varying vec2 vUv;
      varying float vSmokeOpacity;
      #include <fog_pars_fragment>
      void main() {
        float alpha = texture2D(smokeMap, vUv).a * vSmokeOpacity;
        gl_FragColor = vec4(smokeColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const smoke = new THREE.Mesh(geometry, material);
  smoke.name = 'neighbour-chimney-wisps'; smoke.userData.cameraObstacle = false;
  neighbourhood.add(smoke);
  const update = (time: number) => {
    if (!Number.isFinite(time) || time < 0) throw new Error('邻居烟团需要有限非负时间');
    material.uniforms.smokeCycle.value = (time * .15) % 1;
    const wind = atmosphereAt(time);
    material.uniforms.smokeWind.value.set(wind.windX, wind.windZ);
  };
  update(0);
  return { mesh: smoke, update };
}
