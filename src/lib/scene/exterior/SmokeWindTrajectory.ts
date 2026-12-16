import * as THREE from 'three';
import { atmosphereAt } from '../cpuAtmosphere';

const activeSmokeTargets = new WeakSet<object>();
const activeWorldTargets = new WeakSet<object>();

/** 零时刻以前按初始静风预热，保留原先已有年龄的烟团。 */
function windIntegral(time: number) {
  if (time < 0) return { x: time * .18, z: 0 };
  const field = atmosphereAt(time);
  return { x: field.driftX, z: field.driftZ };
}

/** 只改变水平输运；原6⅔秒周期、高度、颤动、大小与透明度保持。 */
export function sampleSmokeWindTrajectory(time: number, index: number, chimneyX: number) {
  if (!Number.isFinite(time) || time < 0 || !Number.isInteger(index) || index < 0 || index >= 9 || !Number.isFinite(chimneyX))
    throw new Error('烟团候选需要有限非负时间、原9团索引和有限烟囱位置。');
  const phase = (time * .15 + index / 9) % 1;
  const age = phase / .15, birth = time - age;
  const now = windIntegral(time), previous = windIntegral(birth);
  return {
    phase, age, birth,
    x: chimneyX + (now.x - previous.x) * .45 + Math.sin(phase * 2 + index) * .08,
    y: 5.9 + phase * 2.6,
    z: -.7 + phase * .2 + (now.z - previous.z) * .45,
    scale: .28 + phase * .9,
    opacity: Math.sin(Math.PI * phase) * .13,
  };
}

/** 可恢复的临时安装，只接管原烟团；不修改工厂、灯、照片或运行时钟。 */
export function installSmokeWindTrajectory(chalet: { root: THREE.Group; update: (time: number) => void }, chimneyX: number) {
  const smoke = chalet.root.getObjectByName('chalet-chimney-smoke');
  const puffs = smoke?.children as THREE.Sprite[] | undefined;
  if (!smoke || !puffs || puffs.length !== 9 || puffs.some(p => !p.isSprite) || !Number.isFinite(chimneyX))
    throw new Error('烟团候选需要原烟囱9个Sprite。');
  if (activeSmokeTargets.has(chalet)) throw new Error('烟团候选已有接管，必须先释放。');
  const before = puffs.map(p => ({ position: p.position.clone(), scale: p.scale.clone(), opacity: p.material.opacity }));
  const descriptor = Object.getOwnPropertyDescriptor(chalet, 'update');
  const original = chalet.update;
  let disposed = false;
  const update = function(this: typeof chalet, time: number) {
    if (disposed) { original.call(this, time); return; }
    if (!Number.isFinite(time) || time < 0) throw new Error('烟团候选需要有限非负时间。');
    original.call(this, time);
    puffs.forEach((puff, index) => {
      const sample = sampleSmokeWindTrajectory(time, index, chimneyX);
      puff.position.set(sample.x, sample.y, sample.z);
      puff.scale.setScalar(sample.scale); puff.material.opacity = sample.opacity;
    });
  };
  activeSmokeTargets.add(chalet);
  chalet.update = update;
  return { update, dispose(preserveState = false) {
    if (disposed) return; disposed = true;
    activeSmokeTargets.delete(chalet);
    // 后来的接管者拥有最终状态；本候选只恢复仍归自身所有的调用入口。
    if (chalet.update !== update) return;
    if (descriptor) Object.defineProperty(chalet, 'update', descriptor); else delete (chalet as Partial<typeof chalet>).update;
    if (!preserveState) puffs.forEach((puff, i) => { puff.position.copy(before[i].position); puff.scale.copy(before[i].scale); puff.material.opacity = before[i].opacity; });
  } };
}

/** createLandscape已捕获原烟函数，真实探索与摄影必须从返回world的两个入口接管。 */
export function installWorldSmokeWindTrajectory(world: {
  chalet: Parameters<typeof installSmokeWindTrajectory>[0];
  update: (time: number) => void;
  seek: (time: number) => void;
}, chimneyX: number) {
  if (activeWorldTargets.has(world)) throw new Error('烟团候选已有接管，必须先释放。');
  const descriptors = { update: Object.getOwnPropertyDescriptor(world, 'update'), seek: Object.getOwnPropertyDescriptor(world, 'seek') };
  const originals = { update: world.update, seek: world.seek };
  const installed = installSmokeWindTrajectory(world.chalet, chimneyX);
  let disposed = false;
  const wrap = (original: (time: number) => void) => function(this: typeof world, time: number) {
    if (disposed) { original.call(this, time); return; }
    if (!Number.isFinite(time) || time < 0) throw new Error('烟团候选需要有限非负时间。');
    original.call(this, time);
    installed.update.call(world.chalet, time);
  };
  const update = wrap(originals.update), seek = wrap(originals.seek);
  activeWorldTargets.add(world);
  world.update = update; world.seek = seek;
  return { dispose() {
    if (disposed) return; disposed = true;
    activeWorldTargets.delete(world);
    const ownUpdate = world.update === update, ownSeek = world.seek === seek;
    for (const key of ['update', 'seek'] as const) {
      if (world[key] !== (key === 'update' ? update : seek)) continue;
      const descriptor = descriptors[key];
      if (descriptor) Object.defineProperty(world, key, descriptor); else delete (world as Partial<typeof world>)[key];
    }
    installed.dispose(!(ownUpdate && ownSeek));
  } };
}
