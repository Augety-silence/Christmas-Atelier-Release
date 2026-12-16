import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 挂架前的短吊灯接到原顶梁；单盏无阴影暖光只照玄关。 */
export function createEntrySconce(brass: THREE.Material, cream: THREE.Material) {
  const root = new THREE.Group();
  root.name = 'entry-warm-reading-lamp';
  root.position.set(2.6, 2.795, 4.66);
  const fittings = [
    new THREE.CylinderGeometry(.065,.065,.025,24).translate(0,.6725,0),
    new THREE.CylinderGeometry(.008,.008,.622,12).translate(0,.349,0),
    new THREE.CylinderGeometry(.019,.019,.049,16).translate(0,.048,0),
  ];
  const joined = mergeGeometries(fittings, false)!;
  for (const geometry of fittings) geometry.dispose();
  const mount = new THREE.Mesh(joined,brass);mount.name='entry-lamp-ceiling-support';root.add(mount);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(.075,.19,.15,40,1,true),cream);
  shade.name='entry-small-cream-shade';shade.material=cream.clone();shade.material.side=THREE.DoubleSide;
  root.add(shade);
  const diffuserMaterial = new THREE.MeshStandardMaterial({color:'#fff2d8',emissive:'#ffdb9d',emissiveIntensity:.65,roughness:.88});
  const diffuser = new THREE.Mesh(new THREE.CircleGeometry(.183,40),diffuserMaterial);
  diffuser.name='entry-visible-warm-diffuser';diffuser.rotation.x=Math.PI/2;diffuser.position.y=-.074;root.add(diffuser);
  const light = new THREE.SpotLight('#ffe3b9',8,3,1.35,.6,2);
  light.name='entry-accessories-local-warm-light';light.position.y=-.075;light.castShadow=false;
  light.target.position.set(0,-.995,.42);root.add(light,light.target);
  root.userData.newLights=1;root.userData.ceilingSupportY=3.48;
  return root;
}
