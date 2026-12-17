import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { addCabinDecor } from './CabinDecor';
import { createCabinDoor } from './CabinDoor';
import { PhotoWall } from './PhotoWall';
import { createFireplace } from './fireplace';
import { addHomeLayout } from './home/HomeLayout';
import { addHotDrinkSteam } from './home/HotDrinkSteam';
import { addLivingTabletopDetails } from './home/WarmTabletopDetails';
import { addWinterWindowDetails } from './home/WinterWindow';
import { placeAgainstSurface, restOnFloor } from './home/FurniturePlacement';
import { createModernSofa, createModernCoffeeTable } from './home/ImportedFurniture';
import { createModernOakFloor } from './home/ModernOakFloor';
import { addSofaKeepsakes } from './home/SofaKeepsakes';
import { addSofaReadingLight } from './home/SofaReadingLight';
import { addInteriorDetails } from './interiorDetails';
import { addWindowSeasonalDetails } from './SeasonalDetails';
import { addWindowPaperStar } from './home/WindowPaperStar';
import { fitSurfaceUV, randomSource, surfaceTexture, textileSurface, woodSurface } from './materials';
import { createCoupleAlbumBook } from './props/CoupleAlbumBook';
import { addHomeFood } from './props/HomeFood';
import { createCandle } from './props/Candle';
import { createCoffeeCup } from './props/CoffeeCup';
import { type SceneSettings, THEMES } from './types';

function windowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 768;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('窗景生成失败');
  const gradient = c.createLinearGradient(0, 0, 0, 768);
  gradient.addColorStop(0, '#101e33');
  gradient.addColorStop(0.7, '#253e54');
  gradient.addColorStop(1, '#3d596d');
  c.fillStyle = gradient;
  c.fillRect(0, 0, 768, 768);
  const rand = randomSource(551);
  for (let i = 0; i < 18; i++) {
    const x = rand() * 768;
    const y = 430 + rand() * 180;
    const h = 180 + rand() * 300;
    c.fillStyle = i % 2 ? '#172f2b' : '#29433d';
    for (let row = 0; row < 5; row++) {
      const w = h * (0.15 + row * 0.055);
      const top = y - h + row * h * 0.17;
      c.beginPath();
      c.moveTo(x, top);
      c.lineTo(x - w, top + h * 0.34);
      c.lineTo(x + w, top + h * 0.34);
      c.fill();
    }
    c.fillStyle = '#718792';
    c.fillRect(x - 1, y - h, 2, h);
  }
  c.fillStyle = '#5a7383';
  c.beginPath();
  c.moveTo(0, 610);
  c.quadraticCurveTo(340, 560, 768, 640);
  c.lineTo(768, 768);
  c.lineTo(0, 768);
  c.fill();
  for (let i = 0; i < 180; i++) {
    c.fillStyle = '#a5b9c4';
    c.beginPath();
    c.arc(rand() * 768, rand() * 768, rand() * 2 + 0.7, 0, Math.PI * 2);
    c.fill();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function rugTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 768;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('地毯纹理生成失败');
  c.fillStyle = '#e7e1d6';
  c.fillRect(0, 0, 1024, 768);
  // 低对比平织羊毛与错开的宽条带，让软装衬托家具轮廓。
  c.fillStyle = '#d9d4c8';
  c.fillRect(82, 0, 164, 768);
  c.fillStyle = '#e0dbcf';
  c.fillRect(680, 0, 258, 768);
  c.strokeStyle = '#c8c3b6';
  c.lineWidth = 3;
  c.strokeRect(16, 16, 992, 736);
  const rand = randomSource(641);
  for (let i = 0; i < 2500; i++) {
    c.strokeStyle = `rgba(57,43,25,${rand() * 0.035})`;
    c.lineWidth = 0.7;
    c.beginPath();
    const y = rand() * 768;
    c.moveTo(0, y);
    c.lineTo(1024, y + (rand() - 0.5) * 3);
    c.stroke();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function createInterior(
  options: {
    loadAssets?: boolean;
    examImageUrl?: string;
    desktopImageUrl?: string;
    onStage?: (name: string) => void;
  } = {},
) {
  const root = new THREE.Group();
  root.visible = false;
  const woodMap = surfaceTexture('wood', 37);
  woodMap.repeat.set(3, 2);
  const wood = woodSurface('#c4a67e', 37);
  wood.name = 'interior-light-wood';
  const paleWood = woodSurface('#e0cbaa', 38);
  paleWood.name = 'interior-ivory-wood';
  const trim = woodSurface('#987652', 39);
  trim.name = 'interior-oak-trim';
  const brass = new THREE.MeshStandardMaterial({
    color: '#b3936b',
    metalness: 0.36,
    roughness: 0.58,
  });
  const cream = new THREE.MeshStandardMaterial({
    color: '#f0e6d5', roughness: .74,
  });
  const fabric = textileSurface('#c6b59d');
  const rugRelief = textileSurface('#ffffff','wool').bumpMap!.clone();
  rugRelief.channel=1;
  const rug = new THREE.MeshPhysicalMaterial({
    color: '#b4a58c',
    map: rugTexture(),
    bumpMap:rugRelief, bumpScale:.0009, roughnessMap:rugRelief, roughness:.98,
    sheen:.22,sheenColor:new THREE.Color('#d8cab1'),sheenRoughness:.9,
  });
  const rugTrim=textileSurface('#d8c8a8','wool');
  const curtainFabric = fabric.clone();
  curtainFabric.name = 'accent-sage-curtain';
  curtainFabric.side=THREE.DoubleSide;
  curtainFabric.vertexColors=true;
  const berryFabric = fabric.clone();
  berryFabric.name = 'accent-berry-textile';
  const sageFabric = fabric.clone();
  sageFabric.name = 'accent-sage-textile';
  options.onStage?.('materials-ready');
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m: THREE.Material = wood,
    parent: THREE.Group = root,
  ) => {
    const rounded =
      (m === fabric || m === cream || m === berryFabric || m === sageFabric) &&
      h > 0.1 &&
      w > 0.2;
    const geometry = parent.name === 'coffee-table'
      ? new RoundedBoxGeometry(w,h,d,3,Math.min(.012,w/5,h/5,d/5))
      : m===rug?new RoundedBoxGeometry(w,h,d,2,Math.min(.007,h/4)) : rounded
      ? new RoundedBoxGeometry(w, h, d, 5, Math.min(0.07, w / 6, h / 6, d / 6))
      : new THREE.BoxGeometry(w, h, d);
    if (m instanceof THREE.MeshStandardMaterial && m.map && m !== rug)
      fitSurfaceUV(geometry, m === fabric || m === berryFabric || m === sageFabric || m===rugTrim ? .08 : .6,
        m === fabric || m === berryFabric || m === sageFabric || m===rugTrim ? .08 : 1.8);
    if(m===rug){
      const patternUV=geometry.getAttribute('uv').clone();
      fitSurfaceUV(geometry,.08,.08);
      geometry.setAttribute('uv1',geometry.getAttribute('uv'));
      geometry.setAttribute('uv',patternUV);
    }
    const o = new THREE.Mesh(geometry, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const floor = box(12.2, 0.12, 10.28, 0, -0.06, 0.46, trim);
  floor.name = 'upper-floor';
  floor.castShadow = false;
  root.name = 'upper-home';
  root.userData.interactionArea = {
    minX: -4.8,
    maxX: -1.2,
    minZ: 3.85,
    maxZ: 4.7,
  };
  const plaster = new THREE.MeshStandardMaterial({
    color: '#bca98e',
    map: woodMap,
    bumpMap: woodMap,
    bumpScale: 0.004,
    roughness: 0.94,
  });
  plaster.name = 'unified-warm-oak-wall';
  const oakFloor = createModernOakFloor(options.loadAssets !== false);
  floor.material = oakFloor.material;
  floor.geometry.dispose();
  floor.geometry = new THREE.BoxGeometry(12.2, .144, 10.28);
  const floorPositions = floor.geometry.getAttribute('position');
  const floorUV = floor.geometry.getAttribute('uv');
  for (let i = 0; i < floorPositions.count; i++)
    floorUV.setXY(i, floorPositions.getZ(i) / 1.2, floorPositions.getX(i) / 1.2);
  floor.position.y = -.039;
  box(12.16, 3.8, 0.16, 0, 1.9, -4.6, plaster).name = 'upper-back-wall';
  box(0.16, 3.8, 10.28, -6, 1.9, 0.46, plaster).name = 'upper-left-wall';
  // 右墙保留地下入口，门洞 z=2.34..3.66、高 2.5 米。
  box(0.16, 3.8, 6.94, 6, 1.9, -1.13, plaster).name = 'upper-right-back-wall';
  box(0.16, 3.8, 1.86, 6, 1.9, 4.59, plaster).name = 'upper-right-front-wall';
  box(0.16, 1.3, 1.32, 6, 3.15, 3, plaster).name = 'upper-basement-lintel';
  box(12.2, 0.12, 10.28, 0, 3.82, 0.46, trim).name = 'upper-ceiling';
  for (let i = 0; i < 8; i++)
    box(0.2, 0.24, 10.12, -5.6 + i * 1.6, 3.62, 0.46, trim);
  box(0.13, 0.2, 10.12, -5.87, 0.12, 0.46, trim);
  box(0.13, 0.2, 6.87, 5.87, 0.12, -1.175, trim);
  box(0.13, 0.2, 1.79, 5.87, 0.12, 4.555, trim);
  box(11.88, 0.2, 0.13, 0, 0.12, -4.45, trim);
  // 背墙与前墙沿用侧墙的木板节奏，去掉背墙独有的浅色护墙带。
  for (let row = 0; row < 14; row++) {
    const y = 0.3 + row * 0.23;
    box(11.72, 0.014, 0.015, 0, y, -4.51, trim);
    if (y > 2.5) box(11.72, 0.014, 0.015, 0, y, 5.43, trim);
    else
      for (const x of [-3.37, 3.37]) box(5.34, 0.014, 0.015, x, y, 5.43, trim);
  }
  options.onStage?.('structure-ready');
  const fireplace = createFireplace();
  fireplace.root.position.set(-2.6, 0, -3.8);
  fireplace.root.userData.walkObstacle = true;
  root.add(fireplace.root);
  const wall = new PhotoWall();
  wall.root.scale.setScalar(0.66);
  // 原始拼贴局部中心(2,2.2,-3.405)，紧贴书桌后墙。
  wall.root.position.set(0.88, 0.72, -2.17);
  root.add(wall.root);
  const window = new THREE.Group();
  window.name = 'living-winter-window';
  window.position.set(-5.895, 2, 0.15);
  window.rotation.y = Math.PI / 2;
  window.userData.roomFocus = { id: 'winter-window',
    position: new THREE.Vector3(-3.8, 2.03, -.6),
    target: new THREE.Vector3(-5.89, 2, .15) };
  const windowView=windowTexture();
  window.add(
    new THREE.Mesh(
      new THREE.PlaneGeometry(2.45, 1.95),
      new THREE.MeshStandardMaterial({
        map: windowView,
        emissiveMap:windowView,
        emissive: '#9fbac3',
        emissiveIntensity: 0.18,
        roughness: 0.4,
      }),
    ),
  );
  for (const x of [-1.25, 0, 1.25])
    box(0.07, 2.02, 0.12, x, 0, 0.04, trim, window);
  for (const y of [-1, 0, 1]) box(2.58, 0.07, 0.12, 0, y, 0.05, trim, window);
  box(2.8, 0.08, 0.28, 0, -1.05, 0.15, paleWood, window);
  for (const side of [-1, 1]) {
    const cloth=new THREE.PlaneGeometry(.62,2.22,36,44);
    const p=cloth.getAttribute('position'),uv=cloth.getAttribute('uv');
    const colors=new Float32Array(p.count*3);
    for(let i=0;i<p.count;i++) {
      const u=p.getX(i)/.62+.5,v=p.getY(i)/2.22+.5;
      const gathered=Math.cos(u*Math.PI*10+side*.35)*(.024+.006*v);
      p.setZ(i,gathered+Math.sin(v*Math.PI)*.009);
      p.setY(i,p.getY(i)+Math.cos(u*Math.PI*4)*.005*(1-v));
      uv.setXY(i,u*.62/.08,v*2.22/.08);
      const tint=v<.03?.90:1;
      colors[i*3]=colors[i*3+1]=colors[i*3+2]=tint;
    }
    cloth.setAttribute('color',new THREE.BufferAttribute(colors,3));
    cloth.computeVertexNormals();
    const panel=new THREE.Mesh(cloth,curtainFabric);
    panel.name=`linen-curtain-${side<0?'left':'right'}`;
    panel.position.set(side*1.385,-.03,.14);
    panel.receiveShadow=true;window.add(panel);
  }
  box(3.7, 0.04, 0.04, 0, 1.18, 0.2, brass, window);
  addWinterWindowDetails(window);
  addWindowSeasonalDetails(window, brass);
  addWindowPaperStar(window, brass);
  root.add(window);
  // 正门位于前墙中央，两侧厚墙与过梁形成贯通洞口。
  for (const x of [-3.37, 3.37]) box(5.38, 3.8, 0.16, x, 1.9, 5.52, plaster);
  box(1.36, 1.32, 0.16, 0, 3.14, 5.52, plaster);
  const door = createCabinDoor(trim, paleWood, 1);
  door.root.position.set(0, 0.05, 5.4);
  door.root.rotation.y = Math.PI;
  root.add(door.root);
  const outside = new THREE.Mesh(
    new THREE.PlaneGeometry(1.14, 2.4),
    new THREE.MeshStandardMaterial({
      map: windowTexture(),
      emissive: '#8eacbe',
      emissiveIntensity: 0.04,
      roughness: 0.85,
    }),
  );
  outside.position.set(0, 1.27, 5.63);
  outside.rotation.y = Math.PI;
  root.add(outside);
  addInteriorDetails(root, wood, paleWood, trim, brass, cream, fabric);
  const decor = addCabinDecor(root, paleWood, brass, cream, options.loadAssets !== false);
  const sideboard = root.getObjectByName('memory-sideboard');
  if (sideboard) {
    sideboard.position.set(-5.48, 0, 1.45);
    sideboard.rotation.y = Math.PI / 2;
    placeAgainstSurface(root, sideboard, 'x', -5.805, 'min', 0.025, 'upper-left-baseboard');
    restOnFloor(root, sideboard, 0.036);
  }
  box(3.9, .004, 4.1, -2.6, .035, -.7, rug).name = 'living-woven-rug';
  for (const x of [-4.53, -.67])
    box(.04, .001, 4.08, x, .0372, -.7, rugTrim);
  for (const z of [-2.73, 1.33]) box(3.86, .001, .04, -2.6, .0372, z, rugTrim);
  options.onStage?.('decor-ready');
  const sofa = createModernSofa('sofa', options.loadAssets !== false);
  sofa.position.set(-2.6, 0.033, 0.75);
  sofa.rotation.y = Math.PI;
  root.add(sofa);
  restOnFloor(root, sofa, .037);
  sofa.userData.supportSurface = { y: .037, name: 'living-woven-rug' };
  addSofaKeepsakes(sofa);
  const readingLamp = addSofaReadingLight(root, options.loadAssets !== false);
  options.onStage?.('sofa-ready');
  const table = createModernCoffeeTable(options.loadAssets !== false);
  table.position.set(-2.6, 0, -1.15);
  const tableTop: number = table.userData.tableTop;
  const tableAlbum = createCoupleAlbumBook({ loadAssets: options.loadAssets });
  tableAlbum.name = 'table-album';
  tableAlbum.position.set(-.29, tableTop, -.16);
  tableAlbum.userData.supportY = tableTop;
  tableAlbum.userData.roomFocus = {
    id: 'table-album',
    position: new THREE.Vector3(-2.8, 1.35, -2.25),
    target: new THREE.Vector3(),
  };
  table.add(tableAlbum);
  const candle = createCandle({ name: 'table-candle' });
  candle.root.position.set(-.16, tableTop, .35);
  candle.setBurning(true);
  table.add(candle.root);
  const hotDrink = createCoffeeCup();
  hotDrink.name = 'table-hot-drink';
  hotDrink.scale.setScalar(.62);
  hotDrink.position.set(.29, tableTop, -.32);
  hotDrink.rotation.y = -.55;
  hotDrink.userData.supportY = tableTop;
  table.add(hotDrink);
  addLivingTabletopDetails(table, hotDrink);
  const snacks = root.getObjectByName('snacks-plate');
  if (snacks) {
    snacks.position.set(.29, tableTop, .19);
    Object.assign(snacks.userData, {
      inspectable: true, inspectName: '甜点拼盘', inspectFullRotation: true,
      inspectPitch: 0.98, inspectYaw: -0.24,
      roomFocus: {
        id: 'snacks-plate', position: new THREE.Vector3(-2.0, 1.18, -2.25),
        target: new THREE.Vector3(),
      },
    });
    table.add(snacks);
  }
  root.add(table);
  restOnFloor(root, table, 0.037);
  // 圆桌与摆件已完成承托后，观察中心取实际模型，避免沿用旧桌面的高度。
  table.updateWorldMatrix(true, true);
  for (const item of [tableAlbum, snacks]) {
    if (item?.userData.roomFocus)
      new THREE.Box3().setFromObject(item, true).getCenter(item.userData.roomFocus.target);
  }
  options.onStage?.('table-ready');
  const home = addHomeLayout(
    root,
    { wood, paleWood, trim, brass, cream, fabric },
    options,
  );
  options.onStage?.('layout-ready');
  addHomeFood(root);
  options.onStage?.('food-ready');
  const steam = addHotDrinkSteam(root);
  return {
    root,
    wall,
    fireplace,
    door,
    readyPromise: Promise.all([home.readyPromise, sofa.ready, table.ready, decor.readyPromise, oakFloor.ready, readingLamp.ready]),
    setStyle(settings: SceneSettings) {
      const colors = THEMES[settings.theme].colors;
      fabric.color.set('#c6b59d');
      berryFabric.color.set('#b99c88');
      sageFabric.color.set('#b9af98');
      curtainFabric.color.set('#c6b69b');
      rug.color.set(colors[1]).lerp(new THREE.Color('#e2d4bd'), 0.76);
      wall.setStyle(settings.frame);
    },
    update(time: number, reducedMotion = false) {
      fireplace.update(time, reducedMotion);
      candle.update(time, reducedMotion);
      steam.update(time, reducedMotion);
    },
  };
}
