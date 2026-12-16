import * as THREE from 'three';
import { createModernFloorLamp } from './ImportedFurniture';

/** 现成布罩落地灯取代台灯与单柱边桌，同一盏局部暖光服务沙发。 */
export function addSofaReadingLight(root: THREE.Group, loadAssets = true) {
  const lamp = createModernFloorLamp(loadAssets);
  lamp.position.set(-4.85, .036, .3);
  lamp.userData.supportSurface = { y: .036, name: 'upper-floor-boards' };
  const height = lamp.userData.furnitureDimensions[1] as number;
  const band = [height * .77, height * .98];
  // 原模型是一件完整网格。只让灯罩高度范围透出暖光，灯杆和底座保持原材质。
  lamp.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material as THREE.MeshPhysicalMaterial;
    material.onBeforeCompile = shader => {
      shader.uniforms.fixtureFloor = { value: lamp.position.y };
      shader.uniforms.fixtureBand = { value: new THREE.Vector2(band[0], band[1]) };
      shader.vertexShader = 'varying float fixtureHeight;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nfixtureHeight = (modelMatrix * vec4(transformed, 1.0)).y;');
      shader.fragmentShader = 'varying float fixtureHeight;\nuniform float fixtureFloor;\nuniform vec2 fixtureBand;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float shadeY = fixtureHeight - fixtureFloor;
        float shadeGlow = smoothstep(fixtureBand.x, fixtureBand.x + .02, shadeY)
          * (1.0 - smoothstep(fixtureBand.y, fixtureBand.y + .02, shadeY));
        totalEmissiveRadiance += vec3(.20, .14, .07) * shadeGlow;`);
    };
    material.customProgramCacheKey = () => 'modern-floor-lamp-shade-v1';
    material.userData.fixtureBand = band;
    material.needsUpdate = true;
  });
  root.add(lamp);
  const light = new THREE.SpotLight('#ffdaad', 6.0, 4.8, 1.05, .78, 2);
  light.name = 'sofa-pillow-warm-light';
  light.position.set(lamp.position.x, lamp.position.y + band[0], lamp.position.z);
  light.target.position.set(-2.6, .65, .45);
  light.castShadow = false;
  light.userData.fixtureName = lamp.name;
  root.add(light, light.target);
  return lamp;
}
