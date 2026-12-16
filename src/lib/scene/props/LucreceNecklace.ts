import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { textileSurface } from '../materials';

/** 官方可见尺寸用米建模。扣具背面没有官方特写，按常见龙虾扣结构补全。 */
export const LUCRECE_SPEC = Object.freeze({
  pearlCount: 50, pearlDiameter: 0.006, necklaceLength: 0.44,
  pinLength: 0.0215, orbWidth: 0.018, orbHeight: 0.0175,
  brand: 'Vivienne Westwood', model: 'Lucrece Pearl Necklace',
  stones: 'cubic zirconia', pearlMaterial: 'glass-based pearl',
  source: 'https://www.viviennewestwood.com/women/jewellery/necklaces/lucrece-pearl-necklace-platinum-light-creamrose-pearl-white-cz/63010072-02P147-IM-PLATINUM-LIGHT-CREAMROSE-Pearl-WHITE-CZ.html',
});

type V = [number, number, number];
const silver = new THREE.MeshStandardMaterial({
  name: 'lucrece-silver-plated-brass', color: '#dee1df', metalness: 0.94, roughness: 0.22,
});
const pearls = new THREE.MeshPhysicalMaterial({
  name: 'lucrece-warm-glass-pearl', color: '#f0e7d1', metalness: 0.08,
  roughness: 0.23, clearcoat: 0.85, clearcoatRoughness: 0.16,
  iridescence: 0.12, iridescenceIOR: 1.3, iridescenceThicknessRange: [90, 180],
});
const stones = new THREE.MeshPhysicalMaterial({
  name: 'lucrece-cubic-zirconia', color: '#e5eaf1', metalness: 0.85,
  roughness: 0.05, ior: 2.15, clearcoat: 0.8, clearcoatRoughness: 0.08,
  vertexColors: false, transparent: false, opacity: 1, transmission: 0,
  // 实际同角度近景选定的反射近似；metalness不是CZ真实物性，不使用透明折射通道。
});
const thread = new THREE.MeshStandardMaterial({ color: '#d8cdb2', roughness: 0.9 });
const profiles: [number, number, number][] = [
  [0.014, 0.045, 0.025], [0.026, 0.057, 0.03], [0.047, 0.07, 0.034],
  [0.075, 0.076, 0.039], [0.105, 0.075, 0.043], [0.13, 0.066, 0.043],
  [0.155, 0.049, 0.034], [0.177, 0.031, 0.026], [0.203, 0.028, 0.025],
  [0.218, 0.022, 0.021],
];
// 固定台座轮廓和50颗6毫米珍珠的末端高度，由原26轮路径长度二分求解生成。
// 保留原512段弧长采样；改轮廓、珠径或链路规格后需复算，不能沿用旧端点。
// 复算入口：node scripts/test-lucrece-precomputed-paths.cjs --recompute
export const LUCRECE_PEARL_PATHS = Object.freeze([
  Object.freeze({ side: -1, startY: 0.068, endY: 0.13355285823345187 }),
  Object.freeze({ side: 1, startY: 0.078, endY: 0.17272758424282075 }),
]);
const profile = new THREE.CatmullRomCurve3(profiles.map(([y, x, z]) => new THREE.Vector3(x, y, z)), false, 'catmullrom', 0.25);
function section(y: number) {
  // 单调高度用二分反查，保证珍珠中心始终离绒面恰好一个半径。
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (profile.getPoint(mid).y < y) lo = mid; else hi = mid;
  }
  return profile.getPoint((lo + hi) / 2);
}
function bustGeometry() {
  const position: number[] = [], uv: number[] = [], indices: number[] = [];
  const n = 40, rings = 32;
  let meridianLength = 0;
  let previousMeridian: THREE.Vector3 | undefined;
  for (let i = 0; i <= rings; i++) {
    const s = profile.getPoint(i / rings);
    const meridian = new THREE.Vector3(0, s.y, s.z);
    if (previousMeridian) meridianLength += meridian.distanceTo(previousMeridian);
    previousMeridian = meridian;
    for (let j = 0; j <= n; j++) {
      const a = j / n * Math.PI * 2;
      position.push(s.x * Math.sin(a), s.y, s.z * Math.cos(a));
      // 绒面沿实际前侧母线每8厘米铺一次，横向保留整数圈接缝。
      uv.push(j / n * 5, meridianLength / 0.08);
      if (i < rings && j < n) {
        const k = i * (n + 1) + j;
        indices.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1);
      }
    }
  }
  for (const [row, y, top] of [[0, profiles[0][0], false], [rings, profiles.at(-1)![0], true]] as const) {
    const pole = position.length / 3; position.push(0, y, 0); uv.push(0.5, 0.5);
    for (let j = 0; j < n; j++) {
      const k = row * (n + 1) + j;
      if (top) indices.push(pole, k, k + 1); else indices.push(pole, k + 1, k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(indices); g.computeVertexNormals();
  return g;
}
function tube(points: V[], radius: number, segments = 32, closed = false, radialSegments = 6) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), closed, 'centripetal'), segments, radius, radialSegments, closed);
}
function loop(center: V, rx: number, ry: number, radius: number, plane: 'xy' | 'xz' = 'xy', angle = 0) {
  const points: V[] = [];
  for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2, x = rx * Math.cos(a), y = ry * Math.sin(a);
    points.push(plane === 'xy' ? [x, y, 0] : [x, 0, y]);
  }
  const detail = rx > .006 ? 48 : rx > .002 ? 28 : 10;
  return tube(points, radius, detail, true, 4).rotateZ(angle).translate(...center);
}
function rod(a: V, b: V, radius: number, radialSegments=6) {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(radius, radius, from.distanceTo(to), radialSegments);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
  return g.translate(...from.add(to).multiplyScalar(0.5).toArray() as V);
}
function merged(parts: THREE.BufferGeometry[]) {
  const clean = parts.map(g => {
    const c = g.index ? g.toNonIndexed() : g.clone(); c.deleteAttribute('uv'); return c;
  });
  const result = mergeGeometries(clean, false)!;
  clean.forEach(g => g.dispose()); parts.forEach(g => g.dispose()); return result;
}
function gemGeometry() {
  // 十二边圆形冠部与尖底，46个三角形；不用八边白片冒充切面。
  const vertices: number[] = [], indices: number[] = [];
  const count=12;
  for (const [r, z] of [[0.48, 0.35], [1, 0]]) {
    for (let i = 0; i < count; i++) { const a = i / count * Math.PI * 2; vertices.push(r * Math.cos(a), r * Math.sin(a), z); }
  }
  for (let i = 1; i < count-1; i++) indices.push(0, i, i + 1);
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    indices.push(i,count+i,j,j,count+i,count+j);
  }
  vertices.push(0,0,-0.7);
  for (let i = 0; i < count; i++) indices.push(count+i,count*2,count+(i+1)%count);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3)); g.setIndex(indices);
  const flat = g.toNonIndexed(); flat.computeVertexNormals(); g.dispose();return flat;
}

class PearlPath extends THREE.Curve<THREE.Vector3> {
  constructor(private side: number, private startY: number, private endY: number) { super(); this.arcLengthDivisions = 512; }
  getPoint(t: number, result = new THREE.Vector3()) {
    const y = this.startY + (this.endY - this.startY) * Math.sin(t * Math.PI / 2);
    const s = section(y), theta = this.side * (0.205 + 2.42 * t);
    const radius = LUCRECE_SPEC.pearlDiameter / 2;
    const below = section(y - 0.00005), above = section(y + 0.00005);
    const dx = (above.x - below.x) / 0.0001, dz = (above.z - below.z) / 0.0001;
    const circumferential = new THREE.Vector3(s.x * Math.cos(theta), 0, -s.z * Math.sin(theta));
    const vertical = new THREE.Vector3(dx * Math.sin(theta), 1, dz * Math.cos(theta));
    const normal = circumferential.cross(vertical).normalize();
    return result.set(s.x * Math.sin(theta), y, s.z * Math.cos(theta)).addScaledVector(normal, radius + 0.00015);
  }
}

/** 台座留在柜内；只克隆 necklace child 做360°详情，避免台座挡住后扣。 */
export function createLucreceNecklaceDisplay(): THREE.Group {
  const display = new THREE.Group(); display.name = 'lucrece-necklace-display';
  const stand = new THREE.Group(); stand.name = 'lucrece-velvet-bust'; stand.userData.inspectHidden = true;
  display.add(stand);
  const velvet = textileSurface('#493038', 'velvet'); velvet.name = 'lucrece-wine-velvet';
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.016, 0.076, 3, 0.006), velvet);
  base.position.y = 0.008; base.name = 'lucrece-rounded-velvet-base'; stand.add(base);
  const bust = new THREE.Mesh(bustGeometry(), velvet); bust.name = 'lucrece-soft-neck-bust'; stand.add(bust);
  const necklace = new THREE.Group(); necklace.name = 'lucrece-necklace'; display.add(necklace);
  Object.assign(necklace.userData, { inspectable: true, inspectFullRotation: true, frontAxis: '+Z', inspectPitch: 0,
    inspectName: '500天 · 珍珠土星项链', lucreceNecklace: true, officialSpec: { ...LUCRECE_SPEC },
    reconstruction: '官方正面与佩戴图；背面扣具按同类结构补全' });
  display.userData.inspectName = necklace.userData.inspectName;
  const metalParts: THREE.BufferGeometry[] = [], knotParts: THREE.BufferGeometry[] = [];
  const gems: { point: THREE.Vector3; radius: number; normal: THREE.Vector3; bed:THREE.Vector3; category:string; bezel:boolean;
    clawRecords:{root:THREE.Vector3;top:THREE.Vector3;rootVertices:THREE.Vector3[]}[] }[] = [];
  const addGem = (point: THREE.Vector3, radius: number, normal = new THREE.Vector3(0, 0, 1),
    category='pin', bed=point.clone().addScaledVector(normal,-radius*.16), bezel=false) => {
    const clawRecords:{root:THREE.Vector3;top:THREE.Vector3;rootVertices:THREE.Vector3[]}[]=[];
    gems.push({ point, radius, normal, bed, category, bezel, clawRecords });
    const orientation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),normal);
    if(bezel){
      const cup = new THREE.TorusGeometry(radius * .99, radius * .035, 4, 16);
      cup.applyQuaternion(orientation);
      cup.translate(...point.clone().addScaledVector(normal, -radius * 0.06).toArray() as V); metalParts.push(cup);
    }
    // 三颗实体微爪自石床伸到冠缘，亭部嵌入金属；不是白色贴片。
    for(let claw=0;claw<3;claw++){
      const angle=claw/3*Math.PI*2;
      const offset=new THREE.Vector3(Math.cos(angle)*radius*.98,Math.sin(angle)*radius*.98,0).applyQuaternion(orientation);
      const root=bed.clone().add(offset);
      if(category.startsWith('globe'))root.addScaledVector(normal,Math.sqrt(.00422**2-offset.lengthSq())-.00422);
      if(category==='neck'){
        const tangentLength=Math.sqrt(offset.x*offset.x+offset.z*offset.z);
        root.addScaledVector(normal,Math.sqrt(.00067**2-tangentLength*tangentLength)-.00067);
      }
      // 实体略伸入石床，覆盖球面离散三角形与Float32带来的边界误差。
      root.addScaledVector(normal,-.00004);
      const top=point.clone().add(offset).addScaledVector(normal,radius*.08),v:number[]=[];
      const rootVertices:THREE.Vector3[]=[];
      for(let corner=0;corner<3;corner++){
        const a=corner/3*Math.PI*2;
        const vertex=root.clone().add(new THREE.Vector3(Math.cos(a)*radius*.1,Math.sin(a)*radius*.1,0).applyQuaternion(orientation));
        rootVertices.push(vertex);v.push(...vertex.toArray());
      }
      clawRecords.push({root:root.clone(),top:top.clone(),rootVertices});
      v.push(...top.toArray());
      const prong=new THREE.BufferGeometry();prong.setAttribute('position',new THREE.Float32BufferAttribute(v,3));
      prong.setIndex([0,2,1,0,1,3,1,2,3,2,0,3]);prong.computeVertexNormals();metalParts.push(prong);
    }
  };
  const pearlMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.003, 16, 12), pearls, 50);
  pearlMesh.name = 'lucrece-50-glass-pearls';
  const pearlCenters: V[] = [], paths: PearlPath[] = [];
  const matrix = new THREE.Matrix4();
  for (const { side, startY, endY } of LUCRECE_PEARL_PATHS) {
    const path = new PearlPath(side, startY, endY); paths.push(path);
    for (let i = 0; i < 25; i++) {
      const p = path.getPointAt(i / 24); pearlCenters.push(p.toArray() as V);
      pearlMesh.setMatrixAt(pearlCenters.length - 1, matrix.makeTranslation(...p.toArray() as V));
      if (i < 24) {
        const q = path.getPointAt((i + 1) / 24);
        knotParts.push(rod(p.toArray() as V, q.toArray() as V, 0.00028,3));
      }
    }
  }
  pearlMesh.userData.centers = pearlCenters; pearlMesh.userData.diameter = 0.006;
  pearlMesh.instanceMatrix.needsUpdate = true; necklace.add(pearlMesh);
  const knots = new THREE.Mesh(merged(knotParts), thread); knots.name = 'lucrece-short-pearl-knots'; necklace.add(knots);

  const pinAngle = 25 * Math.PI / 180, pinOrigin = new THREE.Vector3(0, 0.074, 0.045);
  const pinMatrix = new THREE.Matrix4().makeRotationZ(pinAngle).setPosition(pinOrigin);
  const pinPoint = (p: V) => new THREE.Vector3(...p).applyMatrix4(pinMatrix);
  const leftSpring = pinPoint([-0.0085, 0, 0]), rightTip = pinPoint([0.0085, 0.0014, 0]);
  metalParts.push(loop([-0.0085, 0, 0], 0.0027, 0.0027, 0.0003).applyMatrix4(pinMatrix));
  metalParts.push(rod([-0.0083, 0.0027, 0], [0.0065, 0.0027, 0], 0.0003).applyMatrix4(pinMatrix));
  metalParts.push(rod([-0.0083, -0.0027, 0], [0.006, -0.0027, 0], 0.0003).applyMatrix4(pinMatrix));
  // 参考官方特写：宽扁C形镶石金属片，嘴部真开口，上下片包住两根针杆。
  const guardShape = new THREE.Shape();
  guardShape.moveTo(.0035,.0033);guardShape.lineTo(.0072,.0033);
  guardShape.bezierCurveTo(.0092,.0033,.00988,.0015,.00988,0);
  guardShape.bezierCurveTo(.00988,-.0022,.0085,-.0033,.0067,-.0033);
  guardShape.lineTo(.0035,-.0033);guardShape.lineTo(.0035,-.0007);
  guardShape.bezierCurveTo(.0043,-.0005,.0049,-.0017,.0063,-.0017);
  guardShape.bezierCurveTo(.0078,-.0017,.008,-.0007,.008,.0004);
  guardShape.bezierCurveTo(.008,.0017,.0072,.0018,.0066,.0018);
  guardShape.lineTo(.0035,.0018);guardShape.closePath();
  const guardGeometry = new THREE.ExtrudeGeometry(guardShape, {
    depth:.0006,bevelEnabled:true,bevelSize:.00012,bevelThickness:.00012,bevelSegments:2,curveSegments:10,steps:1,
  }).translate(0,0,-.0003);
  const guardMesh = new THREE.Mesh(guardGeometry,silver);
  guardMesh.name='lucrece-flat-pave-c-safety-guard';guardMesh.applyMatrix4(pinMatrix);
  guardMesh.userData.localThickness=.00084;necklace.add(guardMesh);
  const guardPoints=guardShape.getPoints(64);
  const inGuard=(x:number,y:number)=>{
    let inside=false;
    for(let i=0,j=guardPoints.length-1;i<guardPoints.length;j=i++){
      const a=guardPoints[i],b=guardPoints[j];
      if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    }
    return inside;
  };
  let guardStoneCount=0;
  for(let y=-.00285;y<=.0029;y+=.00072)for(let x=.00395;x<=.00955;x+=.00072){
    // 微石连同石座留在片面内；上、下金属臂都有至少两排镶石。
    const r=.00025;
    if(!inGuard(x-r,y)||!inGuard(x+r,y)||!inGuard(x,y-r)||!inGuard(x,y+r))continue;
    addGem(pinPoint([x,y,.00047]),r);guardStoneCount++;
  }
  guardMesh.userData.stoneCount=guardStoneCount;guardMesh.userData.paveRows='double';
  for (const [index, anchor] of [[0, leftSpring], [25, rightTip]] as const) {
    const p = new THREE.Vector3(...pearlCenters[index]);
    const direction = anchor.clone().sub(p).normalize();
    const capPoint = p.clone().addScaledVector(direction, 0.0028);
    const cap = new THREE.SphereGeometry(0.00175, 12, 10).scale(1, 0.7, 0.8).translate(...capPoint.toArray() as V);
    metalParts.push(cap);
    const c = capPoint.clone().lerp(anchor, 0.5), delta = anchor.clone().sub(capPoint);
    const xAxis = delta.clone().normalize();
    const yAxis = new THREE.Vector3(0,1,0).addScaledVector(xAxis,-xAxis.y).normalize();
    const zAxis = xAxis.clone().cross(yAxis).normalize();
    const linkMatrix = new THREE.Matrix4().makeBasis(xAxis,yAxis,zAxis).setPosition(c);
    metalParts.push(loop([0,0,0], Math.max(0.0018, delta.length() / 2), 0.0011, 0.00027).applyMatrix4(linkMatrix));
  }
  const bailTop = leftSpring.clone().add(new THREE.Vector3(0, -0.0025, 0.0002));
  metalParts.push(loop(bailTop.clone().add(new THREE.Vector3(0, -0.001, 0)).toArray() as V, 0.0007, 0.0016, 0.0003));
  const orbOrigin = bailTop.clone().add(new THREE.Vector3(0, -0.0099, 0));
  const orb = new THREE.Group(); orb.name = 'lucrece-orb-18x17.5mm'; orb.position.copy(orbOrigin);
  orb.userData.width = 0.018; orb.userData.height = 0.0175; necklace.add(orb);
  const orbMetal: THREE.BufferGeometry[] = [];
  const globeCenter = new THREE.Vector3(0, -0.00415, 0);
  const globeRadius=.00422;
  orbMetal.push(new THREE.SphereGeometry(globeRadius,32,24).translate(...globeCenter.toArray() as V));
  const ringMatrix = new THREE.Matrix4().makeRotationZ(0.22).multiply(new THREE.Matrix4().makeRotationX(0.46)).setPosition(0, -0.0036, 0);
  for (const radius of [0.00725,0.00885]) orbMetal.push(loop([0,.00065,0],radius,radius*.7,.0001,'xz').applyMatrix4(ringMatrix));
  // 外环与内环间的封闭金属带提供真实厚度，石座连续镶在带上。
  const ringShape = new THREE.Shape(); ringShape.absellipse(0,0,.00885,.006195,0,Math.PI*2,false,0);
  const hole = new THREE.Path(); hole.absellipse(0,0,.00725,.005075,0,Math.PI*2,true,0); ringShape.holes.push(hole);
  orbMetal.push(new THREE.ExtrudeGeometry(ringShape,{depth:.00065,bevelEnabled:false,curveSegments:48}).rotateX(-Math.PI/2).applyMatrix4(ringMatrix));
  const topEllipse=new THREE.EllipseCurve(0,0,.00805,.005635,0,Math.PI*2,false,0);
  topEllipse.arcLengthDivisions=1024;
  for(let i=0;i<48;i++){
    const q=topEllipse.getPointAt(i/48),normal=new THREE.Vector3(0,1,0).transformDirection(ringMatrix);
    const p=new THREE.Vector3(q.x,.00074,q.y).applyMatrix4(ringMatrix).add(orbOrigin);
    const bed=new THREE.Vector3(q.x,.00065,q.y).applyMatrix4(ringMatrix).add(orbOrigin);
    addGem(p,.00038,normal,'ring-top',bed);
  }
  // 上表面外另设绕全周的侧缘镶石，正面与背面都能看到，而非被边条遮住。
  const edgeEllipse=new THREE.EllipseCurve(0,0,.00885,.006195,0,Math.PI*2,false,0);edgeEllipse.arcLengthDivisions=1024;
  for(let i=0;i<56;i++){
    const q=edgeEllipse.getPointAt((i+.5)/56);
    const n=new THREE.Vector3(q.x/(.00885**2),0,q.y/(.006195**2)).normalize();
    const bed=new THREE.Vector3(q.x,.000325,q.y),p=bed.clone().addScaledVector(n,.000025);
    addGem(p.applyMatrix4(ringMatrix).add(orbOrigin),.00027,n.transformDirection(ringMatrix),'ring-edge',bed.applyMatrix4(ringMatrix).add(orbOrigin));
  }
  const globeStones:{normal:THREE.Vector3;radius:number;point:THREE.Vector3}[]=[];
  const globeRows=[[-1.24,6,.0006],[-.83,11,.00082],[-.42,14,.00088],[0,15,.00089],[.42,14,.00088],[.83,11,.00082],[1.24,6,.0006]];
  // 77颗主石形成骨架，以较小石填缝，保留官方可见的大小差异。
  for (let row = 0; row < globeRows.length; row++) {
    const [latitude,n,radius]=globeRows[row];
    for (let i = 0; i < n; i++) {
      const a = (i + (row % 2) * 0.5) / n * Math.PI * 2;
      const normal = new THREE.Vector3(Math.cos(latitude) * Math.sin(a), Math.sin(latitude), Math.cos(latitude) * Math.cos(a));
      const p=globeCenter.clone().addScaledVector(normal,.0044).add(orbOrigin);
      const bed=globeCenter.clone().addScaledVector(normal,globeRadius).add(orbOrigin);
      addGem(p,radius,normal,'globe-main',bed,true);globeStones.push({normal,radius,point:p});
    }
  }
  let fillers=0;
  const freeRadius=(normal:THREE.Vector3)=>Math.min(...globeStones.map(s=>(Math.acos(THREE.MathUtils.clamp(normal.dot(s.normal),-1,1))*.0044-s.radius*1.03-.000012)/1.08));
  const pockets:{normal:THREE.Vector3;free:number}[]=[];
  for(let i=0;i<3600;i++){
    const y=1-2*(i+.5)/3600,a=i*Math.PI*(3-Math.sqrt(5)),r=Math.sqrt(1-y*y);
    const normal=new THREE.Vector3(r*Math.sin(a),y,r*Math.cos(a));
    pockets.push({normal,free:freeRadius(normal)});
  }
  // 按图5/6可见空隙的局部容量先补较大孔，再补细孔，避免等径小石再次无处可放。
  pockets.sort((a,b)=>b.free-a.free);
  for(const {normal} of pockets){
    if(fillers>=64)break;
    const radius=Math.min(.00036,freeRadius(normal));if(radius<.00012)continue;
    const p=globeCenter.clone().addScaledVector(normal,globeRadius+radius*.19).add(orbOrigin);
    const bed=globeCenter.clone().addScaledVector(normal,globeRadius).add(orbOrigin);
    addGem(p,radius,normal,'globe-fill',bed);globeStones.push({normal,radius,point:p});fillers++;
  }
  orb.userData.globeRadius=globeRadius;orb.userData.globeMainCount=77;orb.userData.globeFillCount=fillers;
  orb.userData.globeCrownFootprint=globeStones.reduce((area,s)=>area+Math.PI*s.radius*s.radius,0);
  orb.userData.ringTopCount=48;orb.userData.ringEdgeCount=56;
  orbMetal.push(rod([0,-.00005,0],[0,.0015,0],.00045));
  orbMetal.push(new THREE.CylinderGeometry(.00067,.00067,.001,12).translate(0,.00067,0));
  for(const a of [-.9,0,.9]){
    const normal=new THREE.Vector3(Math.sin(a),0,Math.cos(a)),p=new THREE.Vector3(0,.0007,0).addScaledVector(normal,.00076);
    const bed=new THREE.Vector3(0,.0007,0).addScaledVector(normal,.00067);
    addGem(p.add(orbOrigin),.00025,normal,'neck',bed.add(orbOrigin));
  }
  // 马耳他十字：四端外扩，中央束腰，四臂等长。
  const crossShape = new THREE.Shape();
  const outline: [number, number][] = [
    [-0.0018,0.003],[0.0018,0.003],[0.0009,0.0009],
    [0.003,0.0018],[0.003,-0.0018],[0.0009,-0.0009],
    [0.0018,-0.003],[-0.0018,-0.003],[-0.0009,-0.0009],
    [-0.003,-0.0018],[-0.003,0.0018],[-0.0009,0.0009],
  ];
  outline.forEach(([x,y], i) => i ? crossShape.lineTo(x,y) : crossShape.moveTo(x,y)); crossShape.closePath();
  const cross = new THREE.Mesh(new THREE.ExtrudeGeometry(crossShape, {
    depth: 0.00065, bevelEnabled: true, bevelSegments: 2, steps: 1,
    bevelSize: 0.00012, bevelThickness: 0.00012,
  }), silver);
  const crossY=.00423;
  cross.name = 'lucrece-four-arm-maltese-cross'; cross.position.y = crossY;
  cross.userData.outline = outline; cross.userData.notchDepth = 0.0011;
  orb.add(cross);
  addGem(new THREE.Vector3(0,crossY,.00087).add(orbOrigin),.00125,new THREE.Vector3(0,0,1),'cross',new THREE.Vector3(0,crossY,.00077).add(orbOrigin),true);
  for(let arm=0;arm<4;arm++){
    const a=arm*Math.PI/2;
    for(const [u,v,radius,bezel] of [[.0018,0,.00048,true],[.0025,-.0011,.00028,false],[.0025,.0011,.00028,false],[.00255,0,.0002,false]] as const){
      const x=u*Math.cos(a)-v*Math.sin(a),y=u*Math.sin(a)+v*Math.cos(a);
      addGem(new THREE.Vector3(x,y+crossY,.00084).add(orbOrigin),radius,new THREE.Vector3(0,0,1),'cross',new THREE.Vector3(x,y+crossY,.00077).add(orbOrigin),bezel);
    }
  }
  orb.userData.crossCenterY=crossY;orb.userData.visibleNeckGap=.00075;orb.userData.officialPendantHeight=.0175;
  const orbBody = new THREE.Mesh(merged(orbMetal), silver); orbBody.name = 'lucrece-solid-orb-maltese-cross-ring'; orb.add(orbBody);

  const backLeft = paths[0].getPointAt(1), backRight = paths[1].getPointAt(1);
  const onBack = (p: THREE.Vector3, clearance = 0.0012) => {
    const s = section(p.y);
    p.z = -s.z * Math.sqrt(Math.max(0, 1 - (p.x / s.x) ** 2)) - clearance;
    return p;
  };
  const backCenter = onBack(backLeft.clone().lerp(backRight, 0.5).add(new THREE.Vector3(0,-0.011,0)));
  // 两端包帽、连接环、龙虾扣和垂下的延长链，背面可近看。
  for (const end of [backLeft,backRight]) {
    metalParts.push(new THREE.SphereGeometry(0.00165,12,8).translate(...end.clone().add(new THREE.Vector3(0,0,-0.0023)).toArray() as V));
  }
  const backChainPoints = [backLeft, onBack(backLeft.clone().lerp(backCenter,0.55)),backCenter,onBack(backRight.clone().lerp(backCenter,0.55)),backRight];
  const backChain = new THREE.CatmullRomCurve3(backChainPoints);
  const chainLength = backChain.getLength(), linkCount = Math.max(8, Math.ceil(chainLength/0.0023));
  for(let i=0;i<linkCount;i++) {
    const p=backChain.getPointAt(i/(linkCount-1)), tangent=backChain.getTangentAt(i/(linkCount-1));
    const g=loop([0,0,0],0.00165,0.0008,0.00022);
    if(i%2)g.rotateY(Math.PI/2);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1,0,0),tangent)).translate(...p.toArray() as V); metalParts.push(g);
  }
  const clasp = onBack(backCenter.clone().add(new THREE.Vector3(-0.004,0,0)),0.003);
  const claspBodyPoints:V[]=[[.0017,.0017,0],[.0012,.0036,0],[-.001,.0039,0],[-.0024,.0011,0],[-.0022,-.0023,0],[0,-.0041,0],[.0017,-.0017,0]];
  metalParts.push(tube(claspBodyPoints,.00055,28).translate(...clasp.toArray() as V));
  // 开合闩门和外侧触发杆独立可辨；背扣轮廓仍为同类结构推定。
  const gateA=clasp.clone().add(new THREE.Vector3(.0017,-.0017,0));
  const gateB=clasp.clone().add(new THREE.Vector3(.0017,.0017,0));
  const gate=new THREE.Mesh(rod(gateA.toArray() as V,gateB.toArray() as V,.0003),silver);
  gate.name='lucrece-lobster-clasp-gate';necklace.add(gate);
  const triggerPoints:V[]=[[.0015,-.0015,-.00045],[.003,-.0021,-.0006],[.0034,-.0004,-.0006],[.0022,.0002,-.00045]];
  const trigger=new THREE.Mesh(tube(triggerPoints,.00034,14).translate(...clasp.toArray() as V),silver);
  trigger.name='lucrece-lobster-clasp-trigger';necklace.add(trigger);
  metalParts.push(new THREE.SphereGeometry(.0006,12,8).translate(...gateA.clone().add(new THREE.Vector3(0,0,-.00015)).toArray() as V));
  const extensionPoints: V[]=[];
  for(let i=0;i<12;i++) {
    const p=onBack(backCenter.clone().add(new THREE.Vector3(0.002+0.001*Math.sin(i*.6),-0.0025-i*.0024,0)),0.0014); extensionPoints.push(p.toArray() as V);
    const g=loop([0,0,0],0.0009,0.0016,0.00022); if(i%2)g.rotateY(Math.PI/2);g.translate(...p.toArray() as V);metalParts.push(g);
  }
  const terminal=extensionPoints.at(-1)!;
  metalParts.push(new THREE.SphereGeometry(0.0015,12,8).scale(1,.7,.4).translate(...terminal));
  const hardware=new THREE.Mesh(merged(metalParts),silver);hardware.name='lucrece-pin-bails-bezels-clasp-extension';necklace.add(hardware);
  hardware.userData.pinSpring=leftSpring.toArray();hardware.userData.bailTop=bailTop.toArray();hardware.userData.pinAngleDegrees=25;
  hardware.userData.pinLocalBounds=[-0.0115,0.01]; hardware.userData.pinMatrix=pinMatrix.toArray();
  hardware.userData.backClasp=clasp.toArray(); hardware.userData.extensionLinks=12; hardware.userData.extensionPoints=extensionPoints;
  const gemShape=gemGeometry();
  const makeStones=(parts:typeof gems,parent:THREE.Group,origin:THREE.Vector3,name:string)=>{
    const gemMesh=new THREE.InstancedMesh(gemShape,stones,parts.length);gemMesh.name=name;
    const rotation=new THREE.Quaternion(), scale=new THREE.Vector3();
    parts.forEach(({point,radius,normal},i)=>{
      rotation.setFromUnitVectors(new THREE.Vector3(0,0,1),normal); scale.setScalar(radius);
      gemMesh.setMatrixAt(i,matrix.compose(point.clone().sub(origin),rotation,scale));
    });gemMesh.instanceMatrix.needsUpdate=true;parent.add(gemMesh);
    gemMesh.userData.stones=parts.map(s=>({point:s.point.clone().sub(origin).toArray(),normal:s.normal.toArray(),radius:s.radius,
      stoneBed:s.bed.clone().sub(origin).toArray(),category:s.category,bezel:s.bezel,prongs:3,crownHeight:s.radius*.35,pavilionDepth:s.radius*.7,
      claws:s.clawRecords.map(c=>({root:c.root.clone().sub(origin).toArray(),top:c.top.clone().sub(origin).toArray(),
        rootVertices:c.rootVertices.map(v=>v.clone().sub(origin).toArray())}))}));
  };
  makeStones(gems.filter(s=>s.category!=='pin'),orb,orbOrigin,'lucrece-faceted-cz-stones');
  makeStones(gems.filter(s=>s.category==='pin'),necklace,new THREE.Vector3(),'lucrece-pin-faceted-cz-stones');
  necklace.userData.stoneCount=gems.length;
  necklace.userData.chainAudit={pearlCenterPathLengths:paths.map(p=>p.getLength()),pearlStrands:paths.reduce((n,p)=>n+p.getLength()+0.006,0),backChain:chainLength,
    extensionLength:0.0288,pinLength:0.0215};
  necklace.userData.orbAnchor=bailTop.toArray();necklace.userData.orbOrigin=orbOrigin.toArray();
  display.updateMatrixWorld(true);
  const bodySize=new THREE.Box3().setFromObject(orb).getSize(new THREE.Vector3());
  orb.userData.bodyDimensions={width:bodySize.x,height:bodySize.y,depth:bodySize.z};
  orb.userData.height=bodySize.y;orb.userData.officialPendantWidth=LUCRECE_SPEC.orbWidth;
  display.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;}});
  return display;
}
