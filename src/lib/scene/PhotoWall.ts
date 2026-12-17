import * as THREE from 'three';
import { disposeObject, surfaceTexture } from './materials';
import type { MemoryRecord } from './memories';
import { NATURAL_PHOTO_TAPE, PHOTO_PRINT_DEPTH, photoCollageLayout } from './photoCollage';
import type { SceneSettings } from './types';

function storyTexture(record: MemoryRecord) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('回忆纸条生成失败');
  ctx.fillStyle = '#e7d6a0';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.fillStyle = '#392c19';
  ctx.font =
    '40px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
  const text = record.story || '';
  let line = '';
  let row = 0;
  for (const char of text.slice(0, 70)) {
    if (ctx.measureText(line + char).width > 928) {
      ctx.fillText(line, 48, 76 + row * 62);
      row++;
      line = '';
      if (row > 2) break;
    }
    line += char;
  }
  if (row <= 2) ctx.fillText(line, 48, 76 + row * 62);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
export class PhotoWall {
  readonly root = new THREE.Group();
  private collage = new THREE.Group();
  private printFingerprint = '';
  private storyFingerprint = '';
  private notes: THREE.Mesh[] = [];
  private trim: THREE.MeshStandardMaterial;
  constructor() {
    this.root.name = 'memory-wall';
    this.root.add(this.collage);
    this.trim = new THREE.MeshStandardMaterial({
      name: 'interior-oak-photo-frame',
      color: '#d8c3a0',
      map: surfaceTexture('wood', 37),
      roughness: 0.85,
    });
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(3.9, 2.65, 0.06),
      new THREE.MeshStandardMaterial({
        color: '#eee4d1',
        map: surfaceTexture('fabric'),
        roughness: 1,
      }),
    );
    board.position.set(2, 2.2, -3.455);
    this.root.add(board);
    for (const x of [0.03, 3.97]) {
      const side = new THREE.Mesh(
        new THREE.BoxGeometry(0.065, 2.76, 0.085),
        this.trim,
      );
      side.position.set(x, 2.2, -3.405);
      this.root.add(side);
    }
    for (const y of [0.85, 3.55]) {
      const edge = new THREE.Mesh(
        new THREE.BoxGeometry(4.0, 0.065, 0.085),
        this.trim,
      );
      edge.position.set(2, y, -3.405);
      this.root.add(edge);
    }
  }
  setPhotos(photos: Array<{ record: MemoryRecord; texture: THREE.Texture }>) {
    const displayed = photos;
    // 文字内容不改变相纸布局；纹理替换和原图比例改变仍需重建照片。
    const printFingerprint = JSON.stringify([
      displayed.some(({ record }) => record.story?.trim()),
      displayed.map(({ record, texture }) => [record.id, record.src, record.aspect,
        texture.uuid, texture.image?.width, texture.image?.height]),
    ]);
    if (printFingerprint === this.printFingerprint) {
      this.updateStories(displayed);
      return;
    }
    this.printFingerprint = printFingerprint;
    this.storyFingerprint = '';
    this.notes = [];
    this.root.remove(this.collage);
    disposeObject(this.collage);
    this.collage = new THREE.Group();
    this.collage.name = 'polaroid-collage';
    this.root.add(this.collage);
    const paperMaterial = new THREE.MeshStandardMaterial({
      color: '#fff8e8',
      roughness: 0.96,
    });
    const tapeMaterial = new THREE.MeshStandardMaterial({
      color: '#c9bb94',
      // 奶油色纸胶带使用不透明薄面，按真实深度遮挡，避免跨实例
      // 的透明排序在半透明边缘留下灰条纹。
      opacity: 1,
      roughness: 1,
    });
    const printSizes = displayed.map(({ record, texture }) => {
      const sourceAspect = texture.image?.width && texture.image?.height
        ? texture.image.width / texture.image.height
        : record.aspect || 0.67 / 0.79;
      const aspect = Number.isFinite(sourceAspect) && sourceAspect > 0 ? sourceAspect : 0.67 / 0.79;
      const imageHeight = Math.min(0.79, 0.67 / aspect);
      const imageWidth = imageHeight * aspect;
      const paperWidth = imageWidth + 0.12;
      const paperHeight = imageHeight * 1.25;
      return { imageWidth, imageHeight, paperWidth, paperHeight };
    });
    const layout = photoCollageLayout(
      printSizes.map(size => ({ width: size.paperWidth, height: size.paperHeight })),
      { reserveStories: displayed.some(({ record }) => record.story?.trim()) },
    );
    const natural = displayed.length >= 24;
    const tapeSize = natural ? NATURAL_PHOTO_TAPE : { width: 0.27, height: 0.079, topOffset: -0.035 };
    displayed.forEach(({ record, texture }, recordIndex) => {
      const { imageHeight, imageWidth, paperWidth, paperHeight } = printSizes[recordIndex];
      const placements = layout.filter(
        placement => placement.recordIndex === recordIndex,
      );
      const group = new THREE.Group();
      group.name = 'memory-print-group';
      group.userData.memoryId = record.id;
      const papers = new THREE.InstancedMesh(
        new THREE.BoxGeometry(paperWidth, paperHeight, PHOTO_PRINT_DEPTH.paperThickness),
        paperMaterial,
        placements.length,
      );
      papers.name = 'polaroid-paper';
      papers.castShadow = true;
      const pictureMap = texture.clone();
      pictureMap.needsUpdate = true;
      const pictures = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(imageWidth, imageHeight).translate(
          0,
          imageHeight * 0.05,
          PHOTO_PRINT_DEPTH.picture,
        ),
        new THREE.MeshStandardMaterial({ map: pictureMap, roughness: 0.9, emissive: '#fff6e7', emissiveMap: pictureMap, emissiveIntensity: 0.3 }),
        placements.length,
      );
      pictures.name = 'polaroid-picture';
      const backs = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(paperWidth + 0.01, paperHeight + 0.005)
          .rotateZ(-0.035)
          .translate(0.022, -0.018, PHOTO_PRINT_DEPTH.back),
        paperMaterial,
        placements.length,
      );
      backs.name = 'polaroid-back';
      const tapes = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(tapeSize.width, tapeSize.height),
        tapeMaterial,
        placements.length * 2,
      );
      tapes.name = 'polaroid-tape';
      const transform = new THREE.Object3D();
      const localTape = new THREE.Object3D();
      const combined = new THREE.Matrix4();
      placements.forEach((placement, index) => {
        transform.position.set(placement.x, placement.y, placement.z);
        transform.rotation.z = placement.rotation;
        transform.scale.setScalar(placement.scale);
        transform.updateMatrix();
        for (const object of [papers, pictures, backs])
          object.setMatrixAt(index, transform.matrix);
        for (let side = 0; side < 2; side++) {
          const x = (side ? 1 : -1) * paperWidth * 0.29;
          localTape.position.set(x, paperHeight / 2 + tapeSize.topOffset, PHOTO_PRINT_DEPTH.tape);
          localTape.rotation.z = side ? 0.17 : -0.13;
          localTape.updateMatrix();
          combined.multiplyMatrices(transform.matrix, localTape.matrix);
          tapes.setMatrixAt(index * 2 + side, combined);
        }
      });
      for (const object of [papers, pictures, backs, tapes])
        object.computeBoundingSphere();
      group.add(papers, pictures, backs, tapes);
      this.collage.add(group);
    });
    this.updateStories(displayed);
    this.root.userData.memoryCount = displayed.length;
    this.root.userData.printCount = layout.length;
  }
  private updateStories(photos: Array<{ record: MemoryRecord; texture: THREE.Texture }>) {
    // 未展示的故事不产生 GPU 资源；仅更新实际使用的四张纸条。
    const stories = photos.filter(({ record }) => record.story?.trim()).slice(0, 4);
    const fingerprint = JSON.stringify(stories.map(({ record }) => [record.id, record.story]));
    if (fingerprint === this.storyFingerprint) return;
    for (const note of this.notes) {
      this.collage.remove(note);
      disposeObject(note);
    }
    this.notes = [];
    this.storyFingerprint = fingerprint;
    stories.forEach(({ record }, index) => {
      const note = new THREE.Mesh(
        new THREE.PlaneGeometry(0.75, 0.1875),
        new THREE.MeshStandardMaterial({ map: storyTexture(record), roughness: 1 }),
      );
      note.position.set(0.55 + index * 0.96, 1.0, -3.295);
      note.rotation.z = (index % 2 ? 1 : -1) * 0.025;
      note.userData.memoryId = record.id;
      this.collage.add(note);
      this.notes.push(note);
    });
  }
  setStyle(style: SceneSettings['frame']) {
    this.trim.color.set(
      style === 'gold' ? '#d6b980' : style === 'wood' ? '#d8c3a0' : '#f0e4d0',
    );
    this.trim.metalness = style === 'gold' ? 0.55 : 0;
  }
}
