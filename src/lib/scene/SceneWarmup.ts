import * as THREE from 'three';

type Renderable = THREE.Object3D & {
  material?: THREE.Material | THREE.Material[];
  geometry?: THREE.BufferGeometry;
};
export interface WarmupRoom {
  id: string;
  root: THREE.Object3D;
}
export interface WarmupOptions {
  rooms: WarmupRoom[];
  /** 必须描述该房间真正使用的灯光、雾与环境，不把屋外灯光带入室内。 */
  targetScene: (room: WarmupRoom) => THREE.Scene;
  canRun?: () => boolean;
  budgetMs?: number;
  /** 使用 composer 时传入其实际 readBuffer，匹配线性色域/不在材质阶段色调映射的变体。 */
  renderTarget?: () => THREE.WebGLRenderTarget | null;
  schedule?: (task: () => void) => () => void;
  now?: () => number;
}

type Phase =
  | 'idle'
  | 'queued'
  | 'scanning'
  | 'textures'
  | 'compiling'
  | 'complete'
  | 'cancelled';

function afterFrame(task: () => void) {
  let idle: number | undefined;
  const frame = window.requestAnimationFrame(() => {
    if (window.requestIdleCallback)
      idle = window.requestIdleCallback(task, { timeout: 80 });
    else task();
  });
  return () => {
    window.cancelAnimationFrame(frame);
    if (idle !== undefined) window.cancelIdleCallback(idle);
  };
}

/** 每批只编译原对象的材质，不重挂或克隆模型，也不修改 live visibility。 */
function compileBatch(objects: THREE.Object3D[]) {
  const facade = new THREE.Group();
  facade.name = 'background-material-warmup';
  facade.traverse = callback => {
    callback(facade);
    for (const object of objects) callback(object);
  };
  // 灯光已来自 targetScene，避免原房间恰好已可见时重复收集。
  facade.traverseVisible = callback => callback(facade);
  return facade;
}

/** 用浅层灯光副本构造室内预期变体；不会复制模型或分配阴影贴图。 */
export function createWarmupTarget(
  room: THREE.Object3D,
  globalLights: THREE.Light[],
  environment: THREE.Texture | null,
  configure?: (target: THREE.Scene) => void,
) {
  const target = new THREE.Scene();
  target.environment = environment;
  target.environmentIntensity = 0.035;
  target.fog = null;
  room.updateWorldMatrix(true, true);
  const addLight = (source: THREE.Light) => {
    source.updateWorldMatrix(true, false);
    const light = source.clone(false);
    source.matrixWorld.decompose(light.position, light.quaternion, light.scale);
    target.add(light);
  };
  for (const light of globalLights) if (light.visible) addLight(light);
  const visit = (object: THREE.Object3D) => {
    if (!object.visible) return;
    if (object instanceof THREE.Light) addLight(object);
    for (const child of object.children) visit(child);
  };
  // 根节点初始为隐藏；子节点的显隐规则仍与实际绘制一致。
  for (const child of room.children) visit(child);
  configure?.(target);
  return target;
}

function variantKey(object: Renderable) {
  const flags = object as Renderable & {
    isInstancedMesh?: boolean;
    instanceColor?: unknown;
    morphTexture?: unknown;
    isBatchedMesh?: boolean;
    _colorsTexture?: unknown;
    isSkinnedMesh?: boolean;
    isPoints?: boolean;
    isSprite?: boolean;
  };
  const materials = Array.isArray(object.material)
    ? object.material
    : [object.material];
  const geometry = object.geometry;
  return JSON.stringify([
    materials.map(material => material?.uuid),
    object.type,
    !!flags.isInstancedMesh,
    !!flags.instanceColor,
    !!flags.morphTexture,
    !!flags.isBatchedMesh,
    !!flags._colorsTexture,
    !!flags.isSkinnedMesh,
    !!flags.isPoints,
    !!flags.isSprite,
    geometry &&
      Object.entries(geometry.attributes)
        .map(([name, value]) => [name, value.itemSize])
        .sort(),
    geometry &&
      Object.entries(geometry.morphAttributes)
        .map(([name, value]) => [name, value?.length])
        .sort(),
  ]);
}

/** 首屏之后的小批贴图上传与串行 shader 预编译；进入房间从不等待此任务。 */
export class SceneWarmup {
  private phase: Phase = 'idle';
  private roomIndex = 0;
  private stack: THREE.Object3D[] = [];
  private textures: THREE.Texture[] = [];
  private renderables: THREE.Object3D[] = [];
  private variants = new Set<string>();
  private uploaded = new Set<THREE.Texture>();
  private discovered = new Set<THREE.Texture>();
  private textureCount = 0;
  private batchCount = 0;
  private cancelScheduled: (() => void) | undefined;
  private generation = 0;
  private target: THREE.Scene | undefined;
  private pending: Promise<THREE.Object3D> | undefined;
  private blocked = false;
  private readonly schedule: (task: () => void) => () => void;
  private readonly now: () => number;
  private readonly budget: number;
  constructor(
    private renderer: Pick<
      THREE.WebGLRenderer,
      'initTexture' | 'compileAsync' | 'getRenderTarget' | 'setRenderTarget'
    >,
    private camera: THREE.Camera,
    private options: WarmupOptions,
  ) {
    this.schedule = options.schedule || afterFrame;
    this.now = options.now || (() => performance.now());
    this.budget = Math.max(0.5, options.budgetMs ?? 2);
  }
  get status() {
    return {
      phase: this.phase,
      room: this.options.rooms[this.roomIndex]?.id || null,
      textureCount: this.textureCount,
      batchCount: this.batchCount,
      blocked: this.blocked,
    };
  }
  start() {
    if (this.phase === 'idle') {
      this.phase = 'queued';
      this.queue();
    } else if (
      this.blocked &&
      (!this.options.canRun || this.options.canRun())
    ) {
      // 实际绘制恢复时再续接；软件渲染/后台/观察详情期间不轮询 idle 回调。
      this.blocked = false;
      this.queue();
    }
  }
  private queue() {
    if (
      this.cancelScheduled ||
      this.phase === 'cancelled' ||
      this.phase === 'complete'
    )
      return;
    this.cancelScheduled = this.schedule(() => {
      this.cancelScheduled = undefined;
      this.step();
    });
  }
  private step() {
    if (this.phase === 'cancelled') return;
    if (this.options.canRun && !this.options.canRun()) {
      this.blocked = true;
      return;
    }
    const room = this.options.rooms[this.roomIndex];
    if (!room) {
      this.phase = 'complete';
      return;
    }
    if (this.phase === 'queued') {
      this.stack = [room.root];
      this.phase = 'scanning';
    }
    const started = this.now();
    if (this.phase === 'scanning') {
      let visited = 0;
      while (
        this.stack.length &&
        visited++ < 64 &&
        this.now() - started < this.budget
      ) {
        const object = this.stack.pop()! as Renderable;
        // 房间根初始隐藏，仍预热；明确隐藏的子树不参与实际首帧。
        if (object !== room.root && !object.visible) continue;
        this.stack.push(...object.children);
        if (!object.material) continue;
        const key = variantKey(object);
        if (!this.variants.has(key)) {
          this.variants.add(key);
          this.renderables.push(object);
        }
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials) {
          for (const value of Object.values(material)) this.discover(value);
          const uniforms = (material as THREE.ShaderMaterial).uniforms;
          if (uniforms)
            for (const uniform of Object.values(uniforms))
              this.discover(uniform.value);
        }
      }
      if (!this.stack.length) this.phase = 'textures';
      this.queue();
      return;
    }
    if (this.phase === 'textures') {
      let count = 0;
      while (
        this.textures.length &&
        count++ < 2 &&
        this.now() - started < this.budget
      ) {
        const texture = this.textures.shift()!;
        if (this.uploaded.has(texture)) continue;
        // 图片还在下载时跳过，不等待外部模型/素材，实际渲染会自行上传。
        const image = texture.image as { complete?: boolean } | undefined;
        if (!image || image.complete === false) continue;
        try {
          this.renderer.initTexture(texture);
          this.uploaded.add(texture);
          this.textureCount++;
        } catch {
          /* 预热失败保留正常首次绘制路径。 */
        }
      }
      if (!this.textures.length) this.phase = 'compiling';
      this.queue();
      return;
    }
    if (this.phase === 'compiling') {
      if (!this.renderables.length) {
        this.target = undefined;
        this.variants.clear();
        this.discovered.clear();
        this.roomIndex++;
        this.phase = 'queued';
        this.queue();
        return;
      }
      this.target ||= this.options.targetScene(room);
      const batch = this.renderables.splice(0, 6);
      const generation = this.generation;
      let pending: Promise<THREE.Object3D>;
      const previousTarget = this.renderer.getRenderTarget();
      try {
        if (this.options.renderTarget)
          this.renderer.setRenderTarget(this.options.renderTarget());
        pending = this.renderer.compileAsync(
          compileBatch(batch),
          this.camera,
          this.target,
        );
        this.batchCount++;
      } catch {
        this.queue();
        return;
      } finally {
        if (this.options.renderTarget)
          this.renderer.setRenderTarget(previousTarget);
      }
      // Three 170 的 ready 轮询不能中断；取消只阻止后续批次，绝不 dispose 仍在使用的共享资源。
      this.pending = pending;
      void pending.then(
        () => {
          this.pending = undefined;
          if (generation === this.generation) this.queue();
        },
        () => {
          this.pending = undefined;
          if (generation === this.generation) this.queue();
        },
      );
    }
  }
  private discover(value: unknown) {
    if (Array.isArray(value)) {
      for (const item of value) this.discover(item);
      return;
    }
    if (
      !(value instanceof THREE.Texture) ||
      this.discovered.has(value) ||
      this.uploaded.has(value) ||
      value.isRenderTargetTexture
    )
      return;
    this.discovered.add(value);
    this.textures.push(value);
  }
  cancel() {
    this.generation++;
    this.cancelScheduled?.();
    this.cancelScheduled = undefined;
    this.blocked = false;
    this.phase = 'cancelled';
    this.stack = [];
    this.textures = [];
    this.renderables = [];
    this.target = undefined;
    this.uploaded.clear();
    this.discovered.clear();
    this.variants.clear();
    return (
      this.pending?.then(
        () => undefined,
        () => undefined,
      ) || Promise.resolve()
    );
  }
}
