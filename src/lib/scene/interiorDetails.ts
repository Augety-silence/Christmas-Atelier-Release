import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { fitSurfaceUV } from './materials';
import { createBookshelfBook } from './props/BookshelfBook';
import { createEntrySconce } from './props/EntrySconce';
import { createEntryAccessories } from './props/EntryAccessories';
import { createCushion } from './props/Textiles';
import { addBookshelfPinecones } from './home/BookshelfPinecones';

export function addInteriorDetails(
  root: THREE.Group,
  wood: THREE.Material,
  pale: THREE.Material,
  trim: THREE.Material,
  brass: THREE.Material,
  cream: THREE.Material,
  fabric: THREE.Material,
) {
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m = wood,
    rounded = false,
  ) => {
    const geometry = rounded
      ? new RoundedBoxGeometry(w,h,d,3,Math.min(.01,w/5,h/5,d/5))
      : new THREE.BoxGeometry(w,h,d);
    if(m instanceof THREE.MeshStandardMaterial && m.map) fitSurfaceUV(geometry);
    const mesh = new THREE.Mesh(geometry,m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  // 扩大后的墙顶与角柱连接地板、壁板和梁，地下门洞保持畅通。
  for (const x of [-5.87, 5.87]) {
    box(0.11, 0.14, 10.0, x, 3.5, 0.46, trim);
    for (const z of [-4.42, 5.35]) box(0.16, 3.4, 0.16, x, 1.8, z, trim);
    for (let row = 0; row < 14; row++) {
      const y = 0.3 + row * 0.23;
      if (x < 0 && y > .96 && y < 3.04) {
        // 木板收口止于窗框，不穿过玻璃与冬夜窗景。
        box(0.015, 0.014, 3.355, x, y, -2.8125, trim).name = 'window-side-wall-seam-back';
        box(0.015, 0.014, 3.975, x, y, 3.4225, trim).name = 'window-side-wall-seam-front';
      }
      else if (x < 0 || y > 2.5) box(0.015, 0.014, 9.9, x, y, 0.46, trim);
      else {
        box(0.015, 0.014, 6.69, x, y, -1.005, trim);
        box(0.015, 0.014, 1.69, x, y, 4.505, trim);
      }
    }
  }
  box(11.72, 0.13, 0.13, 0, 3.48, -4.45, trim);
  for (const x of [-3.37, 3.37]) box(5.34, 0.18, 0.12, x, 0.12, 5.39, trim);
  // 五件帽子与围巾复用原玄关位置，薄壳与垂褶来自静态模型。
  root.add(createEntryAccessories(pale, brass));
  root.add(createEntrySconce(brass, cream));
  const benchSeat = box(1.25, 0.11, 0.43, 2.6, 0.5, 5.03, pale, true);
  benchSeat.name = 'entry-oak-bench-seat';
  benchSeat.userData.walkObstacle = true;
  const benchCushion = createCushion({ width: 1.17, height: .095, depth: .39,
    color: '#cfbea4', orientation: 'horizontal', materialStyle: 'wool',
    softness: .82, indentationMeters: .006, creasePhase: .41 });
  benchCushion.name = 'entry-oatmeal-bench-cushion';
  const cushionBottom = new THREE.Box3().setFromObject(benchCushion, true).min.y;
  benchCushion.position.set(2.6, .555 - cushionBottom, 5.03);
  benchCushion.userData.supportSurface = { name: benchSeat.name, y: .555 };
  root.add(benchCushion);
  box(1.18, 0.07, 0.4, 2.6, 0.15, 5.03, wood, true);
  for (const x of [2.1, 3.1]) box(0.07, 0.45, 0.35, x, 0.28, 5.03, trim);
  box(1.2, 0.016, 0.7, 0, 0.06, 4.95, fabric);
  // 书柜沿左墙摆放，柜背朝墙，开放正面朝客厅；书籍也归属同一局部坐标。
  const bookshelf = new THREE.Group();
  bookshelf.name = 'bookshelf';
  bookshelf.userData.walkObstacle = true;
  bookshelf.userData.frontAxis = '+x';
  bookshelf.position.set(-5.69, 0.033, -3.15);
  bookshelf.rotation.y = Math.PI / 2;
  root.add(bookshelf);
  const shelfBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    name: string,
  ) => {
    const mesh = new THREE.Mesh(fitSurfaceUV(new RoundedBoxGeometry(w,h,d,3,Math.min(.004,w/4,h/4,d/4))), material);
    mesh.position.set(x, y, z);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    bookshelf.add(mesh);
    return mesh;
  };
  shelfBox(1, 2.04, 0.045, 0, 1.02, -0.1875, trim, 'shelf-back');
  for (const x of [-0.4725, 0.4725])
    shelfBox(0.055, 2.04, 0.36, x, 1.02, 0, wood, 'shelf-side');
  for (const y of [0.04, 0.52, 1.0, 1.48, 2.0])
    shelfBox(0.91, 0.08, 0.36, 0, y, 0, pale, 'shelf-board');
  for (let row = 0; row < 4; row++) {
    const support = [0.08, 0.56, 1.04, 1.52][row];
    let cursor = -0.27;
    for (let i = 0; i < 7; i++) {
      const book = createBookshelfBook(row * 7 + i, {
        height: 0.28 + (i % 3) * 0.03,
        depth: 0.23,
      });
      const width = book.userData.dimensions.width;
      book.position.set(cursor + width / 2, support, 0.025 + ((row + i) % 3) * 0.003);
      cursor += width + 0.008 + (i === 3 ? 0.08 : 0);
      book.name = 'shelf-book';
      book.userData.supportY = support;
      bookshelf.add(book);
    }
  }
  addBookshelfPinecones(bookshelf, trim, cream);
  // 壁炉工具架、炭铲和储柴篮落地。
  box(0.24, 0.06, 0.29, -1.1, 0.13, -3.25, trim);
  box(0.025, 0.78, 0.025, -1.1, 0.54, -3.25, brass);
  box(0.3, 0.025, 0.025, -1.1, 0.93, -3.25, brass);
  for (const x of [-1.21, -1.1, -0.99]) {
    box(0.014, 0.65, 0.014, x, 0.53, -3.23, brass);
    box(0.05, 0.07, 0.025, x, 0.18, -3.23, trim);
  }
  box(0.6, 0.26, 0.37, -3.3, 0.19, -2.8, pale);
  for (let i = 0; i < 6; i++)
    box(0.58, 0.023, 0.023, -3.3, 0.1 + i * 0.04, -2.6, trim);
}
