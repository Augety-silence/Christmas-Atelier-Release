import type * as THREE from 'three';

type Controls = {
  target: THREE.Vector3;
  enabled: boolean;
  autoRotate?: boolean;
  enableDamping?: boolean;
  update?: () => unknown;
};
export type JourneyControlState = Pick<Controls, 'enabled' | 'autoRotate' | 'enableDamping'>;

/** 动画拥有控制期间暂停自动旋转和阻尼，归还时恢复原来的锁。 */
export function holdJourneyControls(controls: Controls): JourneyControlState {
  const previous = { enabled: controls.enabled, autoRotate: controls.autoRotate, enableDamping: controls.enableDamping };
  controls.enabled = false;
  if (previous.autoRotate !== undefined) controls.autoRotate = false;
  if (previous.enableDamping !== undefined) controls.enableDamping = false;
  return previous;
}

export function releaseJourneyControls(camera: THREE.Camera, controls: Controls, previous: JourneyControlState) {
  const position = camera.position.clone(), target = controls.target.clone(), orientation = camera.quaternion.clone();
  try {
    // 消费旧Orbit输入；重新提交动画姿态，下一帧不会被残余阻尼拉离安全站位。
    controls.update?.();
  } finally {
    camera.position.copy(position); controls.target.copy(target); camera.quaternion.copy(orientation);
    controls.enabled = previous.enabled;
    if (previous.autoRotate !== undefined) controls.autoRotate = previous.autoRotate;
    if (previous.enableDamping !== undefined) controls.enableDamping = previous.enableDamping;
  }
}
