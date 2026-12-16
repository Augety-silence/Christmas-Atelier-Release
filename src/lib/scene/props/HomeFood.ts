import * as THREE from 'three';
import { foodVolume, foodPlate, mergeFood, tintFood, foodMesh, type FoodSection } from './HomeFoodGeometry';
import { createHomeDessertPlatter, homeFoodMicroSurface } from './DessertPlatter';

const matte = new THREE.MeshStandardMaterial({ name: 'home-food-shared-matte', color: '#ffffff',
  vertexColors: true, roughness: 0.82, bumpMap: homeFoodMicroSurface(),
  roughnessMap: homeFoodMicroSurface(), bumpScale: 0.00005 });
const glaze = new THREE.MeshStandardMaterial({ name: 'home-food-shared-ceramic', color: '#ffffff',
  vertexColors: true, roughness: 0.30, metalness: 0,
  bumpMap: homeFoodMicroSurface(), roughnessMap: homeFoodMicroSurface(), bumpScale: 0.000012 });
const sauceMaterial = new THREE.MeshStandardMaterial({ name: 'home-food-sweet-sour-glaze', color: '#ffffff',
  vertexColors: true, roughness: 0.50, metalness: 0, envMapIntensity: 0.08 });
const yolkMaterial = new THREE.MeshStandardMaterial({ name: 'home-food-fried-egg-yolks', color: '#ffffff',
  vertexColors: true, roughness: 0.31, metalness: 0, envMapIntensity: 0.25 });

/** 保留场景既有入口；茶几只展示半熟芝士与巧克力大福拼盘。 */
export function createHomeCheesecakePlate() { return createHomeDessertPlatter(); }

/** 公瑾抱蛋按已核对的糖醋荷包蛋构造：四个焦边煎蛋，薄亮糖醋汁。 */
export function createHomeSweetSourEggs() {
  const root = new THREE.Group(); root.name = 'kitchen-sweet-sour-fried-eggs'; root.userData.contactY = 0;
  foodMesh(root, 'fried-eggs-footed-serving-plate', foodPlate(0.170), glaze);
  const sauce = foodVolume([[0, 0.013], [0.122, 0.013], [0.123, 0.014], [0.12, 0.015], [0, 0.015]],
    point => new THREE.Color('#762813').lerp(new THREE.Color('#441b0b'), 0.10 + (1 + Math.sin(point.angle * 7)) * 0.08));
  foodMesh(root, 'fried-eggs-thin-sweet-sour-sauce', sauce, sauceMaterial);
  const whites: THREE.BufferGeometry[] = [], yolks: THREE.BufferGeometry[] = [], garnish: THREE.BufferGeometry[] = [];
  const centers = [[-0.049, -0.050], [0.053, -0.046], [-0.044, 0.055], [0.055, 0.055]];
  const eggShapes = [[1.12, 0.88], [0.90, 1.08], [1.03, 0.93], [0.91, 1.05]];
  const eggYaw = [-0.18, 0.27, 0.11, -0.29];
  const outlines = [
    [[0, 1.10], [1.12, 0.92], [2.85, 1.03], [4.60, 0.88]],
    [[0, 0.90], [0.92, 1.12], [2.63, 0.97], [3.69, 0.87], [5.44, 1.05]],
    [[0, 1.10], [1.71, 0.89], [3.13, 1.08], [5.27, 0.93]],
    [[0, 0.90], [1.40, 1.11], [2.24, 0.94], [4.10, 1.09], [5.76, 0.88]],
  ];
  const crispCorrugation = (angle: number, seed: number) => {
    let lift = 0;
    for (const [center, spread] of [[0.55 + seed * 0.61, 0.14], [3.22 + seed * 0.37, 0.19]]) {
      const delta = Math.atan2(Math.sin(angle - center), Math.cos(angle - center));
      lift += Math.exp(-((delta / spread) ** 2)) *
        (0.006 * Math.sin(delta * 57 + seed) - 0.003 * Math.cos(delta * 39));
    }
    return lift;
  };
  const edgeRadius = (angle: number, seed: number) => {
    const knots = [...outlines[seed], [Math.PI * 2, outlines[seed][0][1]]];
    let segment = 0;
    while (segment < knots.length - 2 && angle > knots[segment + 1][0]) segment++;
    const [a, first] = knots[segment], [b, second] = knots[segment + 1];
    const mix = (1 - Math.cos((angle - a) / (b - a) * Math.PI)) / 2;
    return 0.040 * (first + (second - first) * mix + crispCorrugation(angle, seed));
  };
  for (let i = 0; i < centers.length; i++) {
    const [x, z] = centers[i];
    const profile: FoodSection[] = [[0, 0], [0.032, 0], [0.043, 0.0006], [0.043, 0.0018],
      [0.041, 0.003], [0.036, 0.004], [0.028, 0.005], [0.02, 0.006], [0, 0.006]];
    const white = foodVolume(profile, point => {
      const edge = Math.max(0, Math.min(1, (point.radius / 0.043 - 0.86) / 0.14));
      const toasted = new THREE.Color('#f3e4c7').lerp(new THREE.Color('#92531e'), edge ** 1.7 * 0.90);
      return toasted.lerp(new THREE.Color('#814119'), Math.max(0, Math.sin(point.angle * 13 + i)) * edge * 0.15);
    }, point => {
      const radial = edgeRadius(point.angle, i) / 0.043;
      point.x *= radial * eggShapes[i][0]; point.z *= radial * eggShapes[i][1];
      const x = point.x, z = point.z, yaw = eggYaw[i];
      point.x = x * Math.cos(yaw) + z * Math.sin(yaw); point.z = -x * Math.sin(yaw) + z * Math.cos(yaw);
      if (point.row > 2) point.y += crispCorrugation(point.angle, i) * 0.025 * (point.radius / 0.043) ** 6;
    }, 0, Math.PI * 2, 56).translate(x, 0.015, z); whites.push(white);
    const whiteSurface = new THREE.Mesh(white, matte);
    whiteSurface.updateMatrixWorld(true);
    const yolkX = x + [-0.004, 0.004, -0.003, 0.002][i], yolkZ = z + [0.004, -0.002, 0.003, -0.004][i];
    const yolk = foodVolume([[0, 0], [0.018, 0], [0.022, 0.0016], [0.021, 0.004],
      [0.017, 0.0078], [0.010, 0.0099], [0, 0.011]],
    point => new THREE.Color('#e99820').lerp(new THREE.Color('#f6c44d'), point.y / 0.011 * 0.45),
    point => {
      point.x *= [0.98, 1.05, 1.00, 0.97][i]; point.z *= [1.04, 0.96, 1.04, 0.99][i];
      point.y *= [1.00, 0.94, 1.06, 0.98][i];
      if (point.row > 1) return;
      const hits = new THREE.Raycaster(new THREE.Vector3(yolkX + point.x, 0.10, yolkZ + point.z),
        new THREE.Vector3(0, -1, 0)).intersectObject(whiteSurface, false);
      if (!hits.length) throw new Error('蛋黄底面缺少真实煎蛋承托');
      point.y = hits[0].point.y - 0.021 + 0.00008;
    }, 0, Math.PI * 2, 48).translate(yolkX, 0.021, yolkZ); yolks.push(yolk);
    // 真实蒜片与葱圈散在汁面露出的间隙，不逐粒增加网格。
    const angle = i * Math.PI / 2, garlic = tintFood(new THREE.SphereGeometry(1, 12, 8), '#ead39b');
    garlic.scale(0.007, 0.0014, 0.0035).rotateY(angle).translate(Math.sin(angle) * 0.110, 0.0164, Math.cos(angle) * 0.110);
    garnish.push(garlic);
    const scallion = tintFood(new THREE.TorusGeometry(0.003, 0.001, 6, 14), '#567938');
    scallion.rotateX(-Math.PI / 2).translate(Math.sin(angle + 0.10) * 0.105, 0.016, Math.cos(angle + 0.10) * 0.105);
    garnish.push(scallion);
  }
  foodMesh(root, 'fried-eggs-four-batched-crisp-whites', mergeFood(whites), matte);
  foodMesh(root, 'fried-eggs-four-batched-domed-yolks', mergeFood(yolks), yolkMaterial);
  for (let i = 0; i < 28; i++) {
    const angle = i * 2.399963, radius = 0.091 + i % 4 * 0.007;
    const sesame = tintFood(new THREE.SphereGeometry(1, 8, 6), i % 4 ? '#d9c38e' : '#543828');
    const x = Math.sin(angle) * radius, z = Math.cos(angle) * radius;
    const supports = whites.flatMap(geometry => {
      const mesh = new THREE.Mesh(geometry, matte); mesh.updateMatrixWorld(true);
      return new THREE.Raycaster(new THREE.Vector3(x, 0.10, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh, false);
    });
    const surfaceY = supports.length ? Math.max(...supports.map(hit => hit.point.y)) : 0.015;
    sesame.scale(0.0014, 0.00045, 0.00065).rotateY(angle)
      .translate(x, surfaceY + 0.00045, z); garnish.push(sesame);
  }
  foodMesh(root, 'fried-eggs-batched-garlic-scallion-and-sesame', mergeFood(garnish), matte);
  root.userData.food = { eggCount: 4, centers, plateRadius: 0.170, sauceBottom: 0.013,
    sauceTop: 0.015, whiteBottom: 0.015, whiteCenterTop: 0.021, yolkBottom: 0.021,
    garlicCount: 4, scallionCount: 4, sesameCount: 28 };
  return root;
}

/** 场景已创建后接入，保留茶几、台面及原照明；重复调用不重造物件。 */
export function addHomeFood(root: THREE.Group) {
  const kitchen = root.getObjectByName('sage-oak-family-kitchen');
  if (kitchen && !kitchen.getObjectByName('kitchen-sweet-sour-fried-eggs')) {
    const chopping = kitchen.getObjectByName('kitchen-oak-chopping-board');
    if (chopping) chopping.position.x -= 0.28;
    const dish = createHomeSweetSourEggs(); dish.position.set(-0.62, 0.910, 0.065);
    dish.userData.supportY = 0.910; dish.userData.supportName = 'kitchen-real-stone-worktop'; kitchen.add(dish);
  }
}
