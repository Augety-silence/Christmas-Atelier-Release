import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Triple = [number, number, number];

/** 单户侧坡老虎窗，侧墙埋入原屋面；四批均复用当前房屋的材质。 */
export function addNeighbourDormer(house: THREE.Group, unitBox: THREE.BufferGeometry,
  materials: { timber: THREE.Material; trim: THREE.Material; snow: THREE.Material; window: THREE.Material }) {
  const root = new THREE.Group(); root.name = 'neighbour-roof-dormer';
  root.userData.cameraObstacle = false;
  const woodParts: THREE.BufferGeometry[] = [], snowParts: THREE.BufferGeometry[] = [];
  const roofY = (x: number) => 4 - x * 1.4 / 2.38;
  const box = (size: Triple, position: Triple, turn = 0) =>
    new THREE.BoxGeometry(...size).rotateX(turn).translate(...position);
  const shape = (points: [number, number][], depth: number) => {
    const profile = new THREE.Shape(); profile.moveTo(...points[0]);
    for (const point of points.slice(1)) profile.lineTo(...point);
    profile.closePath();
    return new THREE.ExtrudeGeometry(profile, { depth, bevelEnabled: false, steps: 1 });
  };
  // 两侧墙脚按原斜屋面裁切，埋入12mm，不能用悬空矩形墙。
  for (const z of [-.48, .445]) woodParts.push(shape([
    [.46, roofY(.46) - .012], [1.65, roofY(1.65) - .012], [1.65, 3.92], [.46, 3.92],
  ], .035).translate(0, 0, z));
  woodParts.push(shape([[-.48, roofY(.46)-.012], [.48, roofY(.46)-.012], [.48,3.92], [0,4.18], [-.48,3.92]], .035)
    .rotateY(Math.PI/2).translate(.445,0,0));
  woodParts.push(shape([[-.48,3.92], [.48,3.92], [0,4.18]], .04).rotateY(Math.PI/2).translate(1.63,0,0));
  for(const side of [-1,1]) woodParts.push(box([.04,3.92-(roofY(1.65)-.012),.20],
    [1.65,(3.92+roofY(1.65)-.012)/2,side*.38]));
  woodParts.push(box([.04,3.30-(roofY(1.65)-.012),.56], [1.65,(3.30+roofY(1.65)-.012)/2,0]));
  woodParts.push(box([.04,.10,.56], [1.65,3.87,0]));
  const angle = Math.atan(.5), span = Math.hypot(.58,.29);
  for(const side of [-1,1]) {
    const turn=side*angle, centre: Triple=[1.08,4.170-.145,side*.29];
    woodParts.push(box([1.30,.035,span],centre,turn));
    // 雪板下表面严格接触木板上表面，按坡面法线定位。
    snowParts.push(box([1.32,.07,span+.018], [centre[0],centre[1]+Math.cos(turn)*.0525,centre[2]+Math.sin(turn)*.0525],turn));
  }
  // 坡面法向厚度会在屋脊留缝，用独立闭合脊盖连接两坡。
  woodParts.push(shape([[-.06,4.13],[.06,4.13],[0,4.203]],1.30).rotateY(Math.PI/2).translate(.43,0,0));
  snowParts.push(shape([[-.10,4.17],[.10,4.17],[0,4.30]],1.32).rotateY(Math.PI/2).translate(.42,0,0));
  const merge = (parts: THREE.BufferGeometry[], name: string) => {
    const pieces=parts.map((geometry,index)=>{
      const flat=geometry.index?geometry.toNonIndexed():geometry;
      if(flat!==geometry)geometry.dispose();
      flat.setAttribute('dormerPart',new THREE.Float32BufferAttribute(new Float32Array(flat.attributes.position.count).fill(index),1));
      return flat;
    });
    const geometry=mergeGeometries(pieces,false);pieces.forEach(g=>g.dispose());
    if(!geometry)throw Error('老虎窗实体无法合并');
    geometry.name=name;geometry.computeBoundingBox();geometry.computeBoundingSphere();return geometry;
  };
  const woodGeometry=merge(woodParts,'neighbour-dormer-closed-timber');
  const p=woodGeometry.attributes.position,n=woodGeometry.attributes.normal,uv=woodGeometry.attributes.uv;
  for(let i=0;i<p.count;i++)uv.setXY(i,(Math.abs(n.getX(i))>.5?-p.getZ(i):p.getX(i))/3.2,(p.getY(i)-.46)/3.68);
  const wood=new THREE.Mesh(woodGeometry,materials.timber);wood.name='neighbour-dormer-timber-shell';
  const snow=new THREE.Mesh(merge(snowParts,'neighbour-dormer-closed-snow'),materials.snow);snow.name='neighbour-dormer-snow-cap';
  const glass=new THREE.Mesh(unitBox,materials.window);glass.name='neighbour-dormer-window';glass.scale.set(.024,.52,.56);glass.position.set(1.677,3.56,0);
  const frame=new THREE.InstancedMesh(unitBox,materials.trim,7);frame.name='neighbour-dormer-window-frame';
  const dummy=new THREE.Object3D();let index=0;
  const add=(size:Triple,position:Triple)=>{dummy.scale.set(...size);dummy.position.set(...position);dummy.updateMatrix();frame.setMatrixAt(index++,dummy.matrix)};
  for(const side of [-1,1])add([.07,.59,.038],[1.703,3.56,side*.299]);
  for(const y of [3.281,3.839])add([.07,.038,.636],[1.703,y,0]);
  add([.027,.52,.025],[1.6985,3.56,0]);add([.027,.025,.56],[1.6985,3.56,0]);
  add([.16,.035,.72],[1.69,3.2825,0]);
  frame.instanceMatrix.needsUpdate=true;frame.computeBoundingSphere();
  for(const mesh of [wood,snow,glass,frame]){mesh.receiveShadow=true;root.add(mesh)}
  Object.assign(root.userData,{extraTriangles:256,extraMeshes:4,extraGeometry:2,extraMaterials:0,extraTextures:0,extraLights:0});
  house.add(root);
  house.getObjectByName('neighbour-roof')!.userData.cameraBoundsObject=root.name;
  return root;
}
