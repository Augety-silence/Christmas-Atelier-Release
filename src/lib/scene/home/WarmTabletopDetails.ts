import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ceramicSurface, fitSurfaceUV, mineralSurface, textileSurface } from '../materials';

const COASTER_HEIGHT = .005;
const brass = new THREE.MeshStandardMaterial({ color: '#aa8a57', metalness: .55, roughness: .56 });
const foliage = new THREE.MeshStandardMaterial({ color: '#78856b', roughness: .94 });
const berries = new THREE.MeshStandardMaterial({ color: '#a44e3f', roughness: .69 });
const pencilWood = new THREE.MeshStandardMaterial({ color: '#c5a476', roughness: .82 });
const pencilInk = new THREE.MeshStandardMaterial({ color: '#514a40', roughness: .68 });

function add(root: THREE.Group, name: string, geometry: THREE.BufferGeometry, material: THREE.Material) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name; mesh.castShadow = mesh.receiveShadow = true;
  // 小摆件保留实体阴影，点选仍落到原相册、试卷和电脑。
  mesh.raycast = () => {};
  root.add(mesh); return mesh;
}

function join(parts: THREE.BufferGeometry[]) {
  const clean = parts.map(p => p.index ? p.toNonIndexed() : p);
  const result = mergeGeometries(clean, false);
  for (let i = 0; i < parts.length; i++) {
    parts[i].dispose(); if (clean[i] !== parts[i]) clean[i].dispose();
  }
  if (!result) throw new Error('桌面静态细节合并失败');
  return result;
}

function vessel(points: [number, number][]) {
  return fitSurfaceUV(new THREE.LatheGeometry(points.map(p => new THREE.Vector2(...p)), 48), .16, .16);
}

function place(parent: THREE.Group, item: THREE.Group, x: number, z: number, yaw = 0) {
  item.rotation.y = yaw; item.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(item);
  const y = parent.name === 'coffee-table' ? parent.userData.tableTop : .78;
  item.position.set(x, y - bounds.min.y, z);
  item.userData.supportSurface = { y, name: parent.name === 'coffee-table' ? 'coffee-table-top' : 'arc-desktop' };
  item.userData.walkObstacle = false;
  parent.add(item);
}

/** 双层折叠餐巾，有实体厚度、柔和折脊和错开的边角。 */
function napkin() {
  const root = new THREE.Group(); root.name = 'living-linen-napkin';
  const w = .235, d = .17, nx = 24, nz = 18;
  const positions: number[] = [], indices: number[] = [];
  const row = nx + 1, layer = row * (nz + 1);
  const height = (x: number, z: number) => .0025 +
    .0065 * Math.exp(-(((x + .018) / .027) ** 2)) * (.6 + .4 * Math.cos(z * 12)) +
    .0018 * Math.sin(z * 24 + x * 8) ** 2 +
    .015 * Math.max(0, x / w * 2) ** 4 * Math.max(0, -z / d * 2) ** 4;
  for (let side = 0; side < 2; side++) {
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = (i / nx - .5) * w, z = (j / nz - .5) * d;
      const edgeWave = .0018 * Math.sin(x * 36 + .7) * (Math.abs(z) / (d / 2)) ** 8;
      positions.push(x + (side ? .0015 * j / nz : 0), side ? height(x, z) : 0, z + edgeWave);
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = side * layer + j * row + i, b = a + 1, c = a + row, e = c + 1;
      if (side) indices.push(a, c, b, b, c, e);
      else indices.push(a, b, c, b, e, c);
    }
  }
  const border: number[] = [];
  for (let i = 0; i <= nx; i++) border.push(i);
  for (let j = 1; j <= nz; j++) border.push(j * row + nx);
  for (let i = nx - 1; i >= 0; i--) border.push(nz * row + i);
  for (let j = nz - 1; j > 0; j--) border.push(j * row);
  for (let i = 0; i < border.length; i++) {
    const a = border[i], b = border[(i + 1) % border.length];
    indices.push(a, a + layer, b, b, a + layer, b + layer);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  fitSurfaceUV(geometry, .08, .08);
  add(root, 'napkin-soft-folded-linen', geometry, textileSurface('#c9c1a7', 'linen'));
  const seams: THREE.BufferGeometry[] = [];
  for (const z of [-d / 2 + .004, d / 2 - .004]) {
    const points = Array.from({ length: 25 }, (_, i) => {
      const x = (i / 24 - .5) * (w - .008);
      return new THREE.Vector3(x, height(x, z) + .0003,
        z + .0018 * Math.sin(x * 36 + .7) * (Math.abs(z) / (d / 2)) ** 8);
    });
    seams.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, .00035, 4, false));
  }
  add(root, 'napkin-two-fine-hems', join(seams), new THREE.MeshStandardMaterial({ color: '#baa889', roughness: 1 }));
  return root;
}

function budVase() {
  const root = new THREE.Group(); root.name = 'living-winter-bud-vase';
  add(root, 'bud-vase-wheel-thrown-ceramic', vessel([[0,0],[.022,0],[.028,.003],
    [.034,.024],[.03,.048],[.015,.063],[.014,.075],[.011,.078],
    [.009,.075],[.01,.064],[.02,.045],[.021,.013],[0,.01]]), ceramicSurface('#c3c4a4', false, 'satin'));
  const leaves: THREE.BufferGeometry[] = [], red: THREE.BufferGeometry[] = [], stems: THREE.BufferGeometry[] = [];
  for (const [k, dx, dz, h] of [[0,-.022,-.013,.172],[1,.032,.01,.148],[2,.004,.03,.162]]) {
    const path = new THREE.CubicBezierCurve3(new THREE.Vector3(0,.024,0),
      new THREE.Vector3(dx * .25,.09,dz * .2), new THREE.Vector3(dx,.13,dz), new THREE.Vector3(dx,h,dz));
    stems.push(new THREE.TubeGeometry(path, 16, .0011, 5, false));
    for (let i = 0; i < 7; i++) {
      const t = .44 + i * .075, point = path.getPoint(t), side = i % 2 ? 1 : -1;
      const leaf = new THREE.SphereGeometry(1, 10, 6);
      leaf.scale(.013 - i * .0007, .0009, .005).rotateZ(side * .45).rotateY(k + i * .7)
        .translate(point.x + side * .009, point.y, point.z);
      leaves.push(leaf);
    }
    for (let i = 0; i < 2; i++) {
      const point = path.getPoint(.8 + i * .1);
      red.push(new THREE.SphereGeometry(.0035, 10, 6).translate(point.x + .004, point.y, point.z));
    }
  }
  add(root, 'bud-vase-three-connected-stems', join(stems), pencilWood);
  add(root, 'bud-vase-twenty-one-sage-leaves', join(leaves), foliage);
  add(root, 'bud-vase-six-winter-berries', join(red), berries);
  return root;
}

export function addLivingTabletopDetails(table: THREE.Group, cup: THREE.Group) {
  if (table.getObjectByName('living-drink-coaster')) return;
  const coaster = new THREE.Group(); coaster.name = 'living-drink-coaster';
  const cork = mineralSurface('#b29975').clone(); cork.name = 'tabletop-soft-cork';
  cork.roughness = .97; cork.bumpScale = .00032;
  add(coaster, 'coaster-rounded-cork', vessel([[0,0],[.084,0],[.089,.001],
    [.091,.003],[.089,COASTER_HEIGHT],[0,COASTER_HEIGHT]]), cork);
  place(table, coaster, cup.position.x, cup.position.z);
  cup.position.y = table.userData.tableTop + COASTER_HEIGHT;
  cup.userData.supportY = cup.position.y;
  cup.userData.supportSurface = { y: cup.position.y, name: 'living-drink-coaster' };
  const spoon = new THREE.Group(); spoon.name = 'living-teaspoon';
  const bowl = vessel([[0,0],[.004,0],[.008,.0008],[.009,.0028],
    [.0085,.0033],[.0076,.0015],[.0035,.0007],[0,.0007]]);
  bowl.scale(1,1,1.55);
  const handle = new THREE.CylinderGeometry(.0018,.0024,.09,8);
  handle.rotateX(Math.PI / 2).translate(0,0,.054);
  add(spoon, 'teaspoon-soft-brushed-metal', join([bowl,handle]),
    new THREE.MeshStandardMaterial({ color:'#bdb6a5',metalness:.72,roughness:.42 }));
  place(table, spoon, .425, -.345, -.32);
  place(table, napkin(), -.40, .225, -.15);
  place(table, budVase(), .025, .525, -.16);
}

function pencilPot() {
  const root = new THREE.Group(); root.name = 'desk-ceramic-pencil-pot';
  add(root, 'pencil-pot-hollow-sage-ceramic', vessel([[0,0],[.039,0],[.045,.004],
    [.046,.105],[.044,.112],[.037,.112],[.036,.105],[.035,.012],[0,.012]]),
    ceramicSurface('#c3c4a4', false, 'satin'));
  const wood: THREE.BufferGeometry[] = [], tips: THREE.BufferGeometry[] = [];
  for (const [x,z,h,tilt] of [[-.014,.005,.175,-.13],[.014,.004,.188,.09],[0,-.015,.162,.04]]) {
    const p = new THREE.CylinderGeometry(.003,.003,h,6);
    p.translate(0,h / 2,0).rotateZ(tilt).translate(x,.012,z); wood.push(p);
    const end = new THREE.Vector3(-Math.sin(tilt) * h, Math.cos(tilt) * h, 0).add(new THREE.Vector3(x,.012,z));
    tips.push(new THREE.ConeGeometry(.003,.009,6).rotateZ(tilt).translate(end.x,end.y+.004,end.z));
  }
  add(root, 'pencil-pot-three-natural-wood-pencils', join(wood), pencilWood);
  add(root, 'pencil-pot-three-graphite-points', join(tips), pencilInk);
  return root;
}

function handwrittenNote() {
  const root = new THREE.Group(); root.name = 'desk-handwritten-note';
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 192;
  const c = canvas.getContext('2d'); if (!c) throw new Error('便签生成失败');
  c.fillStyle = '#e8dec7'; c.fillRect(0,0,256,192);
  c.strokeStyle = '#cfc6b1'; c.lineWidth = 1;
  for (let y = 68; y < 174; y += 30) { c.beginPath(); c.moveTo(20,y); c.lineTo(236,y); c.stroke(); }
  c.fillStyle = '#746954'; c.font = '24px cursive'; c.fillText('慢慢来',25,60);
  c.font = '17px cursive'; c.fillText('今晚早点休息',30,118);
  c.strokeStyle = '#aa7964'; c.beginPath(); c.moveTo(192,138);
  c.bezierCurveTo(182,126,170,141,192,157); c.bezierCurveTo(214,141,202,126,192,138); c.stroke();
  const map = new THREE.CanvasTexture(canvas); map.name = 'tabletop-note-256'; map.colorSpace = THREE.SRGBColorSpace;
  const geometry = new THREE.BoxGeometry(.145,.0008,.108);
  add(root, 'note-real-paper-edge', geometry, new THREE.MeshStandardMaterial({ color:'#d3c6a8',roughness:1 }));
  const face = new THREE.PlaneGeometry(.145,.108); face.rotateX(-Math.PI / 2).translate(0,.00042,0);
  add(root, 'note-handwritten-paper', face, new THREE.MeshStandardMaterial({ map,roughness:1,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1 }));
  const clip = new THREE.CatmullRomCurve3([new THREE.Vector3(-.056,.001,-.059),
    new THREE.Vector3(-.065,.001,-.041),new THREE.Vector3(-.057,.001,-.033),
    new THREE.Vector3(-.048,.001,-.046),new THREE.Vector3(-.052,.001,-.053)]);
  add(root, 'note-small-brass-paperclip', new THREE.TubeGeometry(clip,24,.0006,5,false), brass);
  return root;
}

export function addDeskTabletopDetails(desk: THREE.Group) {
  if (desk.getObjectByName('desk-ceramic-pencil-pot')) return;
  place(desk, pencilPot(), -1.34, -.60);
  place(desk, handwrittenNote(), -.88, -.35, -.14);
}
