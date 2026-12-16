import * as THREE from 'three';

const sources = [
  new URL('../../../assets/materials/home/oak-floor-color.webp', import.meta.url).href,
  new URL('../../../assets/materials/home/oak-floor-normal.webp', import.meta.url).href,
  new URL('../../../assets/materials/home/oak-floor-roughness.webp', import.meta.url).href,
];

/** Poly Haven 的实拍橡木贴图按 1.2 米重复，全部随网站打包。 */
export function createModernOakFloor(loadAssets: boolean) {
  let disposed = false;
  const textures = loadAssets ? sources.map((_, index) => {
    const texture = new THREE.Texture();
    texture.name = ['oak-floor-color', 'oak-floor-normal', 'oak-floor-roughness'][index];
    texture.colorSpace = index === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
  }) : [];
  const material = new THREE.MeshStandardMaterial({
    name: 'honey-oak-floor', color: loadAssets ? '#ffffff' : '#bd9b76',
    map: textures[0] ?? null, normalMap: textures[1] ?? null,
    normalScale: new THREE.Vector2(.16, .16), roughnessMap: textures[2] ?? null,
    roughness: .96, metalness: 0, envMapIntensity: .2,
  });
  material.addEventListener('dispose', () => { disposed = true; });
  const ready = Promise.all(textures.map((texture, index) =>
    new THREE.ImageLoader().loadAsync(sources[index]).then(image => {
      if (disposed) return;
      texture.image = image;
      texture.needsUpdate = true;
    }),
  ));
  return { material, ready };
}
