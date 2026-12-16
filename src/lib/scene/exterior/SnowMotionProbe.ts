import * as THREE from 'three';
import { installSnowShutterCandidate } from './SnowShutterCandidate';

export const SNOW_MOTION_SEQUENCE = Object.freeze({ fps: 24, duration: 2, frames: 48, startTime: 11.4 });
export const SNOW_MOTION_POSES = Object.freeze({
  near: { position: [13.33618285853767, 2.945596361160277, 16.551905977536],
    target: [13.33618285853767, 2.945596361160277, 14.151905977536], selectedIndex: 39 },
  overview: { position: [1.7, 4.6, 15.5], target: [1.3, 2.4, -1.2], selectedIndex: null },
});
type Pose = keyof typeof SNOW_MOTION_POSES;
type Mode = 'baseline' | 'candidate';
type UniformRecord = Record<string, THREE.IUniform>;

/** 只由 QA 调用；使用运行时公开字段，不导入或改写生产 engine。 */
export interface SnowMotionEngineAccess {
  renderer: THREE.WebGLRenderer;
  composer: { readBuffer: { width: number; height: number }; writeBuffer: unknown;
    _width: number; _height: number; _pixelRatio: number;
    setPixelRatio(ratio: number): void; setSize(width: number, height: number): void };
  camera: THREE.PerspectiveCamera;
  scene: THREE.Scene;
  controls: { target: THREE.Vector3; enabled: boolean; autoRotate: boolean };
  atmosphere: { exterior: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    interior: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    basement: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    visualTime: number; center: { x: number; z: number };
    resize(height: number): void;
    seek(time: number, level: number, amount: number, hardware: boolean, center: { x: number; z: number }): void };
  world: { seek(time: number): void };
  memories: { update(time: number): void };
  sky: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  tree: { star: THREE.Object3D };
  treeSphereLod?: { holdHighDetail(): () => void };
  defocus: { horizontal: { enabled: boolean; uniforms: UniformRecord };
    vertical: { enabled: boolean; uniforms: UniformRecord }; resize(width: number, height: number): void };
  host: HTMLElement;
  settings: { snow: number; scattered: boolean };
  elapsed: number; renderingDeferred: boolean; filmCaptureActive: boolean;
  last: number; nextFrame: number; pendingRoomRender: boolean;
  softwareRendering: boolean; disposed: boolean; inside: boolean; underground: boolean;
  roomAssetsReady: boolean; pendingGift: string;
  presentation: { changing: boolean; arriving: boolean };
  journey: { busy: boolean }; floorJourney: { busy: boolean };
  currentFocus: { busy: boolean }; showcase: { active: boolean };
  renderScene(highTreeDetail?: boolean): void;
}
interface Options { width?: number; height?: number; jpegQuality?: number;
  center?: { x: number; z: number }; createCanvas?: () => HTMLCanvasElement }
interface Run { id: string; pose: Pose; mode: Mode; nextFrame: number }
const ownerKey = Symbol.for('christmas-atelier.snow-motion-probe.owner');
type OwnedEngine = SnowMotionEngineAccess & { [ownerKey]?: object };
const copyValue = (value: unknown): unknown => {
  if (value && typeof value === 'object' && 'clone' in value && typeof value.clone === 'function'
      && !('isTexture' in value)) return value.clone();
  return value;
};
function snapshotUniforms(uniforms: UniformRecord) {
  return Object.entries(uniforms).map(([key, uniform]) => ({ key, uniform, value: uniform.value,
    copy: copyValue(uniform.value) }));
}
function restoreUniforms(uniforms: UniformRecord, saved: ReturnType<typeof snapshotUniforms>, conflicts: string[]) {
  for (const item of saved) {
    if (uniforms[item.key] !== item.uniform) { conflicts.push(`uniform:${item.key}`); continue; }
    const value = item.value;
    if (value && typeof value === 'object' && 'copy' in value && typeof value.copy === 'function'
        && item.copy !== value) {
      if (item.uniform.value !== value) { conflicts.push(`uniform-value:${item.key}`); continue; }
      value.copy(item.copy);
    } else item.uniform.value = value;
  }
}

export function snowMotionFrameTime(index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= SNOW_MOTION_SEQUENCE.frames)
    throw new Error('连续雪帧索引必须为0至47。');
  return SNOW_MOTION_SEQUENCE.startTime + index / SNOW_MOTION_SEQUENCE.fps;
}

/** 离线确定性帧序列：每次 step 最多四帧，不依赖 RAF 速度或 MediaRecorder。 */
export function installSnowMotionProbe(access: unknown, options: Options = {}) {
  const engine = access as OwnedEngine;
  if (!engine || engine[ownerKey] || engine.disposed || engine.filmCaptureActive || engine.inside || engine.underground
    || engine.softwareRendering || !engine.roomAssetsReady || engine.pendingGift || engine.settings?.scattered
    || engine.presentation?.changing || engine.presentation?.arriving || engine.journey?.busy
    || engine.floorJourney?.busy || engine.currentFocus?.busy || engine.showcase?.active
    || typeof engine.renderScene !== 'function') throw new Error('连续雪 QA 需要就绪、未接管且静止的原生GPU室外场景。');
  const width = options.width ?? 1470, height = options.height ?? 695, quality = options.jpegQuality ?? .96;
  const center = { ...(options.center ?? { x: 0, z: 0 }) };
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 320 || width > 2560 || height < 180 || height > 1440
    || !Number.isFinite(quality) || quality < .5 || quality > 1 || !Object.values(center).every(Number.isFinite))
    throw new Error('连续雪 QA 尺寸、JPEG质量或中心无效。');
  const points = engine.atmosphere.exterior, original = points.material, geometry = points.geometry;
  if (points.name !== 'winter-layered-snow' || !original?.isShaderMaterial || original.uniforms.snow?.value !== 1
    || geometry.drawRange.start !== 0 || geometry.drawRange.count !== 1120 || engine.settings.snow !== 35
    || geometry.getAttribute('position').count !== 3200 || geometry.getAttribute('seed').count !== 3200)
    throw new Error('连续雪 QA 只接受实际3200缓冲中的原1120室外雪粒，密度35保持。');
  const canvas = options.createCanvas?.() ?? document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('连续雪 QA 无法创建复制画布。');
  const renderer = engine.renderer, composer = engine.composer, camera = engine.camera;
  const layers = [engine.atmosphere.exterior, engine.atmosphere.interior, engine.atmosphere.basement];
  const attributes = Object.entries(geometry.attributes).map(([name, attribute]) =>
    ({ name, attribute, array: attribute.array, version: (attribute as THREE.BufferAttribute).version }));
  const materialSnapshots = new Map<THREE.Material, { opacity: number; rotation?: number;
    uniforms?: UniformRecord; savedUniforms?: ReturnType<typeof snapshotUniforms> }>();
  const objectSnapshots: Array<{ object: THREE.Object3D; position: THREE.Vector3; quaternion: THREE.Quaternion;
    scale: THREE.Vector3; visible: boolean; intensity?: number }> = [];
  engine.scene.traverse(object => {
    objectSnapshots.push({ object, position: object.position.clone(), quaternion: object.quaternion.clone(),
      scale: object.scale.clone(), visible: object.visible,
      intensity: 'isLight' in object ? (object as THREE.Light).intensity : undefined });
    const material = (object as THREE.Mesh).material;
    for (const mat of Array.isArray(material) ? material : material ? [material] : []) if (!materialSnapshots.has(mat)) {
      const shader = mat as THREE.ShaderMaterial, sprite = mat as THREE.SpriteMaterial;
      materialSnapshots.set(mat, { opacity: mat.opacity, rotation: sprite.isSpriteMaterial ? sprite.rotation : undefined,
        uniforms: shader.isShaderMaterial ? shader.uniforms : undefined,
        savedUniforms: shader.isShaderMaterial ? snapshotUniforms(shader.uniforms) : undefined });
    }
  });
  const saved = {
    elapsed: engine.elapsed, phase: engine.atmosphere.visualTime, atmosphereTime: original.uniforms.time.value,
    center: { ...engine.atmosphere.center }, centerUniform: original.uniforms.snowCenter.value,
    deferred: engine.renderingDeferred, active: engine.filmCaptureActive,
    pendingRoomRender: engine.pendingRoomRender, controlsEnabled: engine.controls.enabled,
    autoRotate: engine.controls.autoRotate, pointerEvents: engine.host.style.pointerEvents,
    position: camera.position.clone(), quaternion: camera.quaternion.clone(), target: engine.controls.target.clone(),
    fov: camera.fov, aspect: camera.aspect, projection: camera.projectionMatrix.clone(),
    projectionInverse: camera.projectionMatrixInverse.clone(), cameraLayers: camera.layers.mask,
    rendererSize: renderer.getSize(new THREE.Vector2()), ratio: renderer.getPixelRatio(),
    cssWidth: renderer.domElement.style.width, cssHeight: renderer.domElement.style.height,
    composerWidth: composer._width, composerHeight: composer._height, composerRatio: composer._pixelRatio,
    readBuffer: composer.readBuffer, writeBuffer: composer.writeBuffer,
    exposure: renderer.toneMappingExposure, autoClear: renderer.autoClear,
    renderTarget: renderer.getRenderTarget(), viewport: renderer.getViewport(new THREE.Vector4()),
    scissor: renderer.getScissor(new THREE.Vector4()), scissorTest: renderer.getScissorTest(),
    shadowNeedsUpdate: renderer.shadowMap.needsUpdate, infoAutoReset: renderer.info.autoReset,
    shaderError: renderer.debug.onShaderError,
    layerRanges: layers.map(layer => ({ layer, visible: layer.visible, start: layer.geometry.drawRange.start,
      count: layer.geometry.drawRange.count, material: layer.material, uniforms: layer.material.uniforms })),
    defocusHorizontal: engine.defocus.horizontal.enabled, defocusVertical: engine.defocus.vertical.enabled,
    defocusH: snapshotUniforms(engine.defocus.horizontal.uniforms),
    defocusV: snapshotUniforms(engine.defocus.vertical.uniforms),
  };
  let releaseDetail: (() => void) | undefined;
  let candidate: ReturnType<typeof installSnowShutterCandidate> | undefined;
  let run: Run | undefined, serial = 0, closed = false, busy = false;
  let restoration: Record<string, unknown> | undefined;
  const owner = {}, shaderErrors: string[] = [];
  const errorHook: NonNullable<typeof renderer.debug.onShaderError> = (gl, program, vertex, fragment) => {
    shaderErrors.push([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].join('\n'));
    saved.shaderError?.(gl, program, vertex, fragment);
  };
  const valid = () => {
    if (closed || engine[ownerKey] !== owner || engine.disposed || !engine.filmCaptureActive || !engine.renderingDeferred)
      throw new Error('连续雪 QA 已关闭或失去场景暂停所有权。');
    if (points.geometry !== geometry || ![original, candidate?.material].includes(points.material)
      || run && points.material !== (run.mode === 'candidate' ? candidate?.material : original)
      || original.uniforms !== saved.layerRanges[0].uniforms || engine.settings.snow !== 35 || engine.softwareRendering
      || attributes.some(item => geometry.attributes[item.name] !== item.attribute || item.attribute.array !== item.array
        || (item.attribute as THREE.BufferAttribute).version !== item.version))
      throw new Error('连续雪 QA 原材质、uniform、属性或密度归属改变。');
  };
  const status = () => ({ scope: '离线确定性GPU帧序列，不是前台正常RAF或FPS证据。',
    closed, busy, run: run ? { ...run, completed: run.nextFrame === 48 } : null,
    sequence: SNOW_MOTION_SEQUENCE, width, height, fov: 43, center, points: 1120,
    exposure: saved.exposure, shaderErrors: [...shaderErrors], candidateStats: candidate?.stats,
    restoration: restoration ?? null });
  const restore = () => {
    if (restoration) return restoration;
    closed = true;
    const conflicts: string[] = [];
    const attempt = (label: string, action: () => void) => { try { action(); } catch (cause) { conflicts.push(`${label}:${String(cause)}`); } };
    attempt('candidate', () => candidate?.restore());
    attempt('world-time', () => engine.world.seek(saved.elapsed));
    attempt('memories-time', () => engine.memories.update(saved.elapsed));
    attempt('atmosphere-time', () => engine.atmosphere.seek(saved.atmosphereTime,
      0, 35, true, saved.center));
    attempt('scene-state', () => {
      for (const item of objectSnapshots) {
        item.object.position.copy(item.position); item.object.quaternion.copy(item.quaternion);
        item.object.scale.copy(item.scale); item.object.visible = item.visible;
        if (item.intensity !== undefined) (item.object as THREE.Light).intensity = item.intensity;
      }
      for (const [material, item] of materialSnapshots) {
        material.opacity = item.opacity;
        if (item.rotation !== undefined) (material as THREE.SpriteMaterial).rotation = item.rotation;
        if (item.uniforms && item.savedUniforms) {
          if ((material as THREE.ShaderMaterial).uniforms !== item.uniforms) conflicts.push('material-uniforms');
          else restoreUniforms(item.uniforms, item.savedUniforms, conflicts);
        }
      }
      for (const item of saved.layerRanges) { item.layer.visible = item.visible;
        item.layer.geometry.setDrawRange(item.start, item.count); }
      engine.scene.updateMatrixWorld(true);
    });
    attempt('dimensions', () => {
      renderer.setPixelRatio(saved.ratio); renderer.setSize(saved.rendererSize.x, saved.rendererSize.y, false);
      renderer.domElement.style.width = saved.cssWidth; renderer.domElement.style.height = saved.cssHeight;
      composer.setPixelRatio(saved.composerRatio); composer.setSize(saved.composerWidth, saved.composerHeight);
      composer.readBuffer = saved.readBuffer; composer.writeBuffer = saved.writeBuffer;
      engine.defocus.horizontal.enabled = saved.defocusHorizontal; engine.defocus.vertical.enabled = saved.defocusVertical;
      restoreUniforms(engine.defocus.horizontal.uniforms, saved.defocusH, conflicts);
      restoreUniforms(engine.defocus.vertical.uniforms, saved.defocusV, conflicts);
    });
    attempt('renderer-state', () => {
      renderer.toneMappingExposure = saved.exposure; renderer.autoClear = saved.autoClear;
      renderer.setRenderTarget(saved.renderTarget); renderer.setViewport(saved.viewport);
      renderer.setScissor(saved.scissor); renderer.setScissorTest(saved.scissorTest);
      renderer.shadowMap.needsUpdate = saved.shadowNeedsUpdate; renderer.info.autoReset = saved.infoAutoReset;
      if (renderer.debug.onShaderError === errorHook) renderer.debug.onShaderError = saved.shaderError;
      else if (renderer.debug.onShaderError !== saved.shaderError) conflicts.push('external-shader-error-hook');
    });
    attempt('camera', () => {
      camera.position.copy(saved.position); camera.quaternion.copy(saved.quaternion); camera.fov = saved.fov;
      camera.aspect = saved.aspect; camera.layers.mask = saved.cameraLayers;
      camera.projectionMatrix.copy(saved.projection); camera.projectionMatrixInverse.copy(saved.projectionInverse);
      camera.updateMatrixWorld(true); engine.controls.target.copy(saved.target);
    });
    attempt('tree-detail', () => releaseDetail?.());
    engine.elapsed = saved.elapsed; engine.pendingRoomRender = saved.pendingRoomRender;
    engine.controls.enabled = saved.controlsEnabled; engine.controls.autoRotate = saved.autoRotate;
    engine.host.style.pointerEvents = saved.pointerEvents;
    engine.renderingDeferred = saved.deferred; engine.filmCaptureActive = saved.active;
    // 与生产摄影恢复一致，避免把离线捕获耗时积累为下一次探索 delta。
    engine.last = engine.nextFrame = 0;
    if (engine[ownerKey] === owner) delete engine[ownerKey]; else if (engine[ownerKey]) conflicts.push('external-owner');
    canvas.width = canvas.height = 1;
    const identity = {
      material: points.material === original, geometry: points.geometry === geometry,
      attributes: attributes.every(item => geometry.attributes[item.name] === item.attribute),
      arrays: attributes.every(item => item.attribute.array === item.array),
      attributeVersions: attributes.every(item => (item.attribute as THREE.BufferAttribute).version === item.version),
      uniforms: original.uniforms === saved.layerRanges[0].uniforms,
      centerUniform: original.uniforms.snowCenter.value === saved.centerUniform,
      atmosphereTime: original.uniforms.time.value === saved.atmosphereTime,
      explorationPhase: engine.atmosphere.visualTime === saved.phase,
      density: points.geometry.drawRange.count === saved.layerRanges[0].count,
      rendererDimensions: renderer.getPixelRatio() === saved.ratio
        && renderer.domElement.width === Math.floor(saved.rendererSize.x * saved.ratio)
        && renderer.domElement.height === Math.floor(saved.rendererSize.y * saved.ratio),
      composerDimensions: composer._width === saved.composerWidth && composer._height === saved.composerHeight
        && composer._pixelRatio === saved.composerRatio,
      composerBuffers: composer.readBuffer === saved.readBuffer && composer.writeBuffer === saved.writeBuffer,
      camera: camera.position.equals(saved.position) && camera.quaternion.equals(saved.quaternion)
        && camera.projectionMatrix.equals(saved.projection) && engine.controls.target.equals(saved.target),
      pause: engine.renderingDeferred === saved.deferred && engine.filmCaptureActive === saved.active,
    };
    restoration = { restored: conflicts.length === 0 && Object.values(identity).every(Boolean), conflicts, identity,
      resumptionClockReset: true, temporaryCanvasReleased: true,
      limitation: '恢复场景可见状态、引用与尺寸；不保存GPU帧缓冲内容或内部渲染计数，非正常RAF性能实验。' };
    return restoration;
  };
  try {
    engine[ownerKey] = owner;
    engine.renderingDeferred = engine.filmCaptureActive = true;
    engine.controls.enabled = engine.controls.autoRotate = false; engine.host.style.pointerEvents = 'none';
    releaseDetail = engine.treeSphereLod?.holdHighDetail();
    candidate = installSnowShutterCandidate(points); points.material = original;
    renderer.debug.onShaderError = errorHook;
    renderer.setPixelRatio(1); renderer.setSize(width, height, false);
    composer.setPixelRatio(1); composer.setSize(width, height);
    engine.defocus.resize(width, height); engine.atmosphere.resize(height);
    camera.aspect = width / height; camera.fov = 43; camera.updateProjectionMatrix();
  } catch (cause) { restore(); throw cause; }
  const begin = (request: { pose: Pose; mode: Mode }) => {
    try {
      valid();
      if (busy || run && run.nextFrame < 48 || !(request?.pose in SNOW_MOTION_POSES)
        || !['baseline', 'candidate'].includes(request?.mode)) throw new Error('上一序列须完成，镜位与模式须明确。');
      run = { id: `snow-motion-${request.pose}-${request.mode}-${++serial}`, pose: request.pose, mode: request.mode, nextFrame: 0 };
      points.material = request.mode === 'candidate' ? candidate!.material : original;
      return status();
    } catch (cause) { restore(); throw cause; }
  };
  const step = (frameCount = 4) => {
    try {
      valid();
      if (busy || !run || !Number.isInteger(frameCount) || frameCount < 1 || frameCount > 4)
        throw new Error('step需要已begin的序列，每次只允许1至4帧。');
      busy = true;
      const frames = [];
      for (let n = 0; n < frameCount && run.nextFrame < 48; n++) {
        valid();
        const index = run.nextFrame, time = snowMotionFrameTime(index), pose = SNOW_MOTION_POSES[run.pose];
        camera.position.fromArray(pose.position); engine.controls.target.fromArray(pose.target);
        camera.fov = 43; camera.aspect = width / height; camera.updateProjectionMatrix();
        camera.lookAt(engine.controls.target); camera.updateMatrixWorld(true);
        engine.elapsed = time; engine.world.seek(time); engine.memories.update(time);
        engine.sky.material.uniforms.time.value = time;
        engine.tree.star.rotation.y = Math.sin(time * .35) * .2;
        engine.atmosphere.seek(time, 0, 35, true, center);
        renderer.toneMappingExposure = saved.exposure; renderer.info.reset();
        engine.renderScene(true);
        // 不跨任务等待或异步导出，立即复制当前WebGL默认画布，再转JPEG。
        context.drawImage(renderer.domElement, 0, 0, width, height);
        const jpeg = canvas.toDataURL('image/jpeg', quality);
        if (!jpeg.startsWith('data:image/jpeg;base64,') || shaderErrors.length) throw new Error('JPEG导出或shader编译失败。');
        if (renderer.domElement.width !== width || renderer.domElement.height !== height
          || composer.readBuffer.width !== width || composer.readBuffer.height !== height
          || geometry.drawRange.count !== 1120 || engine.atmosphere.visualTime !== saved.phase)
          throw new Error('像素、密度或探索相位发生变化。');
        frames.push({ runId: run.id, pose: run.pose, mode: run.mode, index, time,
          presentationTime: index / 24, width, height, fov: 43, exposure: saved.exposure,
          selectedIndex: pose.selectedIndex, points: 1120, jpeg,
          render: { ...renderer.info.render }, resources: { ...renderer.info.memory } });
        run.nextFrame++;
      }
      busy = false;
      return { frames, status: status() };
    } catch (cause) { restore(); throw cause; }
    finally { busy = false; }
  };
  return { begin, step, status, restore };
}
