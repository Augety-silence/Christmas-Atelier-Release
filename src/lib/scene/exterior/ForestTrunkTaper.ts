import * as THREE from 'three';

const TOP_RADIUS = .022;

function sameValues(a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

/** 仅返回景观树干收尖候选；不挂载、不写源几何或任何实例矩阵。 */
export function createForestTrunkTaper(source: THREE.CylinderGeometry) {
  const p = source.parameters;
  if (p.radiusTop !== .055 || p.radiusBottom !== .14 || p.height !== 5.55 || p.radialSegments !== 32
    || p.heightSegments !== 1 || p.openEnded || p.thetaStart !== 0 || p.thetaLength !== Math.PI * 2)
    throw new Error('收尖候选仅适用于原景观树干CylinderGeometry(.055,.14,5.55,32)');
  const sourcePosition = source.attributes.position;
  const sourceUv = source.attributes.uv, sourceIndex = source.index;
  if (!(sourcePosition instanceof THREE.BufferAttribute) || !sourceUv || !sourceIndex
    || sourcePosition.count !== 196 || sourceIndex.count !== 384)
    throw new Error('收尖候选需要原196顶点/128三角的树干网格');
  const geometry = new THREE.CylinderGeometry(TOP_RADIUS, .14, 5.55, 32);
  const candidateIndex = geometry.index;
  const sourceBounds = new THREE.Box3().setFromBufferAttribute(sourcePosition);
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  if (!candidateIndex || !sameValues(sourceUv.array, geometry.attributes.uv.array)
    || !sameValues(sourceIndex.array, candidateIndex.array)
    || !geometry.boundingBox?.equals(sourceBounds)) {
    geometry.dispose();
    throw new Error('收尖候选无法保持原UV/index/包围盒');
  }
  geometry.name = 'landscape-fir-trunk-taper-candidate';
  geometry.userData.forestTrunkTaper = { status: 'unattached-candidate', sourceGeometry: source.uuid,
    originalTopRadius: p.radiusTop, topRadius: TOP_RADIUS, bottomRadius: p.radiusBottom, height: p.height,
    vertices: 196, triangles: 128, sameBoundingBox: true, sameUvAndIndex: true,
    newMeshMaterialTextureAndLight: 0 };
  return geometry;
}
