import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ParametricGeometry } from 'three/examples/jsm/geometries/ParametricGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fitSurfaceUV, randomSource, textileSurface } from '../materials';

/** 玄关五件冬衣：静态织物、封闭薄壳和合批针脚，不增加实时灯光。 */
type Surface = (u: number, v: number) => THREE.Vector3;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function surface(fn: Surface, nx = 48, ny = 24) {
  // 复用 Three.js MIT 参数曲面：有限差分法线避免分片帽冠出现暗棱。
  const g=new ParametricGeometry((u,v,target)=>target.copy(fn(u,v)),nx,ny);
  const uv=g.getAttribute('uv');for(let i=0;i<uv.count;i++)uv.setY(i,1-uv.getY(i));return g;
}
function scaleUV(geometry:THREE.BufferGeometry, width:number, height:number) {
  const uv=geometry.getAttribute('uv');
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*width/.08,uv.getY(i)*height/.08);
  return geometry;
}
function mesh(parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, name: string) {
  const m = new THREE.Mesh(geometry, material); m.name = name;
  m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}
function combine(gs: THREE.BufferGeometry[]) {
  const g = mergeGeometries(gs, false)!; for (const part of gs) part.dispose(); return g;
}
function reverseSurface(geometry: THREE.BufferGeometry) {
  const index = geometry.index!;
  for (let i = 0; i < index.count; i += 3) {
    const second = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2)); index.setX(i + 2, second);
  }
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  return geometry;
}
function tube(points: THREE.Vector3[], radius = .0008, segments = 36) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geometry = new THREE.TubeGeometry(curve, segments, radius, 5, false);
  return scaleUV(geometry, curve.getLength(), Math.PI * 2 * radius);
}
const materials = new Map<string, THREE.MeshPhysicalMaterial>();
let cottonRelief:THREE.Texture|undefined;
let fleeceAlbedo: THREE.DataTexture | undefined;
/** 8cm 布面上的随机短绒毛簇；只生成一次，不增加实体毛发网格。 */
function shortPileAlbedo() {
  if (fleeceAlbedo) return fleeceAlbedo;
  const size = 256, field = new Float32Array(size * size), random = randomSource(91739);
  for (let tuft = 0; tuft < 950; tuft++) {
    const x = random() * size, y = random() * size;
    const rx = 3.3 + random() * 1.1, ry = 2.7 + random() * 1.2;
    const angle = random() * Math.PI * 2, cosine = Math.cos(angle), sine = Math.sin(angle);
    const strength = .24 + random() * .46;
    for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) {
      const px = Math.floor(x) + dx, py = Math.floor(y) + dy;
      const u = (px - x) * cosine + (py - y) * sine;
      const v = -(px - x) * sine + (py - y) * cosine;
      field[((py + size) % size) * size + (px + size) % size] +=
        strength * Math.exp(-2 * (u * u / (rx * rx) + v * v / (ry * ry)));
    }
  }
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < field.length; i++) {
    const value = Math.min(250, Math.max(200, Math.round(209 + Math.min(1.5, field[i]) * 23 + (random() - .5) * 12)));
    pixels[i * 4] = pixels[i * 4 + 1] = pixels[i * 4 + 2] = value;
    pixels[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.name = 'entry-fleece-short-pile-albedo';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.anisotropy = 4; texture.needsUpdate = true;
  fleeceAlbedo = texture;
  return texture;
}
function cloth(color: string, fleece = false, colors = false, cotton=false) {
  const key = `${color}:${fleece}:${colors}:${cotton}`;
  let m = materials.get(key);
  if (!m) {
    m = textileSurface(color, fleece ? 'velvet' : 'wool', colors).clone();
    m.name = fleece ? 'entry-soft-fleece' : 'entry-soft-wool'; m.side = THREE.DoubleSide;
    m.bumpScale = fleece ? .00065 : .0009; m.sheen = fleece ? .42 : .24;
    m.sheenColor.set('#918c86'); materials.set(key, m);
    if (fleece) {
      m.map = shortPileAlbedo();
      m.roughness = 1; m.specularIntensity = .15; m.envMapIntensity = .45;
      m.sheen = .20; m.sheenRoughness = 1; m.sheenColor.set('#605f5d');
      m.bumpScale = .0011;
    }
    if(cotton) {
      if(!cottonRelief) {
        cottonRelief=referenceTexture('twill');cottonRelief.colorSpace=THREE.NoColorSpace;
        cottonRelief.wrapS=cottonRelief.wrapT=THREE.RepeatWrapping;cottonRelief.repeat.set(2,2);
      }
      // R 保留真实棉纹起伏，G 单独保持高粗糙度，避免灰色高度把织物变为塑料。
      m.bumpMap=m.roughnessMap=cottonRelief;m.bumpScale=.00028;m.roughness=.96;m.sheen=.12;
      m.sheenRoughness=.95;m.specularIntensity=.35;m.envMapIntensity=.6;m.name='entry-reference-cotton-twill';
    }
  }
  return m;
}
const imageURLs = {
  bird: new URL('../../../assets/accessories/bird-reference-embroidery.png', import.meta.url).href,
  ny: new URL('../../../assets/accessories/ny-reference-embroidery.png', import.meta.url).href,
  yankees: new URL('../../../assets/accessories/yankees-reference-embroidery.png', import.meta.url).href,
  jacquard: new URL('../../../assets/accessories/black-white-reference-jacquard.jpg', import.meta.url).href,
  twill: new URL('../../../assets/accessories/wine-cotton-reference-relief.png', import.meta.url).href,
  mlb: new URL('../../../assets/accessories/mlb-reference-bill-label.jpg', import.meta.url).href,
};
function referenceTexture(kind: keyof typeof imageURLs) {
  const texture = typeof Image === 'undefined' ? new THREE.Texture() : new THREE.TextureLoader().load(imageURLs[kind]);
  texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
  texture.name=`entry-${kind}-user-reference`;texture.userData.source=imageURLs[kind];return texture;
}
const decals = new Map<string, THREE.MeshStandardMaterial>();
function embroidery(kind: 'bird' | 'ny' | 'yankees') {
  const cached = decals.get(kind); if (cached) return cached;
  // 透明底图直接提取用户实物刺绣，保留品牌图形，去除商品图背景及水印。
  const m = new THREE.MeshStandardMaterial({map:referenceTexture(kind), transparent:true, alphaTest:.10, depthWrite:false,
    roughness:.96, metalness:0, polygonOffset:true, polygonOffsetFactor:-1, side:THREE.DoubleSide});
  decals.set(kind,m); return m;
}

type HatKind = 'fleece' | 'baseball' | 'beret';
const hatDimensions = {
  fleece: {rx:.122,rz:.112,height:.219},
  baseball: {rx:.122,rz:.137,height:.143},
  beret: {rx:.127,rz:.143,height:.086},
};
function hatProfile(kind: HatKind, u: number, t: number, inset = 0) {
  const theta = u * Math.PI * 2, {rx,rz,height}=hatDimensions[kind];
  // 后开口用单调参数裁切帽冠；直接抬起最下几排会回折成黑色三角面。
  const backAngle=Math.abs(Math.atan2(Math.sin(theta-Math.PI),Math.cos(theta-Math.PI)));
  const backWindow=kind==='baseball'&&backAngle<.47 ? Math.pow(Math.cos(backAngle/.47*Math.PI/2),2) : 0;
  t-=.22*backWindow*Math.pow(t,4);
  const a=t*Math.PI/2;
  const radius=kind==='fleece' ? Math.sqrt(Math.max(0,1-Math.pow(1-t,3.8))) :
    kind==='beret' ? Math.sin(a)*(1+.11*Math.sin(t*Math.PI)) : Math.pow(Math.sin(a),.80);
  const y=kind==='fleece' ? height*(1-t) : height*Math.pow(Math.cos(a),kind==='beret'?1.36:1.08);
  const fold=kind==='beret' ? .0038*Math.cos(theta*8)*Math.sin(t*Math.PI)-.010*(.5+.5*Math.sin(theta+.6))*Math.pow(Math.sin(t*Math.PI),2) :
    kind==='fleece' ? .0017*Math.sin(theta*6)*Math.pow(t,2) : .0009*Math.cos(theta*6)*Math.sin(t*Math.PI);
  return V((rx-inset)*radius*Math.sin(theta)+(kind==='beret'?.009*Math.pow(1-t,2):0),y+fold,
    -(rz-inset)*radius*Math.cos(theta)-(kind==='beret'?.026*Math.pow(1-t,2):0));
}
function billPoint(kind:HatKind,u:number,v:number,lower=0) {
  const s=(u-.5)*2,theta=s*(kind==='beret'?.88:1.16);
  const rootPoint=hatProfile(kind,theta/(Math.PI*2),1);
  const round=Math.sqrt(Math.max(0,1-s*s)),length=kind==='beret'?.046:.090;
  // 扩宽与下弯随前伸一起在两侧归零，避免根部多出直角垂片。
  return V(rootPoint.x*(1+.16*v*round),rootPoint.y+round*(-.030*s*s*v-.009*v+.003*Math.sin(v*Math.PI))-lower,
    rootPoint.z-length*v*round);
}
/** 帽檐两端收敛为点；从邻近曲面的极限方向补零法线，保留原顶点位置。 */
function regularBillNormals(geometry: THREE.BufferGeometry, fn: Surface, nx: number, ny: number) {
  const normal = geometry.getAttribute('normal'), epsilon = 0.00001;
  const direction = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) {
    direction.fromBufferAttribute(normal, i);
    if (Number.isFinite(direction.lengthSq()) && direction.lengthSq() > 0.5) continue;
    const u = Math.max(epsilon, Math.min(1 - epsilon, (i % (nx + 1)) / nx));
    const v = Math.max(epsilon, Math.min(1 - epsilon, Math.floor(i / (nx + 1)) / ny));
    const across = fn(u + epsilon, v).sub(fn(u - epsilon, v));
    const along = fn(u, v + epsilon).sub(fn(u, v - epsilon));
    direction.crossVectors(across, along).normalize();
    if (!Number.isFinite(direction.lengthSq()) || direction.lengthSq() < 0.5)
      throw new Error('帽檐极限法线退化');
    normal.setXYZ(i, direction.x, direction.y, direction.z);
  }
}
/** 收敛边的零面积面不参与光栅化，避免细边产生无效导数；实体轮廓和封边不变。 */
function trimCollapsedBillFaces(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute('position'), index = geometry.index!, kept: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1));
    c.fromBufferAttribute(position, index.getX(i + 2));
    if (b.sub(a).cross(c.sub(a)).lengthSq() <= 1e-24) continue;
    kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  geometry.setIndex(kept);
  return geometry;
}
function hat(kind: HatKind) {
  const root = new THREE.Group(); root.name = `entry-${kind}-hat`;
  const material=cloth(kind==='baseball'?'#8c293d':kind==='fleece'?'#222326':'#242427',kind==='fleece',false,kind==='baseball');
  const outer=surface((u,t)=>hatProfile(kind,u,t),64,26);
  const inner=surface((u,t)=>{const p=hatProfile(kind,u,t,.003);p.y-=.003;return p;},64,26);
  const rim=surface((u,t)=>{const p=hatProfile(kind,u,1,t*.003);p.y-=t*.003;return p;},64,2);
  const {rx,rz,height}=hatDimensions[kind];
  const circumference=2*Math.PI*Math.sqrt((rx*rx+rz*rz)/2);
  for(const g of [outer,inner])scaleUV(g,circumference,height);
  scaleUV(rim,circumference,.003);
  // 参数极点为同一点，显式统一顶点法线，防止顶部产生放射状阴影。
  for(const g of [outer,inner]) {
    const positions=g.getAttribute('position'),normals=g.getAttribute('normal');
    for(let i=0;i<positions.count;i++)if(Math.hypot(positions.getX(i)-(kind==='beret'?.009:0),positions.getZ(i)+(kind==='beret'?.026:0))<.00001)normals.setXYZ(i,0,1,0);
  }
  mesh(root,combine([outer,rim]),material,'soft-open-crown-with-3mm-cloth');
  mesh(root,inner,cloth(kind==='baseball'?'#4e2531':'#191b1e',kind==='fleece'),'crown-inner-soft-lining');
  const sweatband=scaleUV(surface((u,v)=>{
    const angle=Math.abs(Math.atan2(Math.sin(u*Math.PI*2-Math.PI),Math.cos(u*Math.PI*2-Math.PI)));
    const backWindow=kind==='baseball'&&angle<.47 ? Math.pow(Math.cos(angle/.47*Math.PI/2),2) : 0;
    // 汗带沿帽内曲面延伸，不能从开口边缘竖直上移而穿出帽冠。
    const p=hatProfile(kind,u,1-v*(.075+.13*backWindow),.006);p.y+=.001;return p;
  },64,3),circumference,.018);
  mesh(root,sweatband,cloth('#252427'),'crown-internal-sweatband');
  root.userData.crownHeight=height;root.userData.crownWidth=rx*2;root.userData.shellClosed=true;
  const seams:THREE.BufferGeometry[]=[];
  const seamCount=kind==='fleece'?4:kind==='beret'?8:6;
  for(let k=0;k<seamCount;k++) {
    const points=Array.from({length:29},(_,i)=>{const p=hatProfile(kind,k/seamCount,i/28,-.0007);p.y+=.0007;return p;});
    seams.push(tube(points,kind==='fleece'?.00075:.0011,28));
  }
  seams.push(tube(Array.from({length:65},(_,i)=>hatProfile(kind,i/64,.976,-.0006)),.0012,64));
  mesh(root,combine(seams),cloth(kind==='baseball'?'#602330':'#35363a',kind==='fleece'),'crown-panel-seams-and-soft-rim');
  if(kind!=='fleece') {
    const button = mesh(root,new THREE.SphereGeometry(.009,16,8),material,'fabric-covered-crown-button');
    button.scale.y=.5;button.position.copy(hatProfile(kind,0,0)).add(V(0,.003,0));
    const width=kind==='beret'?.226:.263, length=kind==='beret'?.046:.090;
    const brimFn=(u:number,v:number,lower=0)=>billPoint(kind,u,v,lower);
    root.userData.billLength=length;root.userData.billThickness=.004;
    const brim=surface((u,v)=>brimFn(u,v),40,16), underside=surface((u,v)=>brimFn(u,v,.004),40,16);
    regularBillNormals(brim, (u,v)=>brimFn(u,v), 40, 16);
    regularBillNormals(underside, (u,v)=>brimFn(u,v,.004), 40, 16);
    const lip=surface((u,v)=>brimFn(u,1,v*.004),40,2);
    const attachment=surface((u,v)=>brimFn(u,0,v*.004),40,2);
    for(const g of [brim,underside])scaleUV(g,width,length);
    scaleUV(lip,width,.004);
    // 两侧本来完全收敛为竖线，lip与attachment已沿这两条线闭合，无需再建零面积侧面。
    mesh(root,trimCollapsedBillFaces(combine([brim,underside,lip,attachment])),material,'curved-fabric-bill-with-thickness');
    const stitching:THREE.BufferGeometry[]=[];
    for(let row=0;row<(kind==='beret'?2:5);row++) {
      stitching.push(tube(Array.from({length:41},(_,i)=>{const p=brimFn(i/40,.94-row*.11);p.y+=.0008;return p;}),.00046,40));
    }
    mesh(root,combine(stitching),cloth(kind==='baseball'?'#9b4752':'#454548'),'bill-concentric-stitched-rows');
  }
  if(kind!=='beret') {
    const logo=mesh(root,surface((u,v)=>{
      const a=kind==='fleece'?.062:.096, lo=kind==='fleece'?.72:.30, hi=kind==='fleece'?.95:.75;
      const theta=(.5-u)*a*2*Math.PI+(kind==='fleece'?.62:0);
      const p=hatProfile(kind,theta/(Math.PI*2),lo+(hi-lo)*v,-.0014);p.y+=.0005;return p;
    },20,16),embroidery(kind==='fleece'?'bird':'ny'),kind==='fleece'?'grey-bird-embroidery':'white-interlocked-ny-embroidery');
    logo.castShadow=false;
  }
  if(kind==='beret') {
    const tag=mesh(root,new RoundedBoxGeometry(.045,.009,.003,2,.001),new THREE.MeshStandardMaterial({color:'#a49f92',metalness:.5,roughness:.64}),'small-side-metal-tab');
    tag.position.set(.109,.018,-.064);tag.rotation.y=-.58;
  }
  if(kind==='baseball') {
    const strap=mesh(root,new RoundedBoxGeometry(.105,.015,.004,3,.0015),material,'rear-adjustment-fabric-strap');strap.position.set(0,.009,.138);
    const buckle=mesh(root,new RoundedBoxGeometry(.019,.019,.003,3,.002),new THREE.MeshStandardMaterial({color:'#b1a894',metalness:.66,roughness:.38}),'rear-adjustment-metal-buckle');buckle.position.set(.029,.009,.141);
    const vents:THREE.BufferGeometry[]=[];
    for(let k=0;k<6;k++) {
      const p=hatProfile(kind,(k+.5)/6,.31,-.0005),eyelet=new THREE.TorusGeometry(.0022,.0007,5,10);
      eyelet.lookAt(p.clone().sub(hatProfile(kind,(k+.5)/6,.31,.005)).normalize());eyelet.translate(p.x,p.y,p.z);vents.push(eyelet);
    }
    mesh(root,combine(vents),cloth('#682436'),'six-embroidered-ventilation-eyelets');
    const script=mesh(root,surface((u,v)=>{
      return billPoint(kind,.85-u*.28,.72+v*.20).add(V(0,.0006,0));
    },16,8),embroidery('yankees'),'bill-yankees-reference-embroidery');script.castShadow=false;
    // 白底 MLB 实物贴标随帽檐弯曲，0.45mm 薄贴层盖在缝线之上。
    const labelPoint=(u:number,v:number,lower=0)=>{
      return billPoint(kind,.68-u*.36,.08+v*.69).add(V(0,.0017-lower,0));
    };
    const labelSurface=mesh(root,surface((u,v)=>labelPoint(u,v),20,16),
      new THREE.MeshStandardMaterial({map:referenceTexture('mlb'),roughness:.58,metalness:0,side:THREE.DoubleSide}),
      'mlb-authentic-curved-bill-label');labelSurface.castShadow=false;
    const labelBacking=[surface((u,v)=>labelPoint(u,v,.00045),20,16),
      surface((u,v)=>labelPoint(u,0,v*.00045),20,2),surface((u,v)=>labelPoint(u,1,v*.00045),20,2),
      surface((v,t)=>labelPoint(0,t,v*.00045),2,16),surface((v,t)=>labelPoint(1,t,v*.00045),2,16)];
    mesh(root,combine(labelBacking),new THREE.MeshStandardMaterial({color:'#b5b4ae',roughness:.72,side:THREE.DoubleSide}),
      'mlb-bill-label-thin-backing');
    root.userData.billLabelThickness=.00045;
  }
  root.userData.inspectable=true;root.userData.inspectFullRotation=true;root.userData.frontAxis='-Z';
  root.userData.inspectName=kind==='fleece'?'始祖鸟抓绒帽':kind==='baseball'?'酒红色 MLB 棒球帽':'黑色贝雷帽';
  root.userData.accessory=kind;root.userData.clothThickness=.003;return root;
}

const scarfPatterns=new Map<boolean,THREE.MeshPhysicalMaterial>();
function scarfMaterial(monochrome:boolean) {
  const cached=scarfPatterns.get(monochrome);if(cached)return cached;
  const m=cloth('#ffffff',false,true).clone();
  if(monochrome) {
    m.map=referenceTexture('jacquard');
    const relief=m.bumpMap!.clone();relief.repeat.set(.238/.08,.96*1.85/.08);
    relief.name='entry-jacquard-physical-knit-relief';m.bumpMap=m.roughnessMap=relief;
  }
  // 完整闭壳按外法线绘制，折返处不再同时绘制两个同向的背面。
  m.side=THREE.FrontSide;m.transparent=false;m.depthWrite=true;
  m.name=monochrome?'entry-black-white-jacquard-wool':'entry-pastel-colour-block-wool';
  scarfPatterns.set(monochrome,m);return m;
}
function scarf(monochrome:boolean) {
  const root=new THREE.Group();root.name=monochrome?'entry-black-white-scarf':'entry-pastel-scarf';
  const colors=monochrome?['#ffffff']:['#b7cfd3','#aaaead','#dabfc5','#a8c5ce'];
  const width=.238,length=.96;
  // 一整条有厚度的 U 形布料跨过挂钩；两端长度错落，顶端不是悬空的两片平面。
  const path=(t:number)=>{
    const a=t*Math.PI;
    const front=t/.44, back=(t-.56)/.44, turn=(t-.44)/.12*Math.PI;
    const turnSpeed=.054*Math.PI/.12;
    const frontEase=front+(1-turnSpeed*.44)*front*front*(1-front);
    const backEase=back-(1-turnSpeed*.44/.79)*back*(1-back);
    const y=t<.44 ? -.92+frontEase : t>.56 ? .08-.79*backEase : .08+.054*Math.sin(turn);
    // 两条垂边与顶部半圆共用端点和切向，消除旧折返处7.5mm位置突变。
    const z=t<.44 ? .061+.014*Math.pow(1-front*front,2) :
      t>.56 ? -.047-.026*back*back : .007+.054*Math.cos(turn);
    return V(.017*Math.sin(a*2),y,z);
  };
  const sheet=(u:number,t:number)=>{
    const p=path(t), s=(u-.5)*2;
    p.x+=s*width*.5*(.75+.25*Math.abs(Math.cos(t*Math.PI)));
    p.y+=.012*Math.sin(s*Math.PI*2)*Math.pow(Math.abs(t-.5)*2,4);
    // 挂持顶端保持原曲面，垂边逐渐松开等幅褶槽；波幅、相位和波距缓变。
    const hanging=Math.max(0,(Math.abs(t-.5)-.14)/.36);
    const relax=hanging*hanging*(3-2*hanging);
    const amplitude=.010*(1-.70*relax)+.002*relax*Math.sin(t*Math.PI*4+.65);
    const phase=.90*relax*(.45+Math.sin(t*Math.PI*4+.5));
    p.z+=amplitude*Math.cos(s*Math.PI*(3-.35*relax)+phase)+.008*Math.sin(t*17+s*2);
    return p;
  };
  const thickness=.0034;
  // 前后薄壳与封边复用同一精确(u,t)的中心和法线，缓存仅属于当前围巾。
  const frames=new Map<number,Map<number,{point:THREE.Vector3;normal:THREE.Vector3}>>();
  const fn=(u:number,t:number,depth=0)=>{
    let row=frames.get(u),frame=row?.get(t);
    if(!frame){
      const epsilon=.0001;
      const across=sheet(Math.min(1,u+epsilon),t).sub(sheet(Math.max(0,u-epsilon),t));
      const along=sheet(u,Math.min(1,t+epsilon)).sub(sheet(u,Math.max(0,t-epsilon)));
      const normal=across.cross(along).normalize();
      frame={point:sheet(u,t),normal};
      if(!row){row=new Map();frames.set(u,row);}row.set(t,frame);
    }
    // 厚度沿真实布面法线展开；固定Z偏移会在U形顶端变成零厚度并互相穿过。
    return frame.point.clone().addScaledVector(frame.normal,thickness/2-depth);
  };
  const front=surface((u,t)=>fn(u,t),18,80),back=reverseSurface(surface((u,t)=>fn(u,t,thickness),18,80));
  const addColors=(g:THREE.BufferGeometry)=>{
    const uv=g.getAttribute('uv');const c:number[]=[];
    for(let i=0;i<uv.count;i++) {
      const t=1-uv.getY(i);const col=new THREE.Color(colors[Math.min(colors.length-1,Math.floor(t*colors.length))]);
      c.push(col.r,col.g,col.b);
      // 一整条1.7m围巾的织纹，保留纤维真实尺度。
      if(!monochrome)uv.setXY(i,uv.getX(i)*width/.08,t*length*1.85/.08);
    }
    g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));
  };
  const edges=[reverseSurface(surface((v,t)=>fn(0,t,v*thickness),2,80)),surface((v,t)=>fn(1,t,v*thickness),2,80),
    reverseSurface(surface((u,v)=>fn(u,0,v*thickness),18,2)),surface((u,v)=>fn(u,1,v*thickness),18,2)];
  // 封边的第二参数是厚度或长度；先还原实际布料坐标，不能沿3.4mm厚边重铺整条图案。
  edges.forEach((g, edge) => {
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const u = edge < 2 ? edge : uv.getX(i);
      const t = edge < 2 ? 1 - uv.getY(i) : edge - 2;
      uv.setXY(i, u, 1 - t);
    }
  });
  for(const g of [front,back,...edges])addColors(g);
  const shell=combine([front,back,...edges]);mesh(root,shell,scarfMaterial(monochrome),'continuous-draped-wool-two-ends');
  const fringe:THREE.BufferGeometry[]=[];
  if(!monochrome)for(const t of [0,1])for(let i=0;i<23;i++) {
    const p=fn((i+.5)/23,t);const q=p.clone();q.y-=.055+(i%4)*.004;q.x+=.008*Math.sin(i*1.8);q.z-=.011;
    fringe.push(tube([p,p.clone().lerp(q,.45).add(V(.004,0,.003)),q],.00095,8));
  }
  if(fringe.length)mesh(root,combine(fringe),cloth('#b9c3c0'),'soft-curved-fringe-strands');
  const selvage:THREE.BufferGeometry[]=[];
  for(const u of [0,1])selvage.push(tube(Array.from({length:101},(_,i)=>fn(u,i/100)),.0013,100));
  mesh(root,combine(selvage),cloth(monochrome?'#3c3d40':'#bcc7c6'),'soft-scarf-selvedges');
  root.userData.inspectable=true;root.userData.inspectFullRotation=true;root.userData.frontAxis='-Z';
  root.userData.inspectName=monochrome?'黑白针织围巾':'雾蓝粉灰围巾';root.userData.shellClosed=true;
  root.userData.accessory=monochrome?'black-white-scarf':'pastel-scarf';root.userData.clothThickness=.0034;return root;
}

export function createEntryAccessories(pale:THREE.Material,brass:THREE.Material) {
  const root=new THREE.Group();root.name='entry-winter-accessories';root.position.set(2.6,2.06,5.24);
  const rail=mesh(root,fitSurfaceUV(new RoundedBoxGeometry(2.32,.11,.10,3,.012)),pale,'five-hook-existing-entry-rail');
  rail.position.set(0,.04,.11);
  const spots=[-.94,-.47,0,.47,.94];
  const hooks:THREE.BufferGeometry[]=[];
  for(const x of spots) {
    const g=new THREE.TorusGeometry(.045,.012,10,36,Math.PI*1.5);g.rotateY(Math.PI);g.translate(x,0,0);hooks.push(g);
    const stem=new THREE.CylinderGeometry(.012,.012,.064,10);stem.rotateX(Math.PI/2);stem.translate(x,.043,.055);hooks.push(stem);
  }
  mesh(root,combine(hooks),brass,'five-supported-entry-hooks');
  const items=[hat('fleece'),hat('baseball'),hat('beret'),scarf(false),scarf(true)];
  items.forEach((item,i)=>{
    item.position.set(spots[i],i<3?-.228:-.061,i<3?-.099:-.021);
    if(i<3) {
      item.rotation.x=-.30;item.rotation.z=[-.09,.08,-.055][i];
      // 原帽内侧带环套住钩的低端；逆旋转计算接触点，避免凭目测悬空。
      const hookContact=V(0,-.041,0).sub(item.position.clone().setX(0));
      hookContact.applyQuaternion(item.quaternion.clone().invert());
      const kinds:HatKind[]=['fleece','baseball','beret'];
      const start=hatProfile(kinds[i],.5,.82,.001),end=hatProfile(kinds[i],.5,.64,.001);
      item.userData.hookContactLocal=hookContact.toArray();
      const anchor=mesh(item,tube([start,hookContact.clone().add(V(0,-.012,.008)),
        hookContact.clone().add(V(0,.01,.008)),hookContact.clone().add(V(0,.003,-.012)),end],.0032,24),
        cloth(i===1?'#792838':'#292b2d',i===0),'crown-internal-hanging-loop');
      anchor.castShadow=false;
      anchor.userData.inspectHidden=true;
    }
    item.userData.hookX=2.6+spots[i];root.add(item);
  });
  root.userData.accessoryCount=5;root.userData.newLights=0;root.updateMatrixWorld(true);return root;
}
