import * as THREE from 'three';

const surfaceSources = new Map<string, THREE.CanvasTexture>();

type TextileStyle = 'linen' | 'wool' | 'velvet';
const textileMaps = new Map<TextileStyle, { color: THREE.Texture; relief: THREE.Texture }>();
const textileMaterials = new Map<string, THREE.MeshPhysicalMaterial>();
const furnitureWood = new Map<string, THREE.MeshStandardMaterial>();
const furnitureWoodMaps = new Map<number, THREE.Texture>();
let woodMicroSurface: THREE.Texture | undefined;
const mineralMaterials = new Map<string, THREE.MeshStandardMaterial>();
const ceramicMaterials = new Map<string, THREE.MeshPhysicalMaterial>();
const mineralMaps = new Map<string, {color:THREE.Texture;relief:THREE.Texture}>();

/** 石材、缎面金属与柜漆复用静态微表面，分别控制起伏与反射。 */
export function mineralSurface(color: string, finish: 'stone'|'metal'|'paint'='stone') {
  const key=`${finish}:${color}`;const cached=mineralMaterials.get(key);if(cached)return cached;
  const family=finish==='metal'?'metal':'mineral';
  let maps=mineralMaps.get(family);
  if(!maps) {
    const size=256,c=document.createElement('canvas'),h=document.createElement('canvas');
    c.width=c.height=h.width=h.height=size;
    const ctx=c.getContext('2d'),height=h.getContext('2d');if(!ctx||!height)throw new Error('家具微表面生成失败');
    const albedo=ctx.createImageData(size,size),relief=height.createImageData(size,size);
    const random=randomSource(family==='metal'?728:729);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const noise=random()-.5;
      const cloud=Math.sin(x/size*Math.PI*8+Math.sin(y/size*Math.PI*4))*Math.sin(y/size*Math.PI*6);
      const grain=family==='metal'?Math.sin(y/size*Math.PI*180)*.5+noise*.18:cloud*.3+noise*.5;
      const i=(y*size+x)*4;
      for(let channel=0;channel<3;channel++)albedo.data[i+channel]=Math.round(244+grain*(family==='metal'?3:16));
      relief.data[i]=Math.round(128+grain*68);
      relief.data[i+1]=Math.round((family==='metal'?191:224)+grain*12);
      relief.data[i+2]=128;albedo.data[i+3]=relief.data[i+3]=255;
    }
    ctx.putImageData(albedo,0,0);height.putImageData(relief,0,0);
    const map=new THREE.CanvasTexture(c),bump=new THREE.CanvasTexture(h);
    for(const t of [map,bump]){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=4;t.name=`home-${family}-${t===map?'color':'linear-micro-surface'}`;}
    map.colorSpace=THREE.SRGBColorSpace;bump.colorSpace=THREE.NoColorSpace;
    maps={color:map,relief:bump};mineralMaps.set(family,maps);
  }
  const material=new THREE.MeshStandardMaterial({name:`home-${finish}-surface`,color,
    map:maps.color,bumpMap:maps.relief,roughnessMap:maps.relief,
    bumpScale:finish==='metal'?.00014:finish==='paint'?.0002:.0015,
    metalness:finish==='metal'?.82:0,roughness:finish==='metal'?.56:finish==='paint'?.83:.91,
    // 缎面金属需要读得到原有室内环境高光，细纹仍由共用线性图控制。
    envMapIntensity:finish==='metal'?2.2:1});
  mineralMaterials.set(key,material);return material;
}

/** 陶器复用矿物细纹，低幅釉面保留拉坯形体与原顶点配色。 */
export function ceramicSurface(color: string, vertexColors=false, finish: 'gloss' | 'satin' = 'gloss') {
  const key=`${color}:${vertexColors}:${finish}`;
  const existing=ceramicMaterials.get(key);if(existing)return existing;
  const relief=mineralSurface('#ffffff').bumpMap!;
  const material=new THREE.MeshPhysicalMaterial({name:'home-ceramic-glaze',color,vertexColors,
    roughness:finish === 'satin' ? .64 : .32,roughnessMap:finish === 'satin' ? null : relief,
    bumpMap:relief,bumpScale:.00009,
    metalness:0,clearcoat:finish === 'satin' ? .08 : .24,clearcoatRoughness:finish === 'satin' ? .6 : .3});
  ceramicMaterials.set(key,material);return material;
}

/** 一次生成无缝织物；颜色与线性高度各自共享，不在动画中绘制或上传。 */
function wovenMaps(style: TextileStyle) {
  const cached = textileMaps.get(style);
  if (cached) return cached;
  const size = 256;
  const canvas = document.createElement('canvas');
  const height = document.createElement('canvas');
  canvas.width = canvas.height = height.width = height.height = size;
  const c = canvas.getContext('2d');
  const h = height.getContext('2d');
  if (!c || !h) throw new Error('织物纹理生成失败');
  // 每个 tile 表示 8cm 布料，亚麻经纬交错、羊毛斜纹、绒布短绒。
  const cell = style === 'wool' ? 10 : style === 'velvet' ? 4 : 12;
  const data = c.createImageData(size, size);
  const relief = h.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2;
    const v = y / size * Math.PI * 2;
    const warp = Math.cos(u * cell * 4);
    const weft = Math.cos(v * cell * 4);
    const crossing = Math.cos(u * cell * 2) * Math.cos(v * cell * 2);
    const fiber = Math.sin(u * 83 + Math.sin(v * 7)) * Math.sin(v * 79);
    let weave = style === 'wool' ? Math.cos((u-v)*32)*.45 + (warp+weft)*.16 :
      fiber*.18 + warp*.08;
    if (style === 'linen') {
      // 平纹经纬在相邻交点交替浮起；圆纱截面沿各自方向延续，不形成统一凸点网格。
      const warpYarn = ((warp + 1) / 2) ** 2;
      const weftYarn = ((weft + 1) / 2) ** 2;
      const warpOver = (crossing + 1) / 2;
      const yarn = warpYarn * warpOver + weftYarn * (1 - warpOver);
      const slub = Math.sin(v * 12 + Math.sin(u * 6) * .35) * warpOver +
        Math.sin(u * 12 + Math.sin(v * 6) * .35) * (1 - warpOver);
      weave = (yarn - .45) * .95 + slub * yarn * .045;
    }
    const melange = Math.sin(u*3+Math.sin(v*2)) * Math.sin(v*5+Math.cos(u*2));
    const luminance = Math.round(239 + weave * (style==='linen'?12:7) + fiber * 2 + melange * (style==='wool'?7:4));
    const elevation = Math.round(146 + weave * 59 + fiber * 9);
    const i = (y * size + x) * 4;
    for (let k=0;k<3;k++) {data.data[i+k]=luminance;relief.data[i+k]=elevation;}
    // bump 读取 R，roughness 读取 G：共用一个线性纹理而不把布料变亮滑。
    relief.data[i+1] = Math.round(247 + weave * 6);
    data.data[i+3]=relief.data[i+3]=255;
  }
  c.putImageData(data,0,0);h.putImageData(relief,0,0);
  const color = new THREE.CanvasTexture(canvas);
  const bump = new THREE.CanvasTexture(height);
  for (const map of [color,bump]) {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 8;
    map.name = `home-${style}-${map===color?'albedo':'linear-relief'}`;
  }
  color.colorSpace = THREE.SRGBColorSpace;
  bump.colorSpace = THREE.NoColorSpace;
  const maps = {color, relief:bump};textileMaps.set(style,maps);return maps;
}

export function textileSurface(color: string, style: TextileStyle = 'linen', vertexColors = false) {
  const key = `${style}:${color}:${vertexColors}`;
  const cached = textileMaterials.get(key);
  if (cached) return cached;
  const maps = wovenMaps(style);
  const material = new THREE.MeshPhysicalMaterial({
    name: `home-${style}-textile`, color, map: maps.color,
    bumpMap: maps.relief, bumpScale: style==='velvet'?.00045:.0008,
    roughnessMap:maps.relief, roughness: style==='linen'?.95:style==='velvet'?.96:.98,
    sheen:style==='velvet'?.46:style==='wool'?.30:.20, sheenColor:new THREE.Color('#d7ccb8'),
    sheenRoughness:style==='velvet'?.72:.80, metalness:0, vertexColors,
  });
  textileMaterials.set(key,material);return material;
}

/** 家具薄蜡木面：保留纹理，温润高光和纤维起伏分别控制。 */
export function woodSurface(color: string, seed = 947) {
  const key = `${color}:${seed}`;
  const cached = furnitureWood.get(key);if(cached)return cached;
  // 同种木材的深浅着色共享一个纹理对象；保留旧 surfaceTexture 的独立 repeat 语义。
  let map=furnitureWoodMaps.get(seed);
  if(!map){
    map=surfaceTexture('wood',seed);
    map.repeat.set(1,1);map.anisotropy=4;map.name=`home-wood-${seed}-albedo`;
    furnitureWoodMaps.set(seed,map);
  }
  // 微观导管和薄蜡膜与节疤颜色无关，所有木家具只增加一张线性双通道图。
  if(!woodMicroSurface){
    const size=256,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
    const context=canvas.getContext('2d');if(!context)throw new Error('木材微表面生成失败');
    const pixels=context.createImageData(size,size),rand=randomSource(947);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const u=x/size*Math.PI*2,v=y/size*Math.PI*2;
      const pores=Math.sin(u*67+Math.sin(v*3)*.7)*(.65+.25*Math.cos(v*11));
      const fiber=Math.sin(u*31+Math.sin(v*2)*.4),noise=rand()-.5;
      const i=(y*size+x)*4;
      pixels.data[i]=Math.round(128+pores*12+fiber*4+noise*5);
      pixels.data[i+1]=Math.round(235+fiber*3+noise*3);
      pixels.data[i+2]=128;pixels.data[i+3]=255;
    }
    context.putImageData(pixels,0,0);
    woodMicroSurface=new THREE.CanvasTexture(canvas);
    woodMicroSurface.wrapS=woodMicroSurface.wrapT=THREE.RepeatWrapping;
    woodMicroSurface.colorSpace=THREE.NoColorSpace;woodMicroSurface.anisotropy=4;
    woodMicroSurface.name='home-wood-linear-micro-surface';
  }
  const material=new THREE.MeshStandardMaterial({name:'home-waxed-wood',color,map,
    bumpMap:woodMicroSurface,roughnessMap:woodMicroSurface,
    bumpScale:.0007,roughness:.75,metalness:0});
  furnitureWood.set(key,material);return material;
}

/** 静态构件按米布置UV，避免小腿与大面板使用同样的一整块木纹。 */
export function fitSurfaceUV(geometry: THREE.BufferGeometry, across=.6, along=1.8) {
  const p=geometry.getAttribute('position'), n=geometry.getAttribute('normal');
  if(!p||!n)return geometry;
  geometry.computeBoundingBox();
  const bounds=geometry.boundingBox!;
  const longX=bounds.max.x-bounds.min.x>bounds.max.z-bounds.min.z;
  const uv=new Float32Array(p.count*2);
  for(let i=0;i<p.count;i++) {
    const x=Math.abs(n.getX(i)),y=Math.abs(n.getY(i)),z=Math.abs(n.getZ(i));
    const top=y>x&&y>z;
    uv[i*2]=(top&&longX?p.getZ(i):x>y&&x>z?p.getZ(i):p.getX(i))/across;
    uv[i*2+1]=(top?(longX?p.getX(i):p.getZ(i)):p.getY(i))/along;
  }
  geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));return geometry;
}

export function randomSource(seed = 20261225) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

export function surfaceTexture(
  kind: 'bark' | 'wood' | 'snow' | 'fabric',
  seed = 25,
) {
  const key = `${kind}:${seed}`;
  const cached = surfaceSources.get(key);
  if (cached) {
    const texture = cached.clone();
    texture.needsUpdate = true;
    return texture;
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建素材画布');
  const rand = randomSource(seed);
  ctx.fillStyle =
    kind === 'bark' ? '#655344' : kind === 'snow' ? '#edf0e9' : '#faf7ed';
  ctx.fillRect(0, 0, 512, 512);
  // 浅色室内木材采用低对比长纤维；树皮继续用于室外树干与炉内木柴。
  if (kind === 'wood') {
    const grain=ctx.createImageData(512,512);
    const phase=rand()*Math.PI*2;
    for(let y=0;y<512;y++)for(let x=0;x<512;x++){
      const bend=Math.sin(y/512*Math.PI*2+phase)*12+Math.sin(y/512*Math.PI*4)*3;
      const fiber=Math.sin((x+bend)*.16+Math.sin(y*.009)*1.8);
      const growth=Math.sin((x+bend)*.031+phase)*Math.sin(y*.007+phase);
      const value=Math.round(247-fiber*3-growth*4);const i=(y*512+x)*4;
      grain.data[i]=value;grain.data[i+1]=value-2;grain.data[i+2]=value-6;grain.data[i+3]=255;
    }
    ctx.putImageData(grain,0,0);
    for (let i = 0; i < 260; i++) {
      const x = rand() * 512;
      const bend = rand() * 9 + 2;
      const phase = rand() * Math.PI * 2;
      ctx.strokeStyle = `rgba(129,105,72,${0.035 + rand() * 0.085})`;
      ctx.lineWidth = 0.35 + rand() * 0.7;
      ctx.beginPath();
      for (let y = 0; y <= 512; y += 16) {
        const dx = Math.sin((y / 512) * Math.PI * 2 + phase) * bend;
        if (y === 0) ctx.moveTo(x + dx, y);
        else ctx.lineTo(x + dx, y);
      }
      ctx.stroke();
    }
    // 少量浅节疤和绕节纤维；静态、可复现，不把每件木家具做成平行条纹。
    for (let knot=0;knot<3;knot++) {
      const x=80+rand()*352, y=90+rand()*332;
      for(let ring=1;ring<9;ring++) {
        ctx.strokeStyle=`rgba(102,79,49,${.025+(9-ring)*.003})`;
        ctx.lineWidth=.55;
        ctx.beginPath();ctx.ellipse(x,y,ring*2.5,ring*8,0,0,Math.PI*2);ctx.stroke();
      }
    }
  }
  for (let i = 0; i < (kind === 'wood' ? 1800 : 22000); i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const c = Math.floor(rand() * 70 + 130);
    ctx.fillStyle =
      kind === 'wood'
        ? `rgba(146,120,86,${rand() * 0.025})`
        : kind === 'bark'
          ? `rgba(20,15,10,${rand() * 0.23})`
          : `rgba(${c},${c},${c},${rand() * 0.16})`;
    ctx.fillRect(
      x,
      y,
      kind === 'bark' ? rand() * 3 + 0.5 : 1,
      kind === 'bark' ? rand() * 40 + 3 : 1,
    );
  }
  if (kind === 'fabric') {
    ctx.strokeStyle = 'rgba(110,90,65,0.1)';
    ctx.lineWidth = 0.5;
    for (let i = 0; i < 512; i += 3) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.repeat.set(kind === 'snow' ? 12 : 2, kind === 'snow' ? 12 : 2);
  surfaceSources.set(key, texture);
  const instance = texture.clone();
  instance.needsUpdate = true;
  return instance;
}

export function softParticleTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建雪花素材');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

export function cylinderBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  width: number,
  target: THREE.Object3D,
) {
  target.position.copy(a).add(b).multiplyScalar(0.5);
  target.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    b.clone().sub(a).normalize(),
  );
  target.scale.set(width, a.distanceTo(b), width);
  target.updateMatrix();
}

// 按实例记录生命周期，避免异步模型把资源挂回已销毁的场景。
const disposedObjects = new WeakSet<THREE.Object3D>();
const closedImageBitmaps = new WeakSet<ImageBitmap>();
export function isObjectDisposed(object: THREE.Object3D) {
  return disposedObjects.has(object);
}

export function disposeObject(root: THREE.Object3D, retiredGeometry: Iterable<THREE.BufferGeometry> = [],
  options: { closeImageBitmaps?: boolean } = {}) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const shadowTargets = new Set<THREE.WebGLRenderTarget>();
  root.traverse(object => {
    disposedObjects.add(object);
    if (object instanceof THREE.DirectionalLight || object instanceof THREE.SpotLight ||
        object instanceof THREE.PointLight) {
      if (object.shadow.map) shadowTargets.add(object.shadow.map);
      if (object.shadow.mapPass) shadowTargets.add(object.shadow.mapPass);
    }
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material)
      for (const material of Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material]) {
        materials.add(material);
        for (const value of Object.values(material))
          if (value instanceof THREE.Texture) textures.add(value);
      }
    if (object instanceof THREE.InstancedMesh) object.dispose();
  });
  // 合批退役几何可能仍由另一件未合批物体共用，按对象并入同一个释放集合。
  for (const geometry of retiredGeometry) geometries.add(geometry);
  for (const target of shadowTargets) target.dispose();
  for (const texture of textures) texture.dispose();
  // 完整场景和独立晚到模型拥有解码图像；局部共享物体清理不关闭借用图像。
  if (options.closeImageBitmaps && typeof ImageBitmap !== 'undefined') {
    for (const texture of textures) {
      const images = Array.isArray(texture.image) ? texture.image : [texture.image];
      for (const image of images) {
        if (!(image instanceof ImageBitmap) || closedImageBitmaps.has(image)) continue;
        image.close();
        closedImageBitmaps.add(image);
      }
    }
  }
  for (const material of materials) material.dispose();
  for (const geometry of geometries) geometry.dispose();
}
