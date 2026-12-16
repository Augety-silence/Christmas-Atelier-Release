import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const EXAM_EGG_ID = 'cet6-june-2026';
export const COMPUTER_EGG_ID = 'study-computer';
export type DeskContentKind = 'papers' | 'computer';
export function createExamTextures() {
  const page = document.createElement('canvas');
  page.width = 906;
  page.height = 1103;
  const display = document.createElement('canvas');
  display.width = 1536;
  display.height = 864;
  const laptopDisplay = document.createElement('canvas');
  laptopDisplay.width = 1280;
  laptopDisplay.height = 800;
  const paper = new THREE.CanvasTexture(page);
  const screen = new THREE.CanvasTexture(display);
  const laptopScreen = new THREE.CanvasTexture(laptopDisplay);
  for (const texture of [paper, screen, laptopScreen]) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
  }
  const draw = (image?: HTMLImageElement) => {
    const ctx = page.getContext('2d')!;
    ctx.fillStyle = '#f3e9d3';
    ctx.fillRect(0, 0, page.width, page.height);
    if (image) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(image, 0, 0, page.width, page.height);
      ctx.globalCompositeOperation = 'source-over';
    } else {
      ctx.fillStyle = '#332c22';
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px Georgia, serif';
      ctx.fillText('六级 · 真题卷第2套 · 2026年6月', 453, 64);
      ctx.textAlign = 'left';
      ctx.font = 'bold 27px Georgia, serif';
      ctx.fillText('Part I                         Writing', 55, 126);
      ctx.font = '21px Georgia, serif';
      ctx.fillText('In an era of rapid social development,', 55, 168);
      ctx.fillText('it is vitally important to enhance young', 55, 203);
      ctx.fillText('people’s sense of responsibility.', 55, 238);
    }
    paper.needsUpdate = true;
  };
  const drawDesktop = (image?: HTMLImageElement) => {
    for (const canvas of [display, laptopDisplay]) {
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#252a2b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (image) {
        const scale = Math.min(
          canvas.width / image.naturalWidth,
          canvas.height / image.naturalHeight,
        );
        const width = image.naturalWidth * scale;
        const height = image.naturalHeight * scale;
        // 只加载已永久模糊的源图片；隐私保护不依赖运行时画布滤镜。
        ctx.drawImage(
          image,
          (canvas.width - width) / 2,
          (canvas.height - height) / 2,
          width,
          height,
        );
      }
    }
    screen.needsUpdate = laptopScreen.needsUpdate = true;
  };
  draw();
  drawDesktop();
  return {
    paper,
    screen,
    laptopScreen,
    load(url: string) {
      return new Promise<void>(resolve => {
        const image = new Image();
        image.onload = () => {
          draw(image);
          resolve();
        };
        image.onerror = () => resolve();
        image.src = url;
      });
    },
    loadDesktop(url: string) {
      return new Promise<void>(resolve => {
        const image = new Image();
        image.onload = () => {
          drawDesktop(image);
          resolve();
        };
        image.onerror = () => resolve();
        image.src = url;
      });
    },
  };
}

/** 薄纸沿边缘轻微翘起，印刷面与纸芯留有明确间隙。 */
function sheetGeometry(width: number, depth: number, curl: number) {
  const geometry = new THREE.PlaneGeometry(width, depth, 18, 22);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i) / width + 0.5;
    const z = positions.getZ(i) / depth + 0.5;
    positions.setY(i, x ** 7 * z ** 6 * curl);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function addExamPapers(
  root: THREE.Group,
  texture: THREE.Texture,
  top = 0.78,
) {
  const printed = new THREE.MeshStandardMaterial({
    map: texture,
    color: '#ffffff',
    roughness: 1,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const edge = new THREE.MeshStandardMaterial({
    color: '#dfd0b1',
    roughness: 1,
  });
  const placements = [
    [-0.57, -0.55, -0.22],
    [-0.48, -0.54, 0.1],
    [-0.43, -0.5, -0.06],
    [0.43, -0.6, 0.2],
    [0.58, -0.53, -0.23],
    [0.82, -0.57, 0.1],
    [1.12, -0.53, -0.2],
    [1.33, -0.48, 0.16],
    [1.91, -0.12, -0.1],
    [1.89, 0.12, 0.17],
    [1.78, 0.42, -0.28],
  ];
  const surfaces: THREE.Box3[] = [];
  placements.forEach(([x, z, angle], index) => {
    const sheet = new THREE.Group();
    sheet.name = `cet6-exam-paper-${index}`;
    sheet.userData.easterEgg = EXAM_EGG_ID;
    // 邻近纸张形成有意的叠放；后加入的纸位于前一张上方。
    const y = top + 0.00015;
    sheet.position.set(x, y, z);
    sheet.rotation.y = angle;
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(0.235, 0.001, 0.286),
      edge,
    );
    core.position.y = 0.0005;
    const face = new THREE.Mesh(
      sheetGeometry(0.235, 0.286, [2, 7, 10].includes(index) ? 0.003 : 0),
      printed,
    );
    face.position.y = 0.0012;
    face.receiveShadow = true;
    sheet.add(core, face);
    const footprint = new THREE.Box3().setFromObject(sheet);
    for (const previous of surfaces)
      if (
        footprint.min.x < previous.max.x &&
        footprint.max.x > previous.min.x &&
        footprint.min.z < previous.max.z &&
        footprint.max.z > previous.min.z
      )
        sheet.position.y = Math.max(sheet.position.y, previous.max.y + 0.00015);
    sheet.userData.supportSurface = {
      y: sheet.position.y,
      name: 'arc-desktop-paper-stack',
    };
    surfaces.push(new THREE.Box3().setFromObject(sheet));
    root.add(sheet);
  });
}

export function createStudyMonitor(texture: THREE.Texture) {
  const root = new THREE.Group();
  root.name = 'large-study-monitor';
  root.scale.setScalar(0.65);
  root.userData.screenDiagonalInches = Math.hypot(0.925, 0.53) * 0.65 / 0.0254;
  root.userData.easterEgg = COMPUTER_EGG_ID;
  root.userData.frontAxis = '+Z';
  const silver = new THREE.MeshStandardMaterial({
    color: '#9c9e96',
    metalness: 0.75,
    roughness: 0.32,
  });
  const graphite = new THREE.MeshStandardMaterial({
    color: '#252b28',
    roughness: 0.45,
    metalness: 0.15,
  });
  const part = (
    name: string,
    w: number,
    h: number,
    d: number,
    y: number,
    z: number,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(
      new RoundedBoxGeometry(w, h, d, 4, Math.min(0.009, h / 4, d / 4)),
      material,
    );
    mesh.name = name;
    mesh.position.set(0, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  part('monitor-weighted-base', 0.29, 0.018, 0.19, 0.009, 0.022, silver);
  part('monitor-stand', 0.055, 0.195, 0.028, 0.113, -0.029, silver);
  part('monitor-thin-housing', 0.96, 0.565, 0.035, 0.43, -0.027, graphite);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.925, 0.53),
    new THREE.MeshBasicMaterial({
      map: texture,
      color: '#ffffff',
      toneMapped: false,
    }),
  );
  face.name = 'monitor-cream-exam-screen';
  face.position.set(0, 0.43, -0.0088);
  root.add(face);
  const indicator = new THREE.Mesh(
    new THREE.CircleGeometry(0.0015, 24),
    new THREE.MeshBasicMaterial({ color: '#eddfbe' }),
  );
  indicator.position.set(0.43, 0.16, -0.0085);
  root.add(indicator);
  root.userData.supportSurface = { y: 0.78, name: 'arc-desktop' };
  root.position.set(0, 0.78, -0.58);
  return root;
}
