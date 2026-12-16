import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { fitSurfaceUV } from './materials';
import { createBook } from './props/Book';
import { createHomeCheesecakePlate } from './props/HomeFood';
import { createFlowerVase } from './props/FlowerVase';
import { createPottedPlant } from './props/PottedPlant';
import { createWallClock } from './props/WallClock';
import { createModernSideboard } from './home/ImportedFurniture';

/** 有支撑、有厚度的小陈列；重复细件共享几何与材质。 */
export function addCabinDecor(
  root: THREE.Group,
  wood: THREE.Material,
  brass: THREE.Material,
  cream: THREE.Material,
  loadAssets = true,
) {
  const box = (
    parent: THREE.Group,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material = wood,
  ) => {
    const geometry = new RoundedBoxGeometry(w, h, d, 3, Math.min(0.009, h / 4, d/4));
    fitSurfaceUV(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const snacks = createHomeCheesecakePlate();
  snacks.position.set(-0.25, 0.67, 0.30);
  root.add(snacks);
  // 窄边柜保留相册与陶瓶，留出收藏的呼吸空间。
  const sideboard = createModernSideboard(loadAssets);
  sideboard.position.set(2.4, 0, -4.05);
  root.add(sideboard);
  sideboard.updateMatrixWorld(true);
  const top = new THREE.Box3().setFromObject(sideboard.getObjectByName('imported-furniture-model')!, true).max.y;
  const album = createBook({
    width: 0.045,
    height: 0.42,
    depth: 0.3,
    color: '#5e7564',
  });
  album.name = 'sideboard-album';
  album.rotation.set(0, -0.12, -Math.PI / 2);
  album.position.set(-0.71, top + .0225, 0);
  sideboard.add(album);
  const vase = createFlowerVase();
  vase.position.set(.86, top, 0);
  sideboard.add(vase);
  // 盆栽放在窗边地面，叶片有茎和盆沿。
  const plant = createPottedPlant();
  plant.position.set(-5.32, 0.033, -0.3);
  root.add(plant);
  // 侧墙横木条的内沿为 x=5.8625；钟背留 2 毫米净空，避免横条穿过盘面。
  // 隐藏挂座连接钟背与墙面 x=5.92，让墙钟有真实支撑。
  const clockMount = new THREE.Mesh(
    new THREE.BoxGeometry(0.0595, 0.06, 0.1),
    brass,
  );
  clockMount.name = 'wall-clock-mount';
  clockMount.position.set(5.89025, 2.68, 0.8);
  clockMount.castShadow = clockMount.receiveShadow = true;
  root.add(clockMount);
  const clock = createWallClock();
  clock.position.set(5.8605, 2.68, 0.8);
  clock.rotation.y = -Math.PI / 2;
  root.add(clock);
  return { readyPromise: sideboard.ready };
}
