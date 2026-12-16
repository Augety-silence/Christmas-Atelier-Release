import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { batchStaticParts } from './CozyDetails';

const POSTER_URLS = [
  new URL('../../../assets/bedroom/poster-01.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-02.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-03.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-04.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-05.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-06.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-07.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-08.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-09.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-10.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-11.jpg', import.meta.url).href,
  new URL('../../../assets/bedroom/poster-12.jpg', import.meta.url).href,
];
export const POSTER_SECONDS = 8;
export const POSTER_FADE_SECONDS = 1.2;
const FADE_FPS = 12;
export interface PosterFrame {
  index: number;
  nextIndex: number;
  blend: number;
  paintKey: string;
}

/** 绝对时间求帧，慢帧和重新进入地下室都不会累积轮播延迟。 */
export function posterFrameAt(
  time: number,
  count = POSTER_URLS.length,
): PosterFrame {
  const total = Math.max(1, Math.floor(count));
  const clock = Number.isFinite(time) ? Math.max(0, time) : 0;
  const phase = clock % (POSTER_SECONDS * total);
  const index = Math.floor(phase / POSTER_SECONDS);
  const within = phase - index * POSTER_SECONDS;
  const blend =
    total > 1
      ? THREE.MathUtils.clamp(
          (within - POSTER_SECONDS + POSTER_FADE_SECONDS) / POSTER_FADE_SECONDS,
          0,
          1,
        )
      : 0;
  const bucket = Math.floor(blend * POSTER_FADE_SECONDS * FADE_FPS + 1e-8);
  return {
    index,
    nextIndex: (index + 1) % total,
    blend,
    paintKey: `${index}:${bucket}`,
  };
}

export function posterFrameNeedsPaint(
  previous: PosterFrame | null,
  next: PosterFrame,
) {
  return previous?.paintKey !== next.paintKey;
}

const WIDTH = 4.8;
const HEIGHT = (WIDTH * 9) / 16;
const IMAGE_CENTER = new THREE.Vector3(-3.75, 2.65, 5.949);
const SUPPORT_Y = 0.643;

/** 朱迪与尼克同框的横版画面完整铺满，全部复用一张CanvasTexture。 */
export function createPosterProjectionTexture(
  makeImage: () => HTMLImageElement = () => document.createElement('img'),
) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 576;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // 画面已预合成柔化；交叉淡化上传只更新基础层，避免每次重建整套 mipmap。
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const images: (HTMLCanvasElement | undefined)[] = Array(POSTER_URLS.length);
  const pendingImages: HTMLImageElement[] = [];
  const loaded: { canvas: HTMLCanvasElement; sourceIndex: number }[] = [];
  const errors = Array<boolean>(POSTER_URLS.length).fill(false);
  texture.userData.posterSources = POSTER_URLS;
  texture.userData.errorCount = 0;
  const rebuildLoaded = () => {
    loaded.length = 0;
    images.forEach((cached, sourceIndex) => {
      if (cached) loaded.push({ canvas: cached, sourceIndex });
    });
    texture.userData.loadedCount = loaded.length;
    texture.userData.errorCount = errors.filter(Boolean).length;
  };
  let time = 0;
  let reducedMotion = false;
  let previous: PosterFrame | null = null;
  let revision = 0;
  let paintedRevision = -1;
  let uploads = 0;
  let disposed = false;
  // 场景统一释放纹理时，晚到的图片回调不得重新上传或保留合成画布。
  texture.addEventListener('dispose', () => {
    if (disposed) return;
    disposed = true;
    pendingImages.forEach(image => {
      image.onload = null;
      image.onerror = null;
    });
    pendingImages.length = 0;
    images.fill(undefined);
    loaded.length = 0;
  });
  // 横版画面载入时预合成轻微柔化，淡化期间只混合两个缓存画布。
  const prepareLayer = (image: HTMLImageElement) => {
    const cached = document.createElement('canvas');
    cached.width = canvas.width;
    cached.height = canvas.height;
    const draw = cached.getContext('2d')!;
    draw.fillStyle = '#817d6b';
    draw.fillRect(0, 0, cached.width, cached.height);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) throw new Error('投影图片尺寸无效');
    const cover = Math.max(canvas.width / width, canvas.height / height);
    draw.filter = 'blur(1.3px) saturate(.82)';
    draw.drawImage(
      image,
      (canvas.width - width * cover) / 2,
      (canvas.height - height * cover) / 2,
      width * cover,
      height * cover,
    );
    draw.filter = 'none';
    draw.fillStyle = 'rgba(230,218,182,.08)';
    draw.fillRect(0, 0, cached.width, cached.height);
    return cached;
  };
  const paint = (force = false) => {
    if (disposed) return;
    const frame = posterFrameAt(time, loaded.length);
    if (reducedMotion) {
      // 保留每八秒的绝对时间换图；减少动态时呈现当前整张海报，不交叉淡化。
      frame.blend = 0;
      frame.paintKey = `${frame.index}:still`;
    }
    if (
      !force &&
      paintedRevision === revision &&
      !posterFrameNeedsPaint(previous, frame)
    )
      return;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#817d6b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (loaded.length) {
      ctx.drawImage(loaded[frame.index].canvas, 0, 0);
      if (frame.blend > 0) {
        ctx.globalAlpha = frame.blend;
        ctx.drawImage(loaded[frame.nextIndex].canvas, 0, 0);
        ctx.globalAlpha = 1;
      }
    }
    texture.needsUpdate = true;
    previous = frame;
    paintedRevision = revision;
    uploads++;
    texture.userData.posterCount = loaded.length;
    texture.userData.loadedCount = loaded.length;
    texture.userData.currentIndex = loaded[frame.index]?.sourceIndex ?? 0;
    texture.userData.nextIndex = loaded[frame.nextIndex]?.sourceIndex ?? 0;
    texture.userData.blend = frame.blend;
    texture.userData.posterIndex = frame.index;
    texture.userData.posterBlend = frame.blend;
    texture.userData.uploads = uploads;
  };
  paint(true);
  POSTER_URLS.forEach((url, index) => {
    const image = makeImage();
    pendingImages.push(image);
    const fail = () => {
      if (disposed) return;
      // 未载入的海报不进入播放列表，其它已载入海报继续循环。
      const wasLoaded = !!images[index];
      images[index] = undefined;
      errors[index] = true;
      rebuildLoaded();
      if (wasLoaded) {
        revision++;
        paint(true);
      }
    };
    image.onload = () => {
      if (disposed || images[index]) return;
      try {
        images[index] = prepareLayer(image);
        errors[index] = false;
        rebuildLoaded();
        revision++;
        paint(true);
      } catch {
        // 解码或预合成失败同样跳过，避免中断整间木屋的渲染。
        fail();
      }
    };
    image.onerror = fail;
    image.src = url;
  });
  return {
    texture,
    update(clock: number, reduced = false) {
      if (disposed) return;
      time = clock;
      reducedMotion = reduced;
      paint();
    },
  };
}

/** 床边真实机身与脚架；碰撞只由支撑柜承担，光束不扩大占地。 */
export function createBedroomProjection(supportSurfaceY = SUPPORT_Y) {
  const projector = new THREE.Group();
  projector.name = 'bedroom-projector';
  projector.position.set(-1.9, supportSurfaceY, -4.09);
  projector.rotation.y = Math.atan2(
    IMAGE_CENTER.x - projector.position.x,
    IMAGE_CENTER.z - projector.position.z,
  );
  projector.userData.supportSurfaceY = supportSurfaceY;
  projector.userData.posterSources = POSTER_URLS;
  const cream = new THREE.MeshStandardMaterial({
    color: '#ddd8ca',
    roughness: 0.56,
  });
  const black = new THREE.MeshStandardMaterial({
    color: '#24282a',
    roughness: 0.58,
  });
  const metal = new THREE.MeshStandardMaterial({
    color: '#8c8b82',
    metalness: 0.65,
    roughness: 0.35,
  });
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(
      new RoundedBoxGeometry(w, h, d, 5, Math.min(0.016, h / 3)),
      mat,
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    projector.add(mesh);
    return mesh;
  };
  box(0.3, 0.025, 0.22, 0, 0.0125, -0.12, metal);
  box(0.06, 0.4, 0.075, 0, 0.225, -0.12, metal);
  box(0.3, 0.045, 0.21, 0, 0.4475, -0.13, black);
  box(0.36, 0.18, 0.28, 0, 0.545, -0.135, cream);
  box(0.32, 0.013, 0.25, 0, 0.6415, -0.135, cream);
  box(0.048, 0.008, 0.023, 0.075, 0.652, -0.1, black);
  // 独立格栅实例，深色槽缝与机壳表面有实际间距。
  const grille = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.003, 0.08, 0.17),
    black,
    12,
  );
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < 12; i++) {
    // 槽缝沿机身侧面排列，纵向高度保持一致。
    matrix.makeTranslation(0.182, 0.545, -0.235 + i * 0.018);
    matrix.scale(new THREE.Vector3(1, 1, 0.07));
    grille.setMatrixAt(i, matrix);
  }
  grille.name = 'projector-ventilation-grille';
  projector.add(grille);
  const optics = new THREE.Group();
  optics.name = 'projector-optical-axis';
  optics.position.set(-0.065, 0.55, 0.01);
  projector.add(optics);
  projector.updateWorldMatrix(true, true);
  const lensCenter = optics.getWorldPosition(new THREE.Vector3());
  const axis = IMAGE_CENTER.clone().sub(lensCenter).normalize();
  const localAxis = axis
    .clone()
    .applyQuaternion(projector.quaternion.clone().invert());
  optics.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), localAxis);
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.046, 0.051, 0.045, 64),
    black,
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = 0.003;
  optics.add(barrel);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.038, 0.0045, 8, 64),
    metal,
  );
  rim.position.z = 0.028;
  optics.add(rim);
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(0.034, 64),
    new THREE.MeshStandardMaterial({
      color: '#aecbcd',
      metalness: 0.3,
      roughness: 0.12,
      emissive: '#bddce1',
      emissiveIntensity: 0.95,
    }),
  );
  glass.name = 'projector-visible-lens';
  glass.position.z = 0.029;
  optics.add(glass);
  const indicator = new THREE.Mesh(
    new THREE.SphereGeometry(0.004, 12, 8),
    new THREE.MeshBasicMaterial({ color: '#cbdcb0' }),
  );
  indicator.position.set(0.085, 0.656, -0.1);
  projector.add(indicator);
  batchStaticParts(projector);
  projector.updateWorldMatrix(true, true);
  const beamOrigin = glass.getWorldPosition(new THREE.Vector3());

  // 用户指定的楼梯门旁南墙，画面前置11mm，不新增墙板。
  const screenGroup = new THREE.Group();
  screenGroup.name = 'bedroom-projection-on-original-wall';
  screenGroup.position.copy(IMAGE_CENTER);
  const projectionTexture = createPosterProjectionTexture();
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(WIDTH, HEIGHT),
    new THREE.MeshBasicMaterial({
      map: projectionTexture.texture,
      color: '#c5c3b5',
      toneMapped: false,
    }),
  );
  screen.name = 'bedroom-zootopia-projection';
  screen.rotation.y = Math.PI;
  screen.userData.posterSources = POSTER_URLS;
  screenGroup.add(screen);
  const bounce = new THREE.PointLight('#c4d4c7', 0.32, 3.6, 2);
  bounce.name = 'bedroom-projection-bounce';
  bounce.position.set(0, 0, -0.2);
  screenGroup.add(bounce);

  // 仅四个侧面；顶点从真实透镜到画面边缘，不延伸穿过墙体。
  const corners = [
    new THREE.Vector3(
      IMAGE_CENTER.x - WIDTH / 2,
      IMAGE_CENTER.y - HEIGHT / 2,
      IMAGE_CENTER.z,
    ),
    new THREE.Vector3(
      IMAGE_CENTER.x + WIDTH / 2,
      IMAGE_CENTER.y - HEIGHT / 2,
      IMAGE_CENTER.z,
    ),
    new THREE.Vector3(
      IMAGE_CENTER.x + WIDTH / 2,
      IMAGE_CENTER.y + HEIGHT / 2,
      IMAGE_CENTER.z,
    ),
    new THREE.Vector3(
      IMAGE_CENTER.x - WIDTH / 2,
      IMAGE_CENTER.y + HEIGHT / 2,
      IMAGE_CENTER.z,
    ),
  ];
  const vertices: number[] = [];
  const beamUvs: number[] = [];
  for (let i = 0; i < 4; i++) {
    beamUvs.push(0.5, 0, 0, 1, 1, 1);
    vertices.push(
      ...beamOrigin.toArray(),
      ...corners[i].toArray(),
      ...corners[(i + 1) % 4].toArray(),
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(beamUvs, 2));
  const beam = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: {
        beamColor: { value: new THREE.Color('#c2d1ce') },
        strength: { value: 0.006 },
      },
      vertexShader: `
        varying vec2 beamUv;
        void main() {
          beamUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 beamUv;
        uniform vec3 beamColor;
        uniform float strength;
        void main() {
          float sides = smoothstep(0.0, 0.28, beamUv.x)
                      * smoothstep(0.0, 0.28, 1.0 - beamUv.x);
          float lengthFade = smoothstep(0.02, 0.18, beamUv.y)
                           * (1.0 - smoothstep(0.55, 1.0, beamUv.y));
          gl_FragColor = vec4(beamColor, strength * sides * lengthFade);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  beam.name = 'bedroom-projection-beam';
  beam.userData.raycastIgnore = true;
  beam.userData.cameraObstacle = false;
  beam.raycast = () => {};
  beam.userData.origin = beamOrigin;
  beam.userData.corners = corners;
  beam.renderOrder = 2;
  return {
    projector,
    screenGroup,
    beam,
    screen,
    update: projectionTexture.update,
  };
}
