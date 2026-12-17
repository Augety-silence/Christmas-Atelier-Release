import examPage from '@/assets/desk/cet6-june-2026.png';
import desktopImage from '@/assets/desk/study-desktop-blurred.png';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { createSceneBloom } from './SceneBloom';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  BASEMENT_BOUNDS,
  BASEMENT_ACCESS_POSITION,
  createBasement,
  createBasementAccess,
} from './Basement';
import { ExhibitFocus } from './ExhibitFocus';
import { createFocusWalkPredicate } from './FocusWalkPredicate';
import { FloorJourney } from './FloorJourney';
import { GiftShowcase } from './GiftShowcase';
import { OrnamentInstances } from './OrnamentInstances';
import { TreeSphereLod } from './TreeSphereLod';
import { installStaticNeedleBatchCandidate } from './StaticNeedleBatchCandidate';
import { RoomJourney } from './RoomJourney';
import { RoomLookControls } from './RoomLookControls';
import { SceneDefocus } from './SceneDefocus';
import { disposeSceneCompositor } from './SceneResources';
import { renderWithVisibleMatrices } from './VisibleSceneMatrices';
import { installStaticModelBatches } from './StaticRenderBatches';
import { SceneWarmup, createWarmupTarget } from './SceneWarmup';
import {
  WalkControls,
  type WalkObstacle,
  canWalkAt,
  canWalkSafelyAt,
} from './WalkControls';
import { CpuSnow } from './cpuAtmosphere';
import { AtmosphereParticles } from './AtmosphereParticles';
import { installGroundHazeScatteringCandidate } from './exterior/GroundHazeScatteringCandidate';
import { installForestSilhouetteCandidate } from './exterior/ForestSilhouetteCandidate';
import { installChaletSnowShellCandidate } from './exterior/ChaletSnowShellCandidate';
import { installNaturalFootprints } from './exterior/NaturalFootprints';
import { installSnowMicroSurface } from './exterior/SnowMicroSurface';
import { installScopedMaterialFinish } from './ScopedMaterialFinish';
import { addFurnitureContactShadows } from './ContactShadows';
import { FrameHealth } from './FrameHealth';
import { frameDeadline } from './FramePacing';
import { SceneStartupTrace } from './SceneStartupTrace';
import { PhotoStartupTrace, type PhotoStartupContext } from './PhotoStartupTrace';
import { COMPUTER_EGG_ID } from './home/DeskExam';
import { createInterior } from './interior';
import { disposeObject, randomSource, softParticleTexture } from './materials';
import { TreeMemories } from './memories';
import { NIGHT_PALETTES } from './nightPalette';
import { PRESETS } from './presets';
import { ScenePresentation } from './ScenePresentation';
import { SceneFilmCapture } from './SceneFilmCapture';
import { holdCaptureAntialias } from './CaptureAntialias';
import {
  RenderBudget,
  batchStaticGeometry,
  isSoftwareRenderer,
  pixelBudget,
  stillFrameSize,
} from './renderBudget';
import { type FloatingOrnament, createTree } from './tree';
import type { SceneSettings } from './types';
import { IDLE_INTERACTION, type SceneInteractionState } from './interactionState';
import { createWorld } from './world';
import { cameraObstacleBoxes, constrainCameraMove } from './CameraCollision';

const UPPER_BOUNDS = { minX: -5.65, maxX: 5.65, minZ: -4.27, maxZ: 5.12 };
const UPPER_REST_POSITION = new THREE.Vector3(3.4, 2.65, -.3);
const UPPER_REST_TARGET = new THREE.Vector3(-2.6, .95, -1.2);
const UPPER_MOBILE_REST_POSITION = new THREE.Vector3(-2.6, 3.4, 3.7);
const UPPER_MOBILE_REST_TARGET = new THREE.Vector3(-2.6, .55, -1.3);

export class ChristmasScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(43, 1, 0.1, 180);
  private controls: OrbitControls;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private defocus: SceneDefocus;
  private tree: ReturnType<typeof createTree>;
  private world: ReturnType<typeof createWorld>;
  private snow: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private snowSimulation: CpuSnow;
  private atmosphere: AtmosphereParticles;
  private atmosphereCenter = new THREE.Vector3();
  private atmosphereCenterTarget = new THREE.Vector3();
  private atmosphereCenterReady = false;
  private frameHealth = new FrameHealth();
  private startupTrace?: SceneStartupTrace;
  readonly photoStartupTrace?: PhotoStartupTrace;
  private sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private keyLight: THREE.DirectionalLight;
  private rim: THREE.DirectionalLight;
  private observer: ResizeObserver;
  private settings: SceneSettings;
  private memories: TreeMemories;
  private interior: ReturnType<typeof createInterior>;
  private inside = false;
  private pendingRoomRender = false;
  private roomAssetsReady = false;
  private underground = false;
  private basement: ReturnType<typeof createBasement>;
  private basementAccess: ReturnType<typeof createBasementAccess>;
  private floorJourney: FloorJourney;
  private showcase: GiftShowcase;
  private warmup: SceneWarmup;
  private renderingDeferred = false;
  private filmCapture: SceneFilmCapture | null = null;
  private filmCaptureActive = false;
  private pendingGift = '';
  private viewingGift = false;
  private interaction: SceneInteractionState = { ...IDLE_INTERACTION };
  private interactionTarget: { id: string; object?: THREE.Object3D; exhibit?: string; memoryId?: string | null; content?: THREE.Object3D; distance?: number } | null = null;
  private hoverInteractionTarget: ChristmasScene['interactionTarget'] = null;
  private hoverPose: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private blockedUntil = 0;
  private explorationEnabled = true;
  private manualExploration = false;
  private beginManualExploration = () => {
    this.manualExploration = true;
    this.controls.autoRotate = false;
  };
  private showcasePointer = new THREE.Vector2();
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private journey: RoomJourney;
  private walking: WalkControls;
  private exhibitFocus: ExhibitFocus;
  private basementFocus: ExhibitFocus;
  private roomLook: RoomLookControls;
  private roomObstacles: WalkObstacle[][] = [[], []];
  private cameraObstacles: THREE.Box3[][] = [[], [], []];
  private cameraDoorBox = new THREE.Box3();
  private cameraDoorOpenness = NaN;
  private cameraGiftBoxes: THREE.Box3[] = [];
  private cameraGiftProgress: number[] = [];
  private lastCameraPose = new THREE.Vector3();
  private lastCameraZone = -1;
  private discoveryRay = new THREE.Raycaster();
  private get currentFocus() {
    return this.underground ? this.basementFocus : this.exhibitFocus;
  }
  get discoveryPose() {
    return { zone: this.underground ? 'basement' as const : this.inside ? 'interior' as const : 'exterior' as const,
      position: this.camera.position.clone() };
  }
  isDiscoveryVisible(position: [number, number, number]) {
    const target = new THREE.Vector3(...position), delta = target.sub(this.camera.position);
    const distance = delta.length();
    if (distance < .2) return true;
    // 室外有精灵光晕，Three.js 的 Sprite 射线需要实际相机才能计算朝向。
    this.discoveryRay.camera = this.camera;
    this.discoveryRay.set(this.camera.position, delta.normalize());
    this.discoveryRay.far = Math.max(0, distance - .15);
    const roots = this.inside ? [this.underground ? this.basement.root : this.interior.root] : [this.world.root, this.tree.root];
    const blocked = this.discoveryRay.intersectObjects(roots, true).some(hit => {
      if (!(hit.object instanceof THREE.Mesh) || hit.object.userData.collisionOnly) return false;
      for (let node: THREE.Object3D | null = hit.object; node; node = node.parent) if (!node.visible) return false;
      const materials = Array.isArray(hit.object.material) ? hit.object.material : [hit.object.material];
      return materials.some(material => !(material.transparent && material.opacity < .6));
    });
    return !blocked;
  }
  private canWalkRoom(x: number, z: number) {
    return canWalkSafelyAt(
      x,
      z,
      true,
      this.roomObstacles[Number(this.underground)],
      this.underground ? BASEMENT_BOUNDS : UPPER_BOUNDS,
    );
  }
  private ornamentInstances: OrnamentInstances;
  private treeSphereLod?: TreeSphereLod;
  private staticNeedleBatch?: ReturnType<typeof installStaticNeedleBatchCandidate>;
  private budget = new RenderBudget();
  private softwareRendering = false;
  private groundHaze?: ReturnType<typeof installGroundHazeScatteringCandidate>;
  private forestSilhouette?: ReturnType<typeof installForestSilhouetteCandidate>;
  private snowShell?: ReturnType<typeof installChaletSnowShellCandidate>;
  private naturalFootprints?: ReturnType<typeof installNaturalFootprints>;
  private snowMicroSurface?: ReturnType<typeof installSnowMicroSurface>;
  private scopedMaterialFinish?: ReturnType<typeof installScopedMaterialFinish>;
  private retiredGeometry = new Set<THREE.BufferGeometry>();
  private staticModelBatches?: ReturnType<typeof installStaticModelBatches>;
  private neighbourhood?: THREE.Object3D;
  private distantVillage?: THREE.Object3D;
  private lastShadow = 0;
  private lastDoorShadow = 0;
  private lastBasementShadow = 0;
  private nextFrame = 0;
  private lastStats = 0;
  private cpuTotal = 0;
  private cpuSamples = 0;
  private scattering = false;
  private ambient: THREE.HemisphereLight;
  private pointerStart = new THREE.Vector2();
  private pointerDragged = false;
  private activePointer = -1;
  private pointerGestureVersion = 0;
  private previewTouches = new Map<number, THREE.Vector2>();
  private previewPinch = 0;
  private raycaster = new THREE.Raycaster();
  private memoryHitDistance = Infinity;
  private actionHitDistance = Infinity;
  private disposed = false;
  private elapsed = 0;
  private last = 0;
  private environment: THREE.WebGLRenderTarget;
  private restingCamera = new THREE.Vector3(1.7, 4.6, 15.5);
  private restingTarget = new THREE.Vector3(1.3, 2.4, -1.2);
  readonly needleCount: number;
  readonly readyPromise: Promise<void>;
  private presentation: ScenePresentation;

  constructor(
    private host: HTMLElement,
    settings: SceneSettings,
  ) {
    this.startupTrace = SceneStartupTrace.forHost(host);
    this.startupTrace?.mark('renderer-start');
    this.settings = { ...settings };
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.softwareRendering = isSoftwareRenderer(this.renderer.getContext());
    const compact = host.clientWidth < 700;
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, compact ? 1.25 : 1.5),
    );
    // 软件光栅化无法承担大型阴影贴图；保留真实灯光与实体灯罩。
    this.renderer.shadowMap.enabled = !this.softwareRendering;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.domElement.setAttribute(
      'aria-label',
      '可拖拽旋转、缩放和使用 WASD 行走的三维圣诞场景',
    );
    this.host.appendChild(this.renderer.domElement);
    this.scene.fog = new THREE.FogExp2('#142335', 0.025);
    const generator = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = generator.fromScene(room, 0.04);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.4;
    room.dispose();
    generator.dispose();
    this.startupTrace?.mark('environment-ready');
    this.ambient = new THREE.HemisphereLight('#c4dbe5', '#657880', 1.3);
    this.scene.add(this.ambient);
    this.keyLight = new THREE.DirectionalLight('#fff0da', 3.4);
    this.keyLight.position.set(-5, 11, 5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(
      compact ? 1024 : 2048,
      compact ? 1024 : 2048,
    );
    Object.assign(this.keyLight.shadow.camera, {
      left: -14,
      right: 14,
      top: 13,
      bottom: -13,
      far: 50,
    });
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.03;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);
    this.rim = new THREE.DirectionalLight('#bed9e2', 2);
    this.rim.position.set(5, 7, -5);
    this.scene.add(this.rim);
    this.startupTrace?.mark('lighting-ready');
    this.world = createWorld();
    this.scene.add(this.world.root);
    this.neighbourhood = this.world.root.getObjectByName('winter-neighbourhood');
    this.distantVillage = this.world.root.getObjectByName('distant-village');
    this.startupTrace?.mark('world-ready');
    this.tree = createTree(compact);
    this.ornamentInstances = new OrnamentInstances(
      this.tree.root,
      this.tree.ornaments,
    );
    if (this.softwareRendering) this.treeSphereLod = new TreeSphereLod(this.tree);
    host.dataset.ornamentDraws = `${this.ornamentInstances.originalDraws}/${this.ornamentInstances.batchedDraws}`;
    this.needleCount = this.tree.needleCount;
    this.scene.add(this.tree.root);
    this.memories = new TreeMemories(this.tree.branchData);
    this.tree.root.add(this.memories.root);
    this.startupTrace?.mark('tree-ready');
    this.interior = createInterior({
      examImageUrl: examPage,
      desktopImageUrl: desktopImage,
      onStage: this.startupTrace ? name => this.startupTrace?.mark(`interior-${name}`) : undefined,
    });
    const accessories = this.interior.root.getObjectByName('entry-winter-accessories');
    accessories?.children.filter(item => item.userData.inspectable).forEach(item => {
      const target = new THREE.Box3().setFromObject(item).getCenter(new THREE.Vector3());
      item.userData.roomFocus = {
        id: item.name, position: new THREE.Vector3(2.6, 2.03, 3.9), target,
      };
    });
    this.interior.wall.root.userData.walkObstacle = true;
    this.interior.wall.root.userData.exhibitId = 'photos';
    this.interior.root.getObjectByName(
      'glass-memory-display-cabinet',
    )!.userData.exhibitId = 'cabinet';
    this.scene.add(this.interior.root);
    this.startupTrace?.mark('interior-ready');
    this.basement = createBasement(this.startupTrace
      ? name => this.startupTrace?.mark(`basement-${name}`) : undefined, true);
    this.scene.add(this.basement.root);
    this.startupTrace?.mark('basement-ready');
    addFurnitureContactShadows(this.interior.root, 0.033);
    addFurnitureContactShadows(this.basement.root, 0.024);
    this.atmosphere = new AtmosphereParticles(this.scene, this.interior.root, this.basement.root);
    this.basementAccess = createBasementAccess();
    this.interior.root.add(this.basementAccess);
    this.showcase = new GiftShowcase();
    this.camera.add(this.showcase.root);
    this.scene.add(this.camera);
    this.startupTrace?.mark('contacts-and-particles-ready');
    host.dataset.level = 'exterior';
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(110, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          top: { value: new THREE.Color('#050b17') },
          bottom: { value: new THREE.Color('#142439') },
          aurora: { value: 0 },
          time: { value: 0 },
          stars: { value: 0 },
        },
        vertexShader:
          'varying vec3 vWorld; void main(){ vWorld = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader:
          'varying vec3 vWorld; uniform vec3 top; uniform vec3 bottom; uniform float aurora; uniform float time; uniform float stars; float hash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);} void main(){ vec3 d=normalize(vWorld); float h=max(d.y,0.0); vec3 c=mix(bottom,top,pow(h,0.68)); float bandOffset=(h-0.3-sin(d.x*8.0+time*0.12)*0.075)*15.0; float band=exp(-bandOffset*bandOffset); float curtain=pow(0.5+0.5*sin(d.x*50.0+sin(d.z*9.0)+time*0.2),3.0); c+=aurora*band*(0.3+0.7*curtain)*vec3(0.14,0.5,0.31); vec3 cell=floor(d*520.0); float star=pow(hash(cell),700.0)*smoothstep(0.08,0.5,h); c+=star*stars*vec3(0.75,0.85,1.0); gl_FragColor=vec4(c,1.0); }',
      }),
    );
    this.scene.add(this.sky);
    const rand = randomSource(127);
    const positions = new Float32Array(1600 * 3);
    for (let i = 0; i < 1600; i++) {
      positions[i * 3] = (rand() - 0.5) * 32;
      positions[i * 3 + 1] = rand() * 16;
      positions[i * 3 + 2] = (rand() - 0.5) * 32;
    }
    this.snow = new THREE.Points(
      new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.BufferAttribute(positions, 3),
      ),
      new THREE.PointsMaterial({
        color: '#fffaf0',
        map: softParticleTexture(),
        size: 0.08,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.snowSimulation = new CpuSnow(positions);
    host.dataset.simulation = 'cpu';
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
    host.dataset.simulation = this.softwareRendering ? 'cpu' : 'gpu';
    if (compact) {
      this.restingCamera.set(1.7, 5.2, 18.5);
      this.restingTarget.set(3.2, 2.4, -1.2);
      this.camera.fov = 66;
    }
    this.camera.position.copy(this.restingCamera);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.restingTarget);
    this.controls.enableDamping = false;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 34;
    this.controls.maxPolarAngle = Math.PI - 0.08;
    this.controls.minPolarAngle = 0.08;
    this.controls.enableRotate = false;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.autoRotateSpeed = 0.45;
    this.presentation = new ScenePresentation({
      host, camera: this.camera, controls: this.controls,
      restore: () => {
        this.controls.enabled = !this.journey?.busy && !this.floorJourney?.busy && !this.showcase?.active && !this.currentFocus?.busy && !this.pendingGift;
        this.syncAutoRotate();
      },
    });
    this.journey = new RoomJourney({
      host,
      camera: this.camera,
      controls: this.controls,
      exterior: this.world.chalet.door,
      interior: this.interior.door,
      get interiorRestPosition() { return host.clientWidth < 700 ? UPPER_MOBILE_REST_POSITION : UPPER_REST_POSITION; },
      get interiorRestTarget() { return host.clientWidth < 700 ? UPPER_MOBILE_REST_TARGET : UPPER_REST_TARGET; },
      inside: () => this.inside,
      switchRoom: value => this.switchRoom(value),
      planInteriorRoute: (from, to) => this.exhibitFocus.planPath(from, to),
    });
    this.walking = new WalkControls(
      this.camera,
      this.controls,
      () => this.inside,
      () =>
        !this.explorationEnabled ||
        this.presentation.blocked ||
        this.journey.busy ||
        this.floorJourney.busy ||
        this.showcase.active ||
        this.exhibitFocus?.busy ||
        this.basementFocus?.busy ||
        !!this.pendingGift ||
        !this.controls.enabled,
      this.beginManualExploration,
      () => this.inside ? [0.9, this.underground ? 4.3 : 3.3] :
        [this.world.groundHeight(this.camera.position.x, this.camera.position.z) + 0.9,
         this.world.groundHeight(this.camera.position.x, this.camera.position.z) + 4.3],
    );
    this.walking.setExteriorObstacles(this.world.walkObstacles);
    this.walking.setInteriorObstacles(this.interior.root, UPPER_BOUNDS);
    for (const [index, root] of [
      this.interior.root,
      this.basement.root,
    ].entries()) {
      root.updateWorldMatrix(true, true);
      root.traverse(object => {
        if (!object.userData.walkObstacle) return;
        const box = new THREE.Box3().setFromObject(object);
        if (!box.isEmpty())
          this.roomObstacles[index].push({
            minX: box.min.x,
            maxX: box.max.x,
            minZ: box.min.z,
            maxZ: box.max.z,
          });
      });
    }
    this.exhibitFocus = new ExhibitFocus(
      this.camera,
      this.controls,
      (x, z) => canWalkAt(x, z, true, this.roomObstacles[0], UPPER_BOUNDS),
      UPPER_BOUNDS,
      // 两层数值数组在构造后保留引用；若替换数组容器，须重建对应谓词。
      createFocusWalkPredicate(true, this.roomObstacles[0], UPPER_BOUNDS, UPPER_BOUNDS),
    );
    this.basementFocus = new ExhibitFocus(
      this.camera,
      this.controls,
      (x, z) => canWalkAt(x, z, true, this.roomObstacles[1], BASEMENT_BOUNDS),
      BASEMENT_BOUNDS,
      createFocusWalkPredicate(true, this.roomObstacles[1], BASEMENT_BOUNDS, BASEMENT_BOUNDS),
    );
    this.roomLook = new RoomLookControls(
      this.renderer.domElement,
      this.camera,
      this.controls,
      () =>
        this.explorationEnabled &&
        !this.presentation.blocked &&
        this.controls.enabled &&
        !this.journey.busy &&
        !this.floorJourney.busy &&
        !this.currentFocus.busy &&
        !this.showcase.active &&
        !this.pendingGift &&
        !document.querySelector('dialog[open]'),
      (x, z) => this.inside ? this.canWalkRoom(x, z) : this.walking.canWalk(x, z),
      this.beginManualExploration,
      () => this.inside ? [0.9, this.underground ? 4.3 : 3.3] :
        [this.world.groundHeight(this.camera.position.x, this.camera.position.z) + 0.9,
         this.world.groundHeight(this.camera.position.x, this.camera.position.z) + 4.3],
    );

    // 门扇随开合改变位置；门框仍属于静态障碍，门扇单独更新实体体积。
    this.world.chalet.door.leaf.userData.cameraObstacle = false;
    this.world.gifts.items.forEach(item => { item.root.userData.cameraObstacle = false; });
    this.cameraObstacles[0] = cameraObstacleBoxes(this.world.root);
    this.cameraDoorBox.setFromObject(this.world.chalet.door.leaf);
    this.cameraObstacles[0].push(this.cameraDoorBox);
    this.cameraGiftBoxes = this.world.gifts.items.map(item => new THREE.Box3().setFromObject(item.root));
    this.cameraGiftProgress = this.world.gifts.items.map(() => NaN);
    this.cameraObstacles[0].push(...this.cameraGiftBoxes);
    this.cameraObstacles[0].push(new THREE.Box3().setFromObject(this.tree.root));
    for (let i = 0; i < 2; i++) this.cameraObstacles[i + 1] = this.roomObstacles[i].map(obstacle =>
      new THREE.Box3(new THREE.Vector3(obstacle.minX, -.1, obstacle.minZ),
        new THREE.Vector3(obstacle.maxX, 4.6, obstacle.maxZ)));
    this.startupTrace?.mark('controls-and-collisions-ready');
    const batching = [
      this.world.root,
      this.interior.root,
      this.basement.root,
    ].map(batchStaticGeometry);
    host.dataset.staticDraws = `${batching.reduce((sum, b) => sum + b.before, 0)}/${batching.reduce((sum, b) => sum + b.after, 0)}`;
    for (const batch of batching)
      for (const geometry of batch.retired) this.retiredGeometry.add(geometry);
    this.startupTrace?.mark('static-batches-ready');
    if (this.softwareRendering) {
      try {
        this.staticNeedleBatch = installStaticNeedleBatchCandidate(this.tree, this.scene);
        host.dataset.staticNeedles = 'baked';
        this.startupTrace?.mark('static-needles-ready');
      } catch {
        // 安装器原子恢复原实例；低内存或不匹配的网格继续原渲染路径。
        host.dataset.staticNeedles = 'instanced-fallback';
        this.startupTrace?.mark('static-needles-fallback');
      }
    }
    if (!this.softwareRendering) {
      try {
        const forest = this.world.root.getObjectByName('landscape-frosted-firs');
        const trunks = this.world.root.getObjectByName('landscape-fir-trunks');
        if (!(forest instanceof THREE.InstancedMesh) || !(trunks instanceof THREE.InstancedMesh))
          throw new Error('原58棵景观松未就绪。');
        this.forestSilhouette = installForestSilhouetteCandidate(forest, trunks);
        host.dataset.forestSilhouette = 'tapered';
        this.startupTrace?.mark('forest-silhouette-ready');
      } catch {
        host.dataset.forestSilhouette = 'original-fallback';
        this.startupTrace?.mark('forest-silhouette-fallback');
      }
      try {
        const roof = this.world.root.getObjectByName('chalet-roof-snow');
        if (!(roof instanceof THREE.Mesh)) throw new Error('原木屋积雪未就绪。');
        this.snowShell = installChaletSnowShellCandidate(roof);
        host.dataset.snowShell = 'thin-shell-v2';
        this.startupTrace?.mark('snow-shell-ready');
      } catch {
        host.dataset.snowShell = 'original-fallback';
        this.startupTrace?.mark('snow-shell-fallback');
      }
      try {
        const roof = this.world.root.getObjectByName('chalet-roof-snow');
        if (!(roof instanceof THREE.Mesh)) throw new Error('原木屋积雪未就绪。');
        this.snowMicroSurface = installSnowMicroSurface(roof);
        host.dataset.snowMicroSurface = 'world-relief';
      } catch {
        host.dataset.snowMicroSurface = 'original-fallback';
      }
      try {
        this.scopedMaterialFinish = installScopedMaterialFinish(this.world.chalet.root);
        host.dataset.scopedMaterialFinish = 'wood-and-brass';
      } catch {
        host.dataset.scopedMaterialFinish = 'original-fallback';
      }
      try {
        this.groundHaze = installGroundHazeScatteringCandidate(this.world.root, {
          color: new THREE.Color('#5e7386'),
          parameters: { density: 0.018, height: 1.6, nearStart: 6, nearEnd: 20, maxOpacity: 0.24 },
          protectedRoots: [this.tree.root, this.memories.root, this.interior.root,
            this.basement.root, this.world.gifts.root, this.showcase.root],
        });
      } catch {
        host.dataset.groundHaze = 'original-fallback';
      }
      try {
        this.naturalFootprints = installNaturalFootprints(this.world.root);
        host.dataset.naturalFootprints = 'surface-boots';
        this.startupTrace?.mark('natural-footprints-ready');
      } catch {
        host.dataset.naturalFootprints = 'original-fallback';
        this.startupTrace?.mark('natural-footprints-fallback');
      }
    }
    this.floorJourney = new FloorJourney({
      host,
      camera: this.camera,
      controls: this.controls,
      underground: () => this.underground,
      switchFloor: value => this.switchFloor(value),
      downstairsPosition: this.basement.spawnPosition,
      downstairsTarget: this.basement.spawnTarget,
      upperEntrancePosition: BASEMENT_ACCESS_POSITION,
      planRoute: (from, to) => this.currentFocus.planPath(from, to),
    });
    // 软件 WebGL 的浮点后处理实测出现黑色矩形；它已关闭泛光，使用有界颜色缓冲。
    // 硬件路径继续使用 EffectComposer 原有的半浮点 HDR。
    const compositorTarget = this.softwareRendering
      ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType })
      : undefined;
    this.composer = new EffectComposer(this.renderer, compositorTarget);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = createSceneBloom(new THREE.Vector2(1, 1), 0.3, 0.4, 1.4);
    this.bloom.enabled = !this.softwareRendering;
    this.composer.addPass(this.bloom);
    this.defocus = new SceneDefocus();
    this.composer.addPass(this.defocus.horizontal);
    this.composer.addPass(this.defocus.vertical);
    this.composer.addPass(new OutputPass());
    this.warmup = new SceneWarmup(this.renderer, this.camera, {
      rooms: [
        { id: 'interior', root: this.interior.root },
        { id: 'basement', root: this.basement.root },
      ],
      renderTarget: () => this.composer.readBuffer,
      targetScene: room =>
        createWarmupTarget(
          room.root,
          [this.ambient, this.keyLight],
          this.scene.environment,
          target => {
            target.environmentIntensity = room.id === 'basement' ? 0.12 : 0.11;
            target.traverse(object => {
              if (object instanceof THREE.HemisphereLight) {
                object.color.set('#fff0dc');
                object.intensity = room.id === 'basement' ? 0.27 : 0.23;
              }
              if (object instanceof THREE.DirectionalLight) {
                object.color.set(room.id === 'basement' ? '#dbdce9' : '#bacbdc');
                object.castShadow = true;
                object.intensity = room.id === 'basement' ? 0.28 : 0.48;
              }
            });
          },
        ),
      canRun: () =>
        !this.disposed &&
        !this.filmCaptureActive &&
        !document.hidden &&
        !this.presentation.blocked &&
        this.roomAssetsReady &&
        !this.softwareRendering &&
        !this.journey.busy &&
        !this.floorJourney.busy &&
        !this.currentFocus.busy &&
        !this.showcase.active &&
        !document.querySelector('dialog[open]'),
      budgetMs: 2,
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.host);
    this.resize();
    this.update(settings);
    this.startupTrace?.mark('compositor-and-settings-ready');
    this.renderer.domElement.addEventListener(
      'webglcontextlost',
      this.onContextLost,
    );
    host.dataset.giftAssets = 'loading';
    this.readyPromise = Promise.all([
      this.interior.readyPromise,
      this.basement.readyPromise,
      this.world.gifts.readyPromise,
    ]).then(() => {
      if (this.disposed) return;
      this.staticModelBatches = installStaticModelBatches([this.interior.root, this.basement.root]);
      for (const geometry of this.staticModelBatches.retired) this.retiredGeometry.add(geometry);
      const models = this.staticModelBatches.stats;
      host.dataset.furnitureDraws = `${models.meshesBefore}/${models.meshesAfter}`;
      host.dataset.furnitureTriangles = String(models.trianglesAfter);
      this.roomAssetsReady = true;
      this.cameraGiftProgress.fill(NaN);
      host.dataset.giftAssets = this.world.gifts.items[0].content.userData
        .assetError
        ? 'failed'
        : 'ready';
      this.renderer.shadowMap.needsUpdate = true;
      this.startupTrace?.mark('room-assets-ready');
    });
    this.renderer.setAnimationLoop(this.animate);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('keydown', this.onGiftKey, true);
    window.addEventListener('blur', this.onExplorationBlur);
    this.renderer.domElement.addEventListener(
      'pointerdown',
      this.onPointerDown,
    );
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.addEventListener(
      'pointercancel',
      this.onPointerCancel,
    );
    this.renderer.domElement.addEventListener('lostpointercapture', this.onPointerCaptureLost);
    this.renderer.domElement.addEventListener('wheel', this.onShowcaseWheel, {
      passive: false,
    });
    this.renderer.domElement.addEventListener(
      'pointermove',
      this.onPointerMove,
    );
    this.renderer.domElement.addEventListener(
      'pointerleave',
      this.onPointerLeave,
    );
    this.atmosphere.seek(0, 0, this.settings.snow, !this.softwareRendering,
      this.updateAtmosphereCenter(0, true));
    this.startupTrace?.mark('engine-initialized');
    this.photoStartupTrace = PhotoStartupTrace.create(host);
  }

  private pickMemory(event: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        (-(event.clientY - rect.top) / rect.height) * 2 + 1,
      ),
      this.camera,
    );
    const hits = this.raycaster.intersectObjects(
      this.underground
        ? []
        : this.inside
          ? this.interior.wall.root.children
          : this.memories.root.children.filter(object => object.visible),
      true,
    );
    this.memoryHitDistance = hits[0]?.distance ?? Infinity;
    if (!hits[0]) return null;
    let object: THREE.Object3D | null = hits[0].object;
    while (object && !object.userData.memoryId) object = object.parent;
    return object?.userData.memoryId as string | undefined;
  }
  private pickExhibit(obstruction?: THREE.Intersection | null) {
    if (!this.inside || this.underground) return null;
    const cabinet = this.interior.root.getObjectByName(
      'glass-memory-display-cabinet',
    );
    const hits = this.raycaster.intersectObjects(
      [this.interior.wall.root, ...(cabinet ? [cabinet] : [])],
      true,
    );
    const hit = hits.find(
      candidate => !(candidate.object instanceof THREE.Points),
    );
    if (!hit) return null;
    let object: THREE.Object3D | null = hit.object;
    while (object && !object.userData.exhibitId) object = object.parent;
    if (obstruction === undefined) obstruction = this.pickVisibleRoomHit();
    if (obstruction && obstruction.distance + 0.001 < hit.distance) return null;
    if (object?.userData.exhibitId === 'cabinet' &&
        !Number.isFinite(this.collectibleDistance(this.pickCollectible(), obstruction))) return null;
    return object
      ? { id: object.userData.exhibitId as string, distance: hit.distance }
      : null;
  }
  private pickVisibleRoomHit() {
    if (!this.inside) return null;
    const root = this.underground ? this.basement.root : this.interior.root;
    const hit = this.raycaster.intersectObject(root, true).find(candidate => {
      if (candidate.object instanceof THREE.Points) return false;
      if (candidate.object instanceof THREE.Mesh) {
        const materials = Array.isArray(candidate.object.material) ? candidate.object.material : [candidate.object.material];
        if (materials.every(material => material.transparent && material.opacity < 0.5)) return false;
      }
      let current: THREE.Object3D | null = candidate.object;
      while (current) {
        if (!current.visible || current.userData.collisionOnly) return false;
        current = current.parent;
      }
      return true;
    });
    return hit || null;
  }
  private pickRoomFocus(hit = this.pickVisibleRoomHit()) {
    if (!hit) return null;
    let object: THREE.Object3D | null = hit.object;
    let selected: THREE.Object3D | null = null;
    while (object) {
      if (!selected && (object.userData.inspectable || object.userData.easterEgg)) selected = object;
      if (object.userData.roomFocus || object.userData.easterEgg)
        return { object: selected || object, distance: hit.distance };
      object = object.parent;
    }
    return null;
  }
  private publishInteraction(state: SceneInteractionState) {
    if (this.interaction.phase === state.phase && this.interaction.name === state.name &&
        this.interaction.actionLabel === state.actionLabel) return;
    this.interaction = state;
    this.host.dataset.exhibitState = state.phase === 'approaching' ? 'moving' :
      state.phase === 'ready' ? 'ready' : '';
    this.host.dispatchEvent(new CustomEvent('scene-interaction-change', { detail: state }));
  }
  private setFocusInteraction(state: string, name: string, actionLabel: string) {
    if (state === 'detail') {
      this.interactionTarget = null;
      this.publishInteraction({ ...IDLE_INTERACTION });
    } else {
      this.blockedUntil = state === 'blocked' ? performance.now() + 2600 : 0;
      this.publishInteraction({ phase: state === 'moving' ? 'approaching' : 'blocked', name, actionLabel: state === 'blocked' ? '通路暂时被挡住，请换个位置再试' : actionLabel });
    }
  }
  private syncInteraction() {
    if (!this.explorationEnabled || this.presentation.blocked || this.journey.busy ||
        this.floorJourney.busy || this.showcase.active || this.pendingGift || document.querySelector('dialog[open]')) {
      this.cancelInteraction();
      return;
    }
    if (this.hoverInteractionTarget && this.hoverPose &&
        (Math.abs(this.roomLook.pendingDistance) > 0.01 ||
         this.camera.position.distanceToSquared(this.hoverPose.position) > 0.0001 ||
         this.controls.target.distanceToSquared(this.hoverPose.target) > 0.0001)) {
      this.hoverInteractionTarget = null;
      this.hoverPose = null;
      if (this.interaction.phase === 'hover' && !this.interactionTarget) this.publishInteraction({ ...IDLE_INTERACTION });
    }
    if (!this.interactionTarget) return;
    if (this.currentFocus.busy) return;
    if (this.currentFocus.focusedId === this.interactionTarget.id) {
      if (!this.hoverInteractionTarget) {
        const selected = this.interactionTarget;
        const description = selected.object ? this.describeRoomFocus(selected.object) : {
          name: selected.exhibit === 'photos' ? '照片墙' : selected.content?.userData.inspectName || '展柜收藏',
          actionLabel: selected.exhibit === 'photos' ? '查看相册' : '拿起查看',
        };
        this.publishInteraction({ ...description, phase: 'ready' });
      }
    } else if (this.interaction.phase === 'approaching') {
      this.blockedUntil = performance.now() + 2600;
      this.publishInteraction({ ...this.interaction, phase: 'blocked', actionLabel: '通路暂时被挡住，请换个位置再试' });
    } else if (this.interaction.phase === 'ready' ||
        (this.interaction.phase === 'blocked' && performance.now() >= this.blockedUntil)) {
      this.cancelInteraction(false);
    } else if (this.interaction.phase === 'hover') {
      this.currentFocus.cancel();
      this.interactionTarget = null;
      if (!this.hoverInteractionTarget) this.publishInteraction({ ...IDLE_INTERACTION });
    }
  }
  cancelInteraction(stopMovement = true) {
    this.currentFocus.cancel();
    this.interactionTarget = null;
    this.hoverInteractionTarget = null;
    this.hoverPose = null;
    if (stopMovement) this.walking.clear();
    this.publishInteraction({ ...IDLE_INTERACTION });
  }
  setExplorationEnabled(value: boolean) {
    this.explorationEnabled = value;
    if (!value) {
      this.cancelInteraction();
      this.clearPointerGesture();
    }
  }
  setMoveIntent(direction: 'forward' | 'backward', pressed: boolean) {
    this.walking.setIntent(direction, pressed && this.explorationEnabled && this.inside &&
      !this.presentation.blocked && !this.journey.busy && !this.floorJourney.busy &&
      !this.showcase.active && !this.pendingGift && !this.currentFocus.busy);
  }
  activateInteraction() {
    if (!this.explorationEnabled || this.presentation.blocked || this.journey.busy ||
        this.floorJourney.busy || this.showcase.active || this.pendingGift ||
        this.currentFocus.busy || document.querySelector('dialog[open]')) return;
    const hadTarget = Boolean(this.interactionTarget || this.hoverInteractionTarget);
    this.syncInteraction();
    if (hadTarget && !this.interactionTarget && !this.hoverInteractionTarget) return;
    const selected = this.hoverInteractionTarget || this.interactionTarget;
    if (!selected) return;
    this.hoverInteractionTarget = null;
    this.hoverPose = null;
    if (selected.object) this.activateRoomFocus(selected.object, selected.distance);
    else if (selected.exhibit) this.activateExhibit(selected.exhibit, selected.memoryId, selected.content, selected.distance);
  }
  private pickCollectible() {
    const cabinet = this.interior.root.getObjectByName('glass-memory-display-cabinet');
    const collectibles = cabinet?.children.filter(child =>
      child.userData.supportSurface || child.userData.collectibleTarget) || [];
    if (!collectibles.length) return undefined;
    let content: THREE.Object3D | undefined = this.raycaster.intersectObjects(collectibles, true)
      .find(hit => !(hit.object instanceof THREE.Points))?.object;
    while (content && content.parent !== cabinet) content = content.parent || undefined;
    if (content?.userData.collectibleTarget) {
      const target = content.userData.collectibleTarget;
      content = cabinet?.children.find(child => child.name === target &&
        child.userData.supportSurface && child.userData.inspectable);
    }
    return content;
  }
  private collectibleDistance(content?: THREE.Object3D, obstruction?: THREE.Intersection | null) {
    if (!content) return Infinity;
    const targets = [content, ...(content.parent?.children.filter(child =>
      child.userData.collectibleTarget === content.name) || [])];
    const hit = this.raycaster.intersectObjects(targets, true)
      .find(candidate => !(candidate.object instanceof THREE.Points));
    if (obstruction === undefined) obstruction = this.pickVisibleRoomHit();
    if (!hit || (obstruction && obstruction.distance + 0.001 < hit.distance)) return Infinity;
    return hit.distance;
  }
  private describeRoomFocus(object: THREE.Object3D) {
    let owner: THREE.Object3D | null = object;
    while (owner && !owner.userData.roomFocus) owner = owner.parent;
    const labels: Record<string, string> = { 'winter-window': '窗边', 'upper-desk': '书桌', 'upper-mac': 'Mac笔记本',
      'basement-bed': '床边', 'basement-sofa': '阅读角', 'basement-chaise': '卧榻', 'basement-office': '地下室书桌' };
    return {
      name: object.userData.inspectName || (object.userData.albumBook ? '我们的相册' :
        object.userData.easterEgg ? object.userData.easterEgg === COMPUTER_EGG_ID ? '电脑' : '草稿纸' :
        labels[owner?.userData.roomFocus?.id] || '观察位置'),
      actionLabel: object.userData.albumBook ? '查看相册' : object.userData.easterEgg ? '打开查看' :
        object.userData.inspectable ? '拿起查看' : '',
    };
  }
  private activateRoomFocus(object: THREE.Object3D, distance = Infinity) {
    // 屏幕与纸张沿用主书桌的观察位置，先沿安全路线靠近再展开。
    let owner: THREE.Object3D | null = object;
    while (owner && !owner.userData.roomFocus) owner = owner.parent;
    if (!owner) return;
    const focus = owner.userData.roomFocus;
    const description = this.describeRoomFocus(object);
    const direct = Boolean(description.actionLabel) && distance <= 2 + 1e-6;
    if (direct) this.currentFocus.cancel();
    const state = direct ? 'detail' : this.currentFocus.request(focus.id, focus.position, focus.target);
    this.interactionTarget = { id: focus.id, object };
    this.setFocusInteraction(state, description.name, description.actionLabel);
    this.walking.clear();
    this.clearPointerGesture();
    if (state !== 'detail') return;
    if (object.userData.albumBook) {
      const selected = this.memories.photos()[0]?.record.id;
      if (selected)
        this.host.dispatchEvent(
          new CustomEvent('album-open', { detail: selected }),
        );
      return;
    }
    if (object.userData.easterEgg) {
      this.host.dispatchEvent(
        new CustomEvent('desk-easter-egg', {
          detail:
            object.userData.easterEgg === COMPUTER_EGG_ID
              ? 'computer'
              : 'papers',
        }),
      );
      return;
    }
    if (
      object.userData.inspectable &&
      this.showcase.open(object, object.userData.inspectName || '收藏')
    ) {
      this.viewingGift = true;
      this.controls.enabled = false;
      this.host.dataset.giftViewing = 'true';
      this.host.dispatchEvent(
        new CustomEvent('gift-view-change', {
          detail: object.userData.inspectName || '收藏',
        }),
      );
    }
  }
  private activateExhibit(id: string, memoryId?: string | null, chosen?: THREE.Object3D, distance = Infinity) {
    const photo = id === 'photos';
    const position = photo
      ? new THREE.Vector3(2.2, 1.85, -2.56)
      : new THREE.Vector3(3.9, 1.45, -1.4);
    const target = photo
      ? new THREE.Vector3(2.2, 2.15, -4.42)
      : new THREE.Vector3(5.3, 1.2, -1.4);
    const content = photo ? undefined : chosen || this.pickCollectible();
    if (!photo && !content) return;
    // 照片墙直接打开所点图片，不先移动镜头或停在相册封面。
    const direct = photo || (distance <= 2 + 1e-6 && Boolean(content));
    if (direct) this.exhibitFocus.cancel();
    const state = direct ? 'detail' : this.exhibitFocus.request(id, position, target);
    this.interactionTarget = { id, exhibit: id, memoryId, content };
    this.setFocusInteraction(state, photo ? '照片墙' : content?.userData.inspectName || '展柜收藏',
      photo ? '查看相册' : '拿起查看');
    this.walking.clear();
    this.clearPointerGesture();
    if (state !== 'detail') return;
    if (photo) {
      const selected = memoryId || this.memories.photos()[0]?.record.id;
      if (selected)
        this.host.dispatchEvent(
          new CustomEvent('memory-select', { detail: selected }),
        );
      return;
    }
    if (!content) return;
    const name =
      content.userData.inspectName ||
      (content.name.includes('camera')
        ? '老相机'
        : content.name.includes('globe')
          ? '雪景球'
          : '收藏手记');
    if (this.showcase.open(content, name)) {
      this.viewingGift = true;
      this.controls.enabled = false;
      this.host.dataset.giftViewing = 'true';
      this.host.dispatchEvent(
        new CustomEvent('gift-view-change', { detail: name }),
      );
    }
  }
  private onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || (!event.isPrimary && event.pointerType !== 'touch'))
      return;
    if (this.showcase.active && event.pointerType === 'touch') {
      this.previewTouches.set(
        event.pointerId,
        new THREE.Vector2(event.clientX, event.clientY),
      );
      this.renderer.domElement.setPointerCapture(event.pointerId);
      if (this.previewTouches.size > 1) {
        this.pointerDragged = true;
        this.previewPinch = this.previewTouchDistance();
        return;
      }
    }
    if (this.activePointer !== -1 && event.pointerId !== this.activePointer) return;
    this.pointerDragged = false;
    this.activePointer = event.pointerId;
    this.pointerGestureVersion++;
    this.pointerStart.set(event.clientX, event.clientY);
    this.showcasePointer.copy(this.pointerStart);
  };
  private onPointerUp = (event: PointerEvent) => {
    if (this.previewTouches.delete(event.pointerId)) {
      if (this.previewPinch > 0) this.pointerDragged = true;
      this.previewPinch = 0;
      const remaining = this.previewTouches.values().next().value;
      if (remaining) this.showcasePointer.copy(remaining);
    }
    if (event.pointerId !== this.activePointer) return;
    this.activePointer = -1;
    this.pointerGestureVersion++;
    if (
      event.button !== 0 ||
      this.pointerDragged ||
      this.pointerStart.distanceTo(
        new THREE.Vector2(event.clientX, event.clientY),
      ) >= 7
    )
      return;
    if (this.showcase.active) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      if (this.showcase.activateDetail(this.camera, pointer))
        this.host.dataset.giftDetailOpen = String(this.showcase.detailOpen);
      if (this.showcase.bookReading) this.publishBookReading();
      return;
    }
    if (
      !this.explorationEnabled ||
      this.presentation.blocked ||
      this.journey.busy ||
      this.floorJourney.busy ||
      this.showcase.active ||
      this.pendingGift ||
      this.currentFocus?.busy
    )
      return;
    const id = this.pickMemory(event);
    const action = this.pickAction();
    const roomHit = this.pickVisibleRoomHit();
    const exhibit = this.pickExhibit(roomHit);
    const room = this.pickRoomFocus(roomHit);
    if (
      room &&
      room.distance <= this.actionHitDistance &&
      room.distance <= (exhibit?.distance ?? Infinity) &&
      room.distance <= this.memoryHitDistance
    ) {
      this.activateRoomFocus(room.object, room.distance);
      return;
    }
    if (exhibit && exhibit.distance <= this.actionHitDistance) {
      const content = exhibit.id === 'photos' ? undefined : this.pickCollectible();
      this.activateExhibit(exhibit.id, id, content, exhibit.id === 'photos'
        ? this.memoryHitDistance : this.collectibleDistance(content, roomHit));
      return;
    }
    if (id && this.memoryHitDistance <= this.actionHitDistance &&
        (!this.inside || this.memoryHitDistance <= (roomHit?.distance ?? Infinity) + 0.001)) {
      this.host.dispatchEvent(new CustomEvent('memory-select', { detail: id }));
      return;
    }
    if (action === 'gift') {
      if (this.host.dataset.giftAssets === 'loading') return;
      const opened = this.world.gifts.toggle(this.hoveredGift);
      if (opened) {
        this.host.dataset.giftOpen = String(opened.open);
        this.host.dataset.giftName = opened.name;
        this.renderer.shadowMap.needsUpdate = true;
        this.pendingGift = opened.open ? opened.id : '';
        this.controls.enabled = !opened.open;
        this.walking.clear();
      }
    }
    if (action === 'basement-enter') this.setBasement(true);
    if (action === 'basement-exit') this.setBasement(false);
    if (action === 'enter') this.setInside(true);
    if (action === 'exit') this.setInside(false);
  };
  private hoveredGift = '';
  private pickAction():
    | 'enter'
    | 'exit'
    | 'gift'
    | 'basement-enter'
    | 'basement-exit'
    | null {
    this.actionHitDistance = Infinity;
    if (!this.inside) {
      const hits = this.raycaster.intersectObjects(
        [this.world.chalet.door.root, this.world.gifts.root],
        true,
      );
      this.actionHitDistance = hits[0]?.distance ?? Infinity;
      let hit: THREE.Object3D | null = hits[0]?.object || null;
      while (hit) {
        if (hit.userData.giftId !== undefined) {
          this.hoveredGift = String(hit.userData.giftId);
          return 'gift';
        }
        if (hit.userData.door) return 'enter';
        hit = hit.parent;
      }
      return null;
    }
    const hits = this.raycaster.intersectObjects(
      this.underground
        ? [this.basement.entrance]
        : [
            this.interior.fireplace.root,
            this.interior.door.root,
            this.basementAccess,
          ],
      true,
    );
    this.actionHitDistance = hits[0]?.distance ?? Infinity;
    let object: THREE.Object3D | null = hits[0]?.object || null;
    while (object) {
      if (object.userData.basementEnter) return 'basement-enter';
      if (object.userData.basementExit) return 'basement-exit';
      // 壁炉作为遮挡体保留；点砖或轻微拖动不会误关火，开关由明确图标触发。
      if (object.userData.fireplace) return null;
      if (object.userData.door) return 'exit';
      object = object.parent;
    }
    return null;
  }
  private onPointerMove = (event: PointerEvent) => {
    if (this.showcase.active && this.previewTouches.has(event.pointerId)) {
      this.previewTouches
        .get(event.pointerId)!
        .set(event.clientX, event.clientY);
      if (this.previewTouches.size > 1) {
        const distance = this.previewTouchDistance();
        if (this.previewPinch > 0)
          this.showcase.zoom(distance / this.previewPinch);
        this.previewPinch = distance;
        this.pointerDragged = true;
        return;
      }
    }
    if (
      event.pointerId === this.activePointer &&
      event.buttons &&
      this.pointerStart.distanceTo(
        new THREE.Vector2(event.clientX, event.clientY),
      ) >= 7
    )
      this.pointerDragged = true;
    if (this.showcase.active) {
      if (event.buttons === 1 && (event.pointerId === this.activePointer || this.previewTouches.has(event.pointerId))) {
        this.showcase.rotate(
          event.clientX - this.showcasePointer.x,
          event.clientY - this.showcasePointer.y,
        );
        this.showcasePointer.set(event.clientX, event.clientY);
      }
      const rect = this.renderer.domElement.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.renderer.domElement.style.cursor =
        event.buttons === 1
          ? 'grabbing'
          : this.showcase.canActivateDetail(this.camera, pointer)
            ? 'pointer'
            : 'grab';
      return;
    }
    if (!this.explorationEnabled || this.presentation.blocked || this.journey.busy || this.floorJourney.busy) return;
    if (this.currentFocus.busy) {
      this.renderer.domElement.style.cursor = 'wait';
      return;
    }
    if (event.buttons) {
      this.hoverInteractionTarget = null;
      this.hoverPose = null;
      this.journey.hoverDoor(false);
      this.basementAccess.userData.basementDoor?.setHover(false);
      if (this.interaction.phase === 'hover') this.publishInteraction({ ...IDLE_INTERACTION });
      this.renderer.domElement.style.cursor = event.buttons === 1 ? 'grabbing' : 'grab';
      return;
    }
    const id = this.pickMemory(event);
    const action = this.pickAction();
    // 同一事件共享遮挡命中；下一次指针事件仍重新扫描当前场景。
    const roomHit = this.pickVisibleRoomHit();
    const exhibit = this.pickExhibit(roomHit);
    const room = this.pickRoomFocus(roomHit);
    const memory =
      (id && this.memoryHitDistance <= this.actionHitDistance) ||
      (exhibit && exhibit.distance <= this.actionHitDistance) ||
      (room && room.distance <= this.actionHitDistance);
    this.journey.hoverDoor(
      !memory && (action === 'enter' || action === 'exit'),
    );
    this.basementAccess.userData.basementDoor?.setHover(
      !memory && action === 'basement-enter' && !this.floorJourney.busy,
    );
    this.renderer.domElement.style.cursor = memory || action ? 'pointer' : 'grab';
    if (!event.buttons) {
      const nearestRoom = room && room.distance <= this.actionHitDistance &&
        room.distance <= (exhibit?.distance ?? Infinity) && room.distance <= this.memoryHitDistance;
      const content = !nearestRoom && exhibit?.id !== 'photos' && exhibit ? this.pickCollectible() : undefined;
      const name = nearestRoom ? this.describeRoomFocus(room.object).name :
        exhibit && exhibit.distance <= this.actionHitDistance ? (exhibit.id === 'photos' ? '照片墙' : content?.userData.inspectName || '') : '';
      this.hoverInteractionTarget = nearestRoom
        ? { id: room.object.userData.roomFocus?.id || 'room', object: room.object, distance: room.distance }
        : exhibit && exhibit.distance <= this.actionHitDistance && (exhibit.id === 'photos' || content)
          ? { id: exhibit.id, exhibit: exhibit.id, memoryId: id, content,
              distance: exhibit.id === 'photos' ? this.memoryHitDistance : this.collectibleDistance(content, roomHit) } : null;
      this.hoverPose = this.hoverInteractionTarget
        ? { position: this.camera.position.clone(), target: this.controls.target.clone() } : null;
      const distance = this.hoverInteractionTarget?.distance ?? Infinity;
      const actionLabel = nearestRoom ? this.describeRoomFocus(room.object).actionLabel :
        exhibit?.id === 'photos' ? '查看相册' : '拿起查看';
      if (name) this.publishInteraction({ phase: 'hover', name, actionLabel: (!nearestRoom && exhibit?.id === 'photos') || distance <= 2 + 1e-6 ? actionLabel : '靠近' });
      else if (!this.interactionTarget) this.publishInteraction({ ...IDLE_INTERACTION });
    }
  };
  private previewTouchDistance() {
    const touches = [...this.previewTouches.values()];
    return touches.length > 1 ? touches[0].distanceTo(touches[1]) : 0;
  }
  private onPointerCancel = (event: PointerEvent) => {
    const ownedTouch = this.previewTouches.delete(event.pointerId);
    if (ownedTouch) {
      this.previewPinch = this.previewTouchDistance();
      const remaining = this.previewTouches.values().next().value;
      if (remaining) this.showcasePointer.copy(remaining);
      this.pointerDragged = true;
    }
    if (event.pointerId !== this.activePointer) return;
    this.activePointer = -1;
    this.pointerGestureVersion++;
    this.pointerDragged = true;
  };
  private onPointerCaptureLost = (event: PointerEvent) => {
    const version = this.pointerGestureVersion;
    const touch = this.previewTouches.get(event.pointerId);
    // 正常pointerup也会释放捕获；让点击先结束，再核对本次触点。
    queueMicrotask(() => {
      if (this.disposed || this.renderer.domElement.hasPointerCapture?.(event.pointerId)) return;
      // 另一指的取消会改变整体手势版本，仍需清理未替换的旧触点。
      if (touch ? this.previewTouches.get(event.pointerId) !== touch
        : version !== this.pointerGestureVersion) return;
      this.onPointerCancel(event);
    });
  };
  private clearPointerGesture() {
    const touches = [...this.previewTouches.keys()];
    this.activePointer = -1;
    this.pointerGestureVersion++;
    this.pointerDragged = true;
    this.previewTouches.clear();
    this.previewPinch = 0;
    this.roomLook.clear();
    for (const pointer of touches)
      if (this.renderer.domElement.hasPointerCapture?.(pointer))
        this.renderer.domElement.releasePointerCapture(pointer);
  }
  private onPointerLeave = (event?: PointerEvent) => {
    if (event?.relatedTarget instanceof Element && event.relatedTarget.closest('.exploration-badge')) return;
    this.hoverInteractionTarget = null;
    this.journey.hoverDoor(false);
    this.basementAccess.userData.basementDoor?.setHover(false);
    if (this.interaction.phase === 'hover') this.publishInteraction({ ...IDLE_INTERACTION });
  };
  private onExplorationBlur = () => {
    this.cancelInteraction();
    this.clearPointerGesture();
  };
  private syncAutoRotate() {
    this.controls.autoRotate = this.settings.rotation && !this.manualExploration &&
      this.explorationEnabled && this.controls.enabled && !this.inside &&
      !this.presentation.blocked && !this.journey.busy && !this.floorJourney.busy &&
      !this.showcase.active && !this.pendingGift && !this.currentFocus.busy;
  }
  private onContextLost = (event: Event) => {
    event.preventDefault();
    this.host.dispatchEvent(
      new CustomEvent('scene-error', {
        detail: '图形上下文已中断，请刷新页面重新进入场景。',
      }),
    );
  };
  private resize() {
    if (this.filmCaptureActive) return;
    const width = Math.max(this.host.clientWidth, 1);
    const height = Math.max(this.host.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.showcase.resize(this.camera);
    const ratio = pixelBudget(
      width,
      height,
      window.devicePixelRatio,
      this.budget.quality,
      this.softwareRendering,
    );
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(ratio * (this.softwareRendering ? 0.8 : 1));
    this.composer.setSize(width, height);
    this.defocus.resize(this.composer.readBuffer.width, this.composer.readBuffer.height);
    this.atmosphere.resize(height * ratio);
    this.host.dataset.pixelRatio = ratio.toFixed(2);
  }

  update(settings: SceneSettings) {
    if (settings.scattered !== this.settings.scattered) {
      this.scattering = true;
      this.lastShadow = 0;
    }
    this.renderer.shadowMap.needsUpdate = true;
    if (settings.rotation !== this.settings.rotation) this.manualExploration = false;
    this.settings = { ...settings };
    this.tree.setTheme(settings.theme);
    this.memories.setStyle(settings.frame);
    this.interior.setStyle(settings);
    this.basement.setStyle(settings);
    this.world.setWorld(settings.world);
    this.syncAutoRotate();
    this.snow.geometry.setDrawRange(
      0,
      Math.floor((settings.snow / 100) * 1600),
    );
    this.snow.visible = this.softwareRendering && settings.snow > 0 && !this.inside;
    this.bloom.strength = (settings.glow / 100) * 0.48;
    this.bloom.radius = 0.65;
    this.bloom.threshold = 1.05;
    this.tree.lightMaterial.emissiveIntensity = 1 + (settings.glow / 100) * 5;
    for (const light of this.tree.warmLights)
      light.intensity = (settings.glow / 100) * 6;
    const palette = NIGHT_PALETTES[settings.world];
    this.sky.material.uniforms.top.value.set(palette.top);
    this.sky.material.uniforms.bottom.value.set(palette.bottom);
    this.sky.material.uniforms.aurora.value =
      settings.world === 'aurora' ? 1 : 0;
    this.sky.material.uniforms.stars.value =
      settings.world === 'moonlight' || settings.world === 'aurora' ? 1 : 0.65;
    if (this.scene.fog instanceof THREE.FogExp2)
      this.scene.fog.color.set(palette.fog);
    this.keyLight.color.set(palette.key);
    this.keyLight.intensity = palette.intensity;
    this.renderer.toneMappingExposure = palette.exposure;
    this.ambient.intensity = palette.ambient;
    this.ambient.color.set('#9bbad4');
    this.rim.color.set('#89b3dd');
    this.rim.intensity = 0.38;
    this.scene.environmentIntensity = 0.11;
    if (this.inside) this.applyInteriorLighting();
    else {
      this.keyLight.visible = true;
      this.keyLight.castShadow = true;
      this.keyLight.position.set(-5, 11, 5);
      this.keyLight.target.position.set(0, 0, 0);
      this.keyLight.shadow.normalBias = 0.03;
      Object.assign(this.keyLight.shadow.camera, { left: -14, right: 14, top: 13, bottom: -13, far: 50 });
      this.keyLight.shadow.camera.updateProjectionMatrix();
    }
  }

  /** 地下室略增漫反射；上楼、下楼都立即恢复各自的光照状态。 */
  private applyInteriorLighting() {
    this.scene.environmentIntensity = this.underground ? 0.12 : 0.11;
    this.ambient.color.set('#fff0dc');
    this.ambient.intensity = this.underground ? 0.27 : 0.23;
    // 从真实窗侧打入低强度冷光，软家具背光面仍能读出织物和轮廓。
    this.keyLight.color.set(this.underground ? '#dbdce9' : '#bacbdc');
    this.keyLight.intensity = this.underground ? 0.28 : 0.48;
    this.keyLight.position.set(-5.3, this.underground ? 3.5 : 2.8, -0.8);
    this.keyLight.target.position.set(-0.8, 0.3, -1.8);
    this.keyLight.visible = true;
    this.keyLight.castShadow = !this.softwareRendering;
    this.keyLight.shadow.normalBias = 0.009;
    Object.assign(this.keyLight.shadow.camera, { left: -8, right: 8, top: 6, bottom: -6, far: 25 });
    this.keyLight.shadow.camera.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMappingExposure = this.underground ? 1.09 : 1.03;
    this.bloom.strength = 0.06;
  }

  private onVisibilityChange = () => {
    if (document.hidden) this.onExplorationBlur();
    // 后台暂停后重新建立帧基准，恢复时不跳过门槛或行走距离。
    this.last = 0;
    this.nextFrame = 0;
  };

  /** 雪场覆盖镜头前方；有限跟随速度让重收保持在透明体积边缘。 */
  private updateAtmosphereCenter(dt: number, snap = false) {
    this.camera.getWorldDirection(this.atmosphereCenterTarget);
    this.atmosphereCenterTarget.multiplyScalar(8).add(this.camera.position);
    this.atmosphereCenterTarget.y = 0;
    if (!this.atmosphereCenterReady || snap) {
      this.atmosphereCenter.copy(this.atmosphereCenterTarget);
      this.atmosphereCenterReady = true;
    } else {
      const distance = this.atmosphereCenter.distanceTo(this.atmosphereCenterTarget);
      const step = Number.isFinite(dt) ? Math.min(.04, Math.max(0, dt)) * 4 : 0;
      if (distance > 0) this.atmosphereCenter.lerp(this.atmosphereCenterTarget,
        Math.min(1, step / distance));
    }
    return this.atmosphereCenter;
  }

  private animate = (timestamp: number) => {
    if (this.disposed) return;
    if (this.renderingDeferred) {
      this.last = this.nextFrame = 0;
      return;
    }
    // 图片详情打开时保留最后一帧，供半透明背景柔化；暂停重复三维绘制。
    if (document.querySelector('dialog.exam-viewer[open]')) {
      this.last = 0;
      this.nextFrame = 0;
      return;
    }
    if (document.hidden) return;
    const deadline = frameDeadline(this.nextFrame, timestamp);
    if (deadline === null) return;
    if (this.startupTrace?.has('first-submit-end'))
      this.startupTrace.mark('visible-frame-after-submit');
    // 降低分辨率时仍保留输入与相机的 60Hz 更新，不突然切到30帧手感。
    this.nextFrame = deadline;
    if (!this.last) this.budget.resetWindow(timestamp);
    const frameInterval = this.last ? Math.max(0, timestamp - this.last) : 16;
    this.frameHealth.sample(frameInterval);
    const animationDt = frameInterval / 1000;
    const dt = Math.min(animationDt, 0.04);
    this.last = timestamp;
    this.elapsed += animationDt;
    const renderStart = performance.now();
    this.presentation.update(animationDt);
    this.syncAutoRotate();
    const walkingMoved = this.walking.update(dt);
    if (walkingMoved) this.roomLook.cancelMotion();
    this.roomLook.update(dt, this.reducedMotion.matches);
    this.currentFocus.update(animationDt, this.reducedMotion.matches);
    this.syncInteraction();
    if (!this.inside && this.controls.autoRotate) this.controls.update();
    else this.camera.lookAt(this.controls.target);
    this.sky.material.uniforms.time.value = this.elapsed;
    this.journey.update(animationDt);
    const basementDoor = this.basementAccess.userData.basementDoor;
    basementDoor?.setTravelling(this.floorJourney.busy && !this.underground);
    if (this.inside && !this.underground) {
      basementDoor?.update(animationDt, this.reducedMotion.matches);
      this.host.dataset.basementDoorOpen = (
        basementDoor?.openness ?? 0
      ).toFixed(3);
    }
    this.floorJourney.update(animationDt);
    if (this.inside) {
      if (this.underground) this.basement.update(this.elapsed, this.reducedMotion.matches);
      else this.interior.update(this.elapsed, this.reducedMotion.matches);
      if (!this.journey.busy && !this.floorJourney.busy) {
        const bounds = this.underground ? BASEMENT_BOUNDS : UPPER_BOUNDS;
        const limits = {
          x: [bounds.minX, bounds.maxX],
          y: [0.9, this.underground ? 4.3 : 3.3],
          z: [bounds.minZ, bounds.maxZ],
        };
        for (const axis of ['x', 'y', 'z'] as const) {
          const clamped = THREE.MathUtils.clamp(
            this.camera.position[axis],
            limits[axis][0],
            limits[axis][1],
          );
          this.controls.target[axis] += clamped - this.camera.position[axis];
          this.camera.position[axis] = clamped;
        }
      }
    } else this.world.update(this.elapsed);
    const door = this.world.chalet.door;
    const cameraDoorChanged = !Number.isFinite(this.cameraDoorOpenness) || Math.abs(door.openness - this.cameraDoorOpenness) > 1e-5;
    if (cameraDoorChanged) {
      this.cameraDoorBox.setFromObject(door.leaf);
      this.cameraDoorOpenness = door.openness;
    }
    let cameraGiftsChanged = false;
    this.world.gifts.items.forEach((item, index) => {
      if (Number.isFinite(this.cameraGiftProgress[index]) && Math.abs(item.progress - this.cameraGiftProgress[index]) <= 1e-5) return;
      this.cameraGiftBoxes[index].setFromObject(item.root);
      this.cameraGiftProgress[index] = item.progress;
      cameraGiftsChanged = true;
    });
    const zone = this.underground ? 2 : this.inside ? 1 : 0;
    const controlled = !this.presentation.blocked && !this.journey.busy && !this.floorJourney.busy &&
      !this.showcase.active && !this.pendingGift && !this.currentFocus.busy;
    if (controlled && (zone !== this.lastCameraZone || this.camera.position.distanceToSquared(this.lastCameraPose) > 1e-12 || (!this.inside && (cameraDoorChanged || cameraGiftsChanged)))) {
      const desired = this.camera.position.clone();
      if (!this.inside) desired.y = Math.max(desired.y, this.world.groundHeight(desired.x, desired.z) + .6);
      const from = zone === this.lastCameraZone ? this.lastCameraPose : desired;
      const safe = constrainCameraMove(from, desired, this.cameraObstacles[zone], this.inside ? .2 : .23);
      if (this.inside || this.manualExploration || walkingMoved)
        this.controls.target.add(safe.clone().sub(this.camera.position));
      this.camera.position.copy(safe);
      this.camera.lookAt(this.controls.target);
    }
    this.lastCameraPose.copy(this.camera.position);
    this.lastCameraZone = controlled ? zone : -1;
    if (this.pendingGift) {
      const item = this.world.gifts.items[Number(this.pendingGift)];
      if (item?.open && item.progress > 0.6) {
        const opened = this.showcase.open(
          item.content,
          item.root.userData.giftName,
        );
        this.pendingGift = '';
        this.viewingGift = opened;
        this.controls.enabled = !opened;
        this.host.dataset.giftViewing = String(opened);
        if (opened)
          this.host.dispatchEvent(
            new CustomEvent('gift-view-change', { detail: this.showcase.name }),
          );
      }
    }
    this.showcase.update(animationDt, this.reducedMotion.matches);
    this.atmosphere.update(this.elapsed, this.underground ? 2 : this.inside ? 1 : 0,
      this.settings.snow, this.reducedMotion.matches, !this.softwareRendering,
      this.updateAtmosphereCenter(dt));
    if (this.viewingGift && !this.showcase.active) {
      this.viewingGift = false;
      this.controls.enabled = true;
      this.host.dataset.giftViewing = 'false';
    }
    this.memories.update(this.elapsed);
    const positions = this.snow.geometry.attributes.position;
    if (this.softwareRendering && this.settings.snow > 0 && !this.inside) {
      if (this.snowSimulation.update(
        positions.array as Float32Array,
        this.snow.geometry.drawRange.count,
        this.atmosphere.visualTime,
        false,
      )) positions.needsUpdate = true;
    }
    const scattered = this.settings.scattered;
    const settling = 1 - Math.exp(-animationDt * 3);
    let ornamentsMoving = false;
    for (const ornament of this.tree.ornaments) {
      const target = scattered ? ornament.away : ornament.home;
      ornamentsMoving ||=
        ornament.object.position.distanceToSquared(target) > 0.00001;
      ornament.object.position.lerp(target, settling);
      if (scattered) ornament.object.rotation.y += animationDt * 0.3;
    }
    const targetOpacity = scattered ? 0.15 : 1;
    const foliage = this.tree.needles.material as THREE.MeshStandardMaterial;
    foliage.opacity +=
      (targetOpacity - foliage.opacity) * settling;
    const frost = this.tree.frosted.material as THREE.MeshStandardMaterial;
    frost.opacity = foliage.opacity;
    const branches = this.tree.foliage.material as THREE.MeshStandardMaterial;
    branches.opacity = foliage.opacity;
    const fading = foliage.opacity < 0.995;
    for (const material of [foliage, frost, branches]) {
      if (material.transparent !== fading) {
        material.transparent = fading;
        material.needsUpdate = true;
      }
    }
    this.ornamentInstances.update(scattered || ornamentsMoving);
    this.scattering = ornamentsMoving;
    this.tree.star.rotation.y = Math.sin(this.elapsed * 0.35) * 0.2;
    const doorChanged =
      Math.abs(Number(this.host.dataset.doorOpen || 0) - this.lastDoorShadow) >
      0.02;
    const basementDoorChanged =
      Math.abs(
        Number(this.host.dataset.basementDoorOpen || 0) -
          this.lastBasementShadow,
      ) > 0.02;
    const movingShadow =
      doorChanged ||
      basementDoorChanged ||
      this.journey.busy ||
      this.floorJourney.busy ||
      this.scattering ||
      this.world.gifts.items.some(
        item => Math.abs(item.progress - Number(item.open)) > 0.001,
      );
    if (movingShadow && timestamp - this.lastShadow > 140) {
      this.renderer.shadowMap.needsUpdate = true;
      this.lastShadow = timestamp;
      this.lastDoorShadow = Number(this.host.dataset.doorOpen || 0);
      this.lastBasementShadow = Number(this.host.dataset.basementDoorOpen || 0);
    }
    this.renderer.info.reset();
    this.renderScene();
    const cpuMs = performance.now() - renderStart;
    this.cpuTotal += cpuMs;
    this.cpuSamples++;
    const measurement = this.budget.sample(
      Math.max(frameInterval, cpuMs),
      timestamp,
    );
    if (measurement?.changed) this.resize();
    if (timestamp - this.lastStats > 2000) {
      this.lastStats = timestamp;
      this.host.dataset.drawCalls = String(this.renderer.info.render.calls);
      this.host.dataset.triangles = String(this.renderer.info.render.triangles);
      this.host.dataset.renderCpuMs = (this.cpuTotal / this.cpuSamples).toFixed(
        1,
      );
      this.host.dataset.frameMs = (
        measurement?.average || frameInterval
      ).toFixed(1);
      this.cpuTotal = this.cpuSamples = 0;
      this.host.dataset.quality = this.budget.quality.toFixed(2);
      const health = this.frameHealth.snapshot();
      this.host.dataset.frameP50 = health.p50.toFixed(1);
      this.host.dataset.frameP95 = health.p95.toFixed(1);
      this.host.dataset.frameP99 = health.p99.toFixed(1);
      this.host.dataset.longFrames = String(health.longFrames);
      this.host.dataset.atmosphere = this.softwareRendering ? 'cpu-fallback' : 'gpu-layered';
      if (this.staticModelBatches) {
        this.host.dataset.staticMatrixUpdates = String(this.staticModelBatches.stats.matrixUpdates);
        this.host.dataset.staticMatrixSkips = String(this.staticModelBatches.stats.matrixSkips);
      }
    }
  };

  private renderScene(highTreeDetail = false) {
    this.treeSphereLod?.update(this.camera, this.renderer.domElement.height,
      highTreeDetail || this.filmCaptureActive || this.scattering || this.settings.scattered);
    const firstSubmit = this.startupTrace && !this.startupTrace.has('first-submit-start');
    if (firstSubmit) this.startupTrace?.mark('first-submit-start');
    this.defocus.setActive(this.showcase.active);
    renderWithVisibleMatrices(this.scene, () => {
      if (!this.inside) {
        const detail = highTreeDetail || this.filmCaptureActive;
        this.neighbourhood?.userData.updateCloudModels?.(this.camera, detail);
        this.distantVillage?.userData.updateSpatialVisibility?.(this.camera, detail);
      }
      this.composer.render();
      if (this.showcase.active) {
        this.renderer.autoClear = false;
        this.renderer.clearDepth();
        this.camera.layers.set(1);
        try {
          this.renderer.render(this.scene, this.camera);
        } finally {
          this.camera.layers.set(0);
          this.renderer.autoClear = true;
        }
      }
    });
    if (this.pendingRoomRender && this.roomAssetsReady && this.inside && !this.journey.busy) {
      this.pendingRoomRender = false;
      this.host.dispatchEvent(new CustomEvent('room-rendered'));
    }
    if (firstSubmit) this.startupTrace?.mark('first-submit-end');
    if (!this.filmCaptureActive) this.warmup.start();
  }
  private onShowcaseWheel = (event: WheelEvent) => {
    if (!this.showcase.active) return;
    event.preventDefault();
    event.stopPropagation();
    if (!Number.isFinite(event.deltaY) || event.deltaY === 0) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2
      ? Math.max(1, this.renderer.domElement.clientHeight) : 1;
    // 等量滚轮手势共享对数增量；仅防指数溢出，缩放边界由详情模型统一约束。
    this.showcase.zoom(
      Math.exp(THREE.MathUtils.clamp(-event.deltaY * unit * 0.002, -20, 20)),
    );
  };
  private onGiftKey = (event: KeyboardEvent) => {
    const input = (event.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable], dialog');
    if (input || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape' && !document.fullscreenElement &&
        (this.journey.busy || this.floorJourney.busy)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (this.journey.busy) this.journey.cancel();
      else this.floorJourney.cancel();
      this.pendingRoomRender = false;
      this.clearPointerGesture();
      this.walking.clear();
      this.currentFocus.clear();
      return;
    }
    if (event.key === 'Escape' && (this.currentFocus.busy || this.interactionTarget)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.cancelInteraction();
      return;
    }
    if (!this.showcase.active) {
      if (['w', 'a', 's', 'd'].includes(event.key.toLowerCase()) && this.interaction.phase === 'hover') {
        this.hoverInteractionTarget = null;
        this.publishInteraction({ ...IDLE_INTERACTION });
      }
      if (event.key.toLowerCase() === 'e' && !event.repeat && this.explorationEnabled &&
          !this.presentation.blocked && !this.journey.busy && !this.floorJourney.busy && !this.pendingGift) {
        event.preventDefault();
        if (this.interactionTarget || this.hoverInteractionTarget) this.activateInteraction();
        else {
          const rect = this.renderer.domElement.getBoundingClientRect();
          const pointer = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 } as PointerEvent;
          const id = this.pickMemory(pointer);
          this.pickAction();
          const roomHit = this.pickVisibleRoomHit();
          const exhibit = this.pickExhibit(roomHit);
          const room = this.pickRoomFocus(roomHit);
          if (room && room.distance <= this.actionHitDistance && room.distance <= (exhibit?.distance ?? Infinity) && room.distance <= this.memoryHitDistance)
            this.activateRoomFocus(room.object, room.distance);
          else if (exhibit && exhibit.distance <= this.actionHitDistance) {
            const content = exhibit.id === 'photos' ? undefined : this.pickCollectible();
            this.activateExhibit(exhibit.id, id, content, exhibit.id === 'photos'
              ? this.memoryHitDistance : this.collectibleDistance(content, roomHit));
          }
        }
      }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const target = event.target as HTMLElement | null;
      if (
        !event.repeat &&
        !target?.closest?.('button, input, textarea, select') &&
        this.showcase.toggleDetail()
      ) {
        event.preventDefault();
        this.host.dataset.giftDetailOpen = String(this.showcase.detailOpen);
        if (this.showcase.bookReading) this.publishBookReading();
      }
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.closeGiftView();
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      if (this.showcase.bookReading?.open) { this.turnGiftBook(event.key === 'ArrowLeft' ? -1 : 1); return; }
      this.showcase.rotate(event.key === 'ArrowLeft' ? -25 : 25, 0);
    }
  };
  getGiftBookState() { return this.showcase.bookReading; }
  private publishBookReading() {
    this.host.dispatchEvent(new CustomEvent('gift-book-change', {
      detail: this.showcase.bookReading, bubbles: true,
    }));
  }
  toggleGiftBook() {
    if (this.showcase.bookReading && this.showcase.toggleDetail()) this.publishBookReading();
  }
  turnGiftBook(direction: number) {
    if (this.showcase.turnBookSpread(direction)) this.publishBookReading();
  }
  closeGiftView() {
    this.clearPointerGesture();
    this.showcase.close();
    // 关闭按钮与详情图层同步结束，下一次点击无需等待不可见的淡出计时。
    this.showcase.update(0, true);
    this.viewingGift = false;
    this.controls.enabled = !this.presentation.blocked && !this.journey.busy && !this.floorJourney.busy;
    this.cancelInteraction();
    this.host.dataset.giftViewing = 'false';
    this.host.dataset.giftDetailOpen = 'false';
    this.host.dispatchEvent(
      new CustomEvent('gift-view-change', { detail: null }),
    );
  }
  rotateGift(direction: number) {
    this.showcase.rotate(direction * 32, 0);
  }
  zoomGift(factor: number) {
    this.showcase.zoom(factor);
  }
  setBasement(value: boolean) {
    if (
      this.presentation.blocked ||
      !this.inside ||
      value === this.underground ||
      this.journey.busy ||
      this.floorJourney.busy ||
      this.showcase.active
    )
      return;
    this.walking.clear();
    this.cancelInteraction();
    this.exhibitFocus.clear();
    this.basementFocus.clear();
    this.clearPointerGesture();
    this.floorJourney.request(value);
    this.basementAccess.userData.basementDoor?.setTravelling(
      value && this.floorJourney.busy,
    );
  }
  private switchFloor(value: boolean) {
    this.cancelInteraction();
    this.exhibitFocus.clear();
    this.basementFocus.clear();
    this.clearPointerGesture();
    this.underground = value;
    this.interior.root.visible = !value;
    this.basement.root.visible = value;
    this.walking.clear();
    this.walking.setInteriorObstacles(
      value ? this.basement.root : this.interior.root,
      value ? BASEMENT_BOUNDS : UPPER_BOUNDS,
    );
    this.controls.maxDistance = value ? 14 : 11;
    this.camera.fov = value ? 68 : this.host.clientWidth < 700 ? 82 : 65;
    this.camera.updateProjectionMatrix();
    this.showcase.resize(this.camera);
    this.renderer.shadowMap.needsUpdate = true;
    this.applyInteriorLighting();
  }

  resetView() {
    this.cancelInteraction();
    this.exhibitFocus.clear();
    this.basementFocus.clear();
    this.clearPointerGesture();
    if (this.presentation.blocked || this.journey.busy || this.floorJourney.busy || this.showcase.active)
      return;
    this.controls.enabled = true;
    this.manualExploration = false;
    this.lastCameraZone = -1;
    this.camera.position.copy(
      this.underground
        ? this.basement.spawnPosition
        : this.inside
          ? this.host.clientWidth < 700 ? UPPER_MOBILE_REST_POSITION : UPPER_REST_POSITION
          : this.restingCamera,
    );
    this.controls.target.copy(
      this.underground
        ? this.basement.spawnTarget
        : this.inside
          ? this.host.clientWidth < 700 ? UPPER_MOBILE_REST_TARGET : UPPER_REST_TARGET
          : this.restingTarget,
    );
    this.controls.update();
  }
  pushDoor() {
    if (this.presentation.blocked || this.underground || this.floorJourney.busy || this.showcase.active)
      return;
    this.journey.pushDoor();
    if (!this.inside) this.lastCameraZone = -1;
  }
  setInside(value: boolean) {
    if (this.presentation.blocked || this.floorJourney.busy || this.showcase.active || this.pendingGift)
      return;
    if (this.underground && !value) {
      this.setBasement(false);
      return;
    }
    this.cancelInteraction();
    this.exhibitFocus.clear();
    this.basementFocus.clear();
    this.clearPointerGesture();
    this.journey.request(value);
  }
  get startupDiagnosticsEnabled() { return Boolean(this.startupTrace); }
  get requiresPreparedRendering() { return this.softwareRendering; }
  recordStartup(name: string) {
    this.startupTrace?.mark(name);
    if (name === 'assets-error') {
      this.startupTrace?.dispose();
      this.photoStartupTrace?.dispose();
    }
  }
  deferRendering(value: boolean) {
    if (!this.filmCaptureActive) {
      this.renderingDeferred = value;
      if (!value) this.startupTrace?.mark('rendering-allowed');
    }
  }
  holdPresentation(value: boolean) { if (!this.filmCaptureActive) this.presentation.hold(value); }
  get canReplayArrival() {
    return !this.inside && !this.journey.busy && !this.floorJourney.busy &&
      !this.showcase.active && !this.pendingGift && !this.currentFocus.busy &&
      !this.presentation.changing && !document.querySelector('dialog[open]');
  }
  beginArrival(complete: () => void) {
    if (!this.canReplayArrival) return false;
    return this.presentation.arrive(complete);
  }
  finishArrival() { this.presentation.finishArrival(); }
  presentSettings(settings: SceneSettings) {
    if (this.journey.busy || this.floorJourney.busy || this.showcase.active || this.pendingGift || this.currentFocus.busy) {
      this.update(settings);
      return;
    }
    if (this.presentation.changing || settings.world !== this.settings.world || settings.theme !== this.settings.theme) {
      this.presentation.change(() => this.update(settings), '换一盏冬夜的光');
    } else this.update(settings);
  }
  private switchRoom(value: boolean) {
    this.cancelInteraction();
    this.exhibitFocus.clear();
    this.basementFocus.clear();
    this.clearPointerGesture();
    this.walking.clear();
    this.renderer.shadowMap.needsUpdate = true;
    this.inside = value;
    this.pendingRoomRender = value;
    this.basementAccess.userData.basementDoor?.setHover(false);
    this.basementAccess.userData.basementDoor?.setTravelling(false);
    this.underground = false;
    this.basement.root.visible = false;
    this.host.dataset.level = value ? 'interior' : 'exterior';
    this.world.root.visible =
      this.tree.root.visible =
      this.sky.visible =
        !value;
    this.interior.root.visible = value;
    this.rim.visible = !value;
    this.scene.fog = value ? null : new THREE.FogExp2('#142335', 0.025);
    this.camera.fov = value ? (this.host.clientWidth < 700 ? 82 : 65) : this.host.clientWidth < 700 ? 66 : 43;
    this.camera.updateProjectionMatrix();
    this.showcase.resize(this.camera);
    this.controls.enablePan = false;
    this.controls.enableRotate = false;
    this.controls.enableZoom = false;
    this.controls.minDistance = value ? 0.6 : 1;
    this.controls.maxDistance = value ? 11 : 34;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI - 0.08;
    this.controls.minAzimuthAngle = -Infinity;
    this.controls.maxAzimuthAngle = Infinity;
    this.controls.enabled = false;
    this.update(this.settings);
  }
  setFireBurning(value: boolean) {
    this.interior.fireplace.setBurning(value);
    this.world.chalet.setBurning(value);
  }
  private syncPhotoWall() {
    this.interior.wall.setPhotos(this.memories.photos());
  }
  zoom(amount: number) {
    this.roomLook.step((1 - amount) * 2.5);
  }

  async addPhoto(
    file: File,
    example = false,
    fit: 'cover' | 'contain' = 'cover',
    updateWall = true,
    sourceURL?: string,
    photoStartup?: PhotoStartupContext,
  ) {
    const record = await (photoStartup
      ? this.memories.add(file, example, undefined, fit, sourceURL, photoStartup)
      : this.memories.add(file, example, undefined, fit, sourceURL));
    if (updateWall) this.syncPhotoWall();
    return record;
  }
  randomizeTreePhotos() {
    this.memories.randomizeTreePhotos();
    this.syncPhotoWall();
  }
  async addPhotoAt(file: File, point: { x: number; y: number }) {
    if (this.inside) return this.addPhoto(file);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const screen = new THREE.Vector2(
      ((point.x - rect.left) / rect.width) * 2 - 1,
      (-(point.y - rect.top) / rect.height) * 2 + 1,
    );
    const branch = this.tree.branchData.reduce((closest, candidate) => {
      const distance = (b: typeof candidate) => {
        const p = b.end.clone().project(this.camera);
        return screen.distanceTo(new THREE.Vector2(p.x, p.y));
      };
      return distance(candidate) < distance(closest) ? candidate : closest;
    });
    const record = await this.memories.add(file, false, {
      position: branch.end.clone(),
      angle: branch.angle,
    });
    this.syncPhotoWall();
    return record;
  }
  async replacePhoto(id: string, file: File) {
    const record = await this.memories.replace(id, file);
    this.syncPhotoWall();
    return record;
  }
  updatePhotoStory(id: string, story: string) {
    this.memories.updateStory(id, story);
    this.syncPhotoWall();
  }
  removePhoto(id: string) {
    this.memories.remove(id);
    this.syncPhotoWall();
  }
  clearPhotos() {
    this.memories.clear();
    this.syncPhotoWall();
  }
  focusPhoto(id: string) {
    const object = this.memories.root.children.find(
      child => child.userData.memoryId === id,
    );
    if (!object) return;
    const position = object.getWorldPosition(new THREE.Vector3());
    position.y += object.getObjectByName('tree-photo-frame')?.position.y ?? -0.65;
    const outward = new THREE.Vector3(position.x, 0, position.z)
      .normalize()
      .multiplyScalar(3.2);
    this.camera.position
      .copy(position)
      .add(outward)
      .add(new THREE.Vector3(0, 0.35, 0));
    this.controls.target.copy(position);
    this.lastCameraZone = -1;
    this.controls.update();
  }

  capture(): Promise<Blob> {
    return new Promise((resolve, reject) => {
      let releaseTreeDetail: (() => void) | undefined;
      let releaseAntialias: (() => void) | undefined;
      let restoreSize = false;
      const previousAspect = this.camera.aspect;
      try {
        if (this.disposed) throw new Error('场景已关闭');
        if (this.filmCaptureActive) throw new Error('运镜结束后再保存画面');
        if (this.journey.busy || this.floorJourney.busy)
          throw new Error('移动完成后再保存画面');
        releaseTreeDetail = this.treeSphereLod?.holdHighDetail();
        const { width, height } = stillFrameSize(this.host.clientWidth, this.host.clientHeight);
        restoreSize = true;
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(width, height, false);
        this.composer.setPixelRatio(1);
        this.composer.setSize(width, height);
        this.defocus.resize(width, height);
        this.atmosphere.resize(height);
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        releaseAntialias = holdCaptureAntialias(this.renderer, this.composer, this.softwareRendering);
        // 单次高清保存不依赖RAF；toBlob在调用时取得当前画布快照。
        this.renderScene(true);
        this.renderer.domElement.toBlob(
          blob => (blob ? resolve(blob) : reject(new Error('画面导出失败'))),
          'image/png',
        );
      } catch (cause) {
        reject(cause);
      } finally {
        try {
          releaseAntialias?.();
          if (restoreSize) {
            this.resize();
            this.camera.aspect = previousAspect;
            this.camera.updateProjectionMatrix();
          }
        } finally {
          releaseTreeDetail?.();
        }
      }
    });
  }

  /** 审阅用离线高清运镜，结束后恢复同一个场景和原观察位置。 */
  beginFilmCapture(width = 1920, height = 1080) {
    if (this.disposed || this.filmCaptureActive || !this.roomAssetsReady ||
        this.presentation.changing || this.presentation.arriving || this.journey.busy ||
        this.floorJourney.busy || this.currentFocus.busy || this.showcase.active ||
        this.pendingGift || document.querySelector('dialog[open]'))
      throw new Error('场景就绪且观察结束后再开始运镜');
    const previous = {
      inside: this.inside, underground: this.underground,
      position: this.camera.position.clone(), target: this.controls.target.clone(),
      fov: this.camera.fov, elapsed: this.elapsed,
      enabled: this.controls.enabled, autoRotate: this.controls.autoRotate,
      manual: this.manualExploration, deferred: this.renderingDeferred,
      atmosphereTime: this.atmosphere.visualTime,
      atmosphereCenter: this.atmosphereCenter.clone(),
      atmosphereCenterReady: this.atmosphereCenterReady,
      snowPositions: this.softwareRendering
        ? (this.snow.geometry.attributes.position.array as Float32Array).slice() : undefined,
      exploration: this.explorationEnabled, pendingRender: this.pendingRoomRender,
      pointerEvents: this.host.style.pointerEvents,
      door: this.world.chalet.door.openness,
      indoorDoor: this.interior.door.openness,
    };
    const releaseTreeDetail = this.treeSphereLod?.holdHighDetail();
    this.filmCaptureActive = this.renderingDeferred = true;
    this.setExplorationEnabled(false);
    this.controls.enabled = this.controls.autoRotate = false;
    this.host.style.pointerEvents = 'none';
    let previousFilmTime = 0;
    let filmItem = '', filmYaw = 0, filmTurnedBook = false;
    let releaseAntialias: (() => void) | undefined;
    const restore = () => {
      try {
        if (this.showcase.active) {
          this.showcase.close();
          this.showcase.update(0, true);
        }
        this.switchRoom(previous.inside);
        if (previous.underground) this.switchFloor(true);
        this.camera.position.copy(previous.position);
        this.controls.target.copy(previous.target);
        this.camera.fov = previous.fov;
        this.camera.lookAt(previous.target);
        this.elapsed = previous.elapsed;
        this.atmosphereCenter.copy(previous.atmosphereCenter);
        this.atmosphereCenterReady = previous.atmosphereCenterReady;
        this.atmosphere.seek(previous.atmosphereTime,
          previous.underground ? 2 : previous.inside ? 1 : 0,
          this.settings.snow, !this.softwareRendering, this.atmosphereCenter);
        // 摄影结束即刻恢复各层时间，原先暂停RAF时也能直接保存同一画面。
        this.sky.material.uniforms.time.value = previous.elapsed;
        this.world.seek(previous.elapsed);
        this.interior.update(previous.elapsed, this.reducedMotion.matches);
        this.basement.update(previous.elapsed, this.reducedMotion.matches);
        this.memories.update(previous.elapsed);
        this.tree.star.rotation.y = Math.sin(previous.elapsed * .35) * .2;
        if (previous.snowPositions) {
          const positions = this.snow.geometry.attributes.position;
          (positions.array as Float32Array).set(previous.snowPositions);
          positions.needsUpdate = true;
        }
        this.atmosphere.update(previous.elapsed, previous.underground ? 2 : previous.inside ? 1 : 0,
          this.settings.snow, this.reducedMotion.matches, !this.softwareRendering,
          this.atmosphereCenter);
      } finally {
        this.manualExploration = previous.manual;
        this.controls.enabled = previous.enabled;
        this.controls.autoRotate = previous.autoRotate;
        this.renderingDeferred = previous.deferred;
        this.explorationEnabled = previous.exploration;
        this.pendingRoomRender = previous.pendingRender;
        this.host.style.pointerEvents = previous.pointerEvents;
        this.filmCaptureActive = false;
        this.filmCapture = null;
        this.last = this.nextFrame = 0;
        this.lastCameraZone = -1;
        try {
          releaseAntialias?.();
          this.world.chalet.door.setOpen(previous.door);
          this.world.chalet.door.update(0, true);
          this.interior.door.setOpen(previous.indoorDoor);
          this.interior.door.update(0, true);
          this.resize();
        } finally { releaseTreeDetail?.(); }
      }
    };
    try {
      this.filmCapture = new SceneFilmCapture({
        renderer: this.renderer, composer: this.composer, camera: this.camera,
        apply: (frame, time) => {
          const inside = frame.zone !== 'exterior';
          if (inside !== this.inside) this.switchRoom(inside);
          if (inside && (frame.zone === 'basement') !== this.underground)
            this.switchFloor(frame.zone === 'basement');
          this.camera.position.set(...frame.position);
          this.controls.target.set(...frame.target);
          this.camera.fov = frame.fov;
          this.camera.updateProjectionMatrix();
          this.camera.lookAt(this.controls.target);
          this.elapsed = previous.elapsed + Math.max(0, time);
          this.atmosphere.resize(height);
          this.atmosphere.seek(previous.atmosphereTime + Math.max(0, time),
            frame.zone === 'basement' ? 2 : inside ? 1 : 0,
            this.settings.snow, !this.softwareRendering, this.updateAtmosphereCenter(0, true));
          // 详情只在全黑换镜时更换；连续帧复用同一模型和原材质。
          const filmDt = Math.max(0, Math.min(.05, time - previousFilmTime));
          previousFilmTime = time;
          if ((frame.inspect ?? '') !== filmItem) {
            this.showcase.close(); this.showcase.update(0, true);
            filmItem = frame.inspect ?? ''; filmYaw = 0; filmTurnedBook = false;
            if (filmItem) {
              const collectible = (inside && this.underground ? this.basement.root : this.interior.root).getObjectByName(filmItem);
              if (!collectible) throw new Error(`影片物品缺失：${filmItem}`);
              this.showcase.resize(this.camera);
              if (!this.showcase.open(collectible, collectible.userData.inspectName ?? filmItem))
                throw new Error(`影片详情无法打开：${filmItem}`);
              this.showcase.update(0, true);
            }
          }
          if (filmItem) {
            const sway = filmItem.includes('scarf') ? .26 * Math.sin(frame.shotProgress * Math.PI * 4) : 0;
            const yaw = frame.inspectYaw + sway;
            this.showcase.rotate((yaw - filmYaw) / .008, 0); filmYaw = yaw;
            if (frame.detailAction && frame.shotProgress >= .32 && !this.showcase.detailOpen)
              this.showcase.toggleDetail();
            if (frame.detailAction === 'open-book' && frame.shotProgress >= .72 && !filmTurnedBook)
              filmTurnedBook = this.showcase.turnBookSpread(1);
            this.showcase.update(filmDt, false);
          }
          const openness = frame.doorOpen ? frame.shotProgress : previous.door;
          this.world.chalet.door.setOpen(openness); this.world.chalet.door.update(0, true);
          this.interior.door.setOpen(openness); this.interior.door.update(0, true);
          this.sky.material.uniforms.time.value = this.elapsed;
          if (inside) {
            if (this.underground) this.basement.update(this.elapsed, this.reducedMotion.matches);
            else this.interior.update(this.elapsed, this.reducedMotion.matches);
          } else {
            this.world.seek(this.elapsed);
            this.memories.update(this.elapsed);
            const positions = this.snow.geometry.attributes.position;
            if (this.snowSimulation.update(positions.array as Float32Array,
                this.snow.geometry.drawRange.count, previous.atmosphereTime + Math.max(0, time), false))
              positions.needsUpdate = true;
            this.tree.star.rotation.y = Math.sin(this.elapsed * .35) * .2;
          }
          this.renderer.info.reset();
        },
        render: () => this.renderScene(), restore,
      }, width, height);
      releaseAntialias = holdCaptureAntialias(this.renderer, this.composer, this.softwareRendering);
      this.defocus.resize(width, height);
      return this.filmCapture;
    } catch (cause) { restore(); throw cause; }
  }

  createPresetPreviews(): Record<string, string> {
    const previous = { ...this.settings };
    const position = this.camera.position.clone();
    const target = this.controls.target.clone();
    const ratio = this.renderer.getPixelRatio();
    const covers: Record<string, string> = {};
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 168;
    const ctx = canvas.getContext('2d');
    if (!ctx) return covers;
    try {
      this.renderer.setPixelRatio(0.5);
      this.composer.setPixelRatio(0.5);
      this.resetView();
      for (const preset of PRESETS) {
        this.update(preset.settings);
        this.composer.render();
        ctx.drawImage(this.renderer.domElement, 0, 0, 256, 168);
        covers[preset.id] = canvas.toDataURL('image/jpeg', 0.8);
      }
    } finally {
      this.renderer.setPixelRatio(ratio);
      this.composer.setPixelRatio(ratio);
      this.update(previous);
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.controls.update();
      this.composer.render();
    }
    return covers;
  }

  dispose() {
    if (this.disposed) return;
    try {
      this.filmCapture?.close();
    } finally {
      this.staticNeedleBatch?.dispose();
      this.treeSphereLod?.dispose();
      try { this.naturalFootprints?.restore(); }
      catch { /* 保留第三方材质接管，继续释放其余场景资源。 */ }
      this.groundHaze?.dispose();
      try { this.scopedMaterialFinish?.restore(); }
      catch { /* 第三方接管材质时继续释放场景。 */ }
      try { this.snowMicroSurface?.restore(); }
      catch { /* 自有雪材质归还失败时保留实际持有者。 */ }
      try { this.snowShell?.restore(); }
      catch { /* 保留第三方几何替换，继续释放其余场景资源。 */ }
      try { this.forestSilhouette?.restore(); }
      catch { /* 第三方接管资源时继续销毁场景；安装器保留其资源并等待归还。 */ }
      this.disposed = true;
      this.neighbourhood?.userData.disposeCloudModels?.();
      this.distantVillage?.userData.restoreSpatialVisibility?.();
      this.staticModelBatches?.restore();
      if (this.staticModelBatches)
        for (const geometry of this.staticModelBatches.retired) this.retiredGeometry.add(geometry);
      this.startupTrace?.dispose();
      this.photoStartupTrace?.dispose();
      const warmupStopped = this.warmup.cancel();
      this.renderer.setAnimationLoop(null);
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
      this.observer.disconnect();
      this.journey.dispose();
      this.floorJourney.dispose();
      this.presentation.dispose();
      window.removeEventListener('keydown', this.onGiftKey, true);
      window.removeEventListener('blur', this.onExplorationBlur);
      this.exhibitFocus.clear();
      this.basementFocus.clear();
      this.clearPointerGesture();
      this.walking.dispose();
      this.roomLook.dispose();
      this.controls.dispose();
      this.renderer.domElement.removeEventListener(
        'pointerdown',
        this.onPointerDown,
      );
      this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp);
      this.renderer.domElement.removeEventListener(
        'pointercancel',
        this.onPointerCancel,
      );
      this.renderer.domElement.removeEventListener('lostpointercapture', this.onPointerCaptureLost);
      this.renderer.domElement.removeEventListener('wheel', this.onShowcaseWheel);
      this.renderer.domElement.removeEventListener(
        'pointermove',
        this.onPointerMove,
      );
      this.renderer.domElement.removeEventListener(
        'pointerleave',
        this.onPointerLeave,
      );
      this.renderer.domElement.removeEventListener(
        'webglcontextlost',
        this.onContextLost,
      );
      this.renderer.domElement.remove();
      void warmupStopped.then(() => {
        this.showcase.dispose();
        this.memories.dispose();
        disposeObject(this.scene, this.retiredGeometry, { closeImageBitmaps: true });
        this.environment.dispose();
        disposeSceneCompositor(this.composer);
        this.renderer.dispose();
      });
    }
  }
}
