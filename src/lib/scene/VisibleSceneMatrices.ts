import { Object3D, type Scene } from 'three';

/** 只优化渲染前的遍历；显式空间查询仍使用 Three.js 的原公开方法。 */
function updateVisibleMatrices(object: Object3D, force: boolean) {
  if (!object.visible) {
    // 隐藏期间父节点可能移动；首次显现必须传播到全部后代。
    object.matrixWorldNeedsUpdate = true;
    return;
  }
  if (object.updateMatrixWorld !== Object3D.prototype.updateMatrixWorld) {
    // Camera、SkinnedMesh 及自定义对象还有逆矩阵等职责，保留原实现。
    object.updateMatrixWorld(force);
    return;
  }
  if (object.matrixAutoUpdate) object.updateMatrix();
  if (object.matrixWorldNeedsUpdate || force) {
    if (object.matrixWorldAutoUpdate) {
      if (object.parent === null) object.matrixWorld.copy(object.matrix);
      else object.matrixWorld.multiplyMatrices(object.parent.matrixWorld, object.matrix);
    }
    object.matrixWorldNeedsUpdate = false;
    force = true;
  }
  for (const child of object.children) updateVisibleMatrices(child, force);
}

/** 提交画面期间避免 renderer 再次全树更新；正常、异常及嵌套调用均恢复。 */
export function renderWithVisibleMatrices<T>(scene: Scene, render: () => T): T {
  if (!scene.matrixWorldAutoUpdate) return render();
  updateVisibleMatrices(scene, false);
  scene.matrixWorldAutoUpdate = false;
  try {
    return render();
  } finally {
    scene.matrixWorldAutoUpdate = true;
  }
}
