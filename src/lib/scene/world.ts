import * as THREE from 'three';
import { GiftBoxes } from './GiftBoxes';
import { createNightLighting } from './NightLighting';
import { createLandscape } from './landscape';
import { createCandle } from './props/Candle';
import { applyNeighbourApproachSnow } from './exterior/NeighbourApproachSnow';
import { refineMountainMassif } from './exterior/MountainMassif';
import { refineMountainRockRelief } from './exterior/MountainRockRelief';
import { refineMountainRavines } from './exterior/MountainRavines';

function lantern(name: string) {
  const root = new THREE.Group();
  root.name = name;
  const metal = new THREE.MeshStandardMaterial({
    color: '#695740',
    metalness: 0.8,
    roughness: 0.35,
  });
  const floor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.24, 0.08, 4),
    metal,
  );
  floor.rotation.y = Math.PI / 4;
  root.add(floor);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.33, 0.2, 4), metal);
  roof.position.y = 0.62;
  roof.rotation.y = Math.PI / 4;
  root.add(roof);
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.49, 0.3),
    new THREE.MeshPhysicalMaterial({
      color: '#ffeac2',
      transparent: true,
      opacity: 0.18,
      roughness: 0.08,
      metalness: 0.1,
    }),
  );
  glass.position.y = 0.29;
  root.add(glass);
  for (const x of [-0.16, 0.16])
    for (const z of [-0.16, 0.16]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.52, 32),
        metal,
      );
      post.position.set(x, 0.3, z);
      root.add(post);
    }
  const candle = createCandle({ name: 'lantern-candle' });
  candle.root.position.y = 0.04;
  candle.root.scale.setScalar(1.5);
  root.add(candle.root);
  const light = new THREE.PointLight('#ffd898', 1.35, 2.8, 2);
  light.name = `${name}-warm-light`;
  light.castShadow = false;
  light.position.y = 0.4;
  root.add(light);
  return { root, candle, light };
}

export function createWorld() {
  const world = createLandscape();
  const neighbourTrail = world.root.getObjectByName('neighbour-snow-footpath') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  const creekTrail = world.root.getObjectByName('exploration-two-bank-walking-trails') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  applyNeighbourApproachSnow(neighbourTrail, creekTrail);
  const mountains = world.root.getObjectByName('winter-layered-mountain-ridges');
  if (!mountains || mountains.children.length !== 3) throw new Error('扩展世界需要原三层山体');
  mountains.children.forEach((object, layer) => {
    if (!(object instanceof THREE.Mesh)) throw new Error('扩展山体需要原实体网格');
    refineMountainRavines(refineMountainRockRelief(refineMountainMassif(object.geometry, layer), layer), layer);
  });
  const gifts = new GiftBoxes();
  world.root.add(gifts.root);
  const left = lantern('left-lantern');
  left.root.position.set(-3.8, -0.04, 1.1);
  const right = lantern('right-lantern');
  right.root.position.set(3.8, -0.04, 1.1);
  world.root.add(left.root, right.root);
  const terrain = world.root.children.find(
    object =>
      object instanceof THREE.Mesh &&
      object.geometry instanceof THREE.PlaneGeometry &&
      object.geometry.parameters.width === 180,
  ) as THREE.Mesh<THREE.PlaneGeometry> | undefined;
  if (!terrain) throw new Error('夜景光池需要实际雪地网格');
  world.chalet.light.intensity = 4.8;
  world.chalet.light.castShadow = false;
  const nightLighting = createNightLighting({
    terrain,
    chalet: world.chalet.root,
    lanterns: [left.root, right.root],
    gifts: gifts.root,
  });
  nightLighting.root.userData.cameraObstacle = false;
  world.root.add(nightLighting.root);
  let last = 0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const seek = (elapsed: number) => {
    world.update(elapsed);
    left.candle.update(elapsed, reduced.matches);
    right.candle.update(elapsed, reduced.matches);
  };
  return {
    ...world,
    gifts,
    nightLighting,
    /** 摄影时间定位不推进礼盒的用户操作状态。 */
    seek(elapsed: number) {
      seek(elapsed);
      last = elapsed;
    },
    update(elapsed: number) {
      seek(elapsed);
      gifts.update(last ? Math.max(0, elapsed - last) : 0.016, reduced.matches);
      last = elapsed;
    },
  };
}
