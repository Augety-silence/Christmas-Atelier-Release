import * as THREE from 'three';
import type { FloatingOrnament } from './tree';

// 保留编排对象作动画骨架，共享几何和材质的饰物只提交一个实例批次。
export class OrnamentInstances {
  private batches: Array<{
    mesh: THREE.InstancedMesh;
    sources: Array<{ ornament: THREE.Object3D; part: THREE.Mesh }>;
  }> = [];
  private matrix = new THREE.Matrix4();
  private pending = true;
  readonly originalDraws: number;
  readonly batchedDraws: number;
  constructor(private root: THREE.Group, ornaments: FloatingOrnament[]) {
    const groups = new Map<
      string,
      Array<{ ornament: THREE.Object3D; part: THREE.Mesh }>
    >();
    for (const { object } of ornaments) {
      for (const child of object.children) {
        if (!(child instanceof THREE.Mesh) || Array.isArray(child.material))
          continue;
        const key = `${child.geometry.uuid}:${child.material.uuid}`;
        const group = groups.get(key) || [];
        group.push({ ornament: object, part: child });
        groups.set(key, group);
      }
      root.remove(object);
    }
    this.originalDraws = [...groups.values()].reduce(
      (sum, group) => sum + group.length,
      0,
    );
    for (const sources of groups.values()) {
      const part = sources[0].part;
      const mesh = new THREE.InstancedMesh(
        part.geometry,
        part.material,
        sources.length,
      );
      mesh.name = 'animated-ornament-batch';
      mesh.castShadow = part.castShadow;
      mesh.receiveShadow = part.receiveShadow;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // 饰物可从树枝散开；小批次避免每帧重新计算边界盒。
      mesh.frustumCulled = false;
      root.add(mesh);
      this.batches.push({ mesh, sources });
    }
    this.batchedDraws = this.batches.length;
    this.update();
  }
  update(changed = true): boolean {
    this.pending ||= changed;
    // 隐藏期间保留最后一次变动，重新看见树时补传，静止帧不重算矩阵。
    if (!this.pending || !this.root.visible) return false;
    for (const { mesh, sources } of this.batches) {
      sources.forEach(({ ornament, part }, index) => {
        ornament.updateMatrix();
        part.updateMatrix();
        this.matrix.multiplyMatrices(ornament.matrix, part.matrix);
        mesh.setMatrixAt(index, this.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.pending = false;
    return true;
  }
}
