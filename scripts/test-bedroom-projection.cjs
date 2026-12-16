const assert = require('node:assert/strict');
const POSTER_COUNT = 12;
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const basement = load('src/lib/scene/Basement.ts').createBasement();
  const root = basement.root;
  root.updateWorldMatrix(true, true);
  const projector = root.getObjectByName('bedroom-projector');
  const screenGroup = root.getObjectByName(
    'bedroom-projection-on-original-wall',
  );
  const beam = root.getObjectByName('bedroom-projection-beam');
  const screen = root.getObjectByName('bedroom-zootopia-projection');
  const bed = root.getObjectByName('basement-bed');
  assert(projector && screenGroup && beam && screen && bed);
  assert.equal(root.getObjectByName('bedroom-projection-wall'), undefined);
  assert.equal(root.getObjectByName('bedroom-projection-partition'), undefined);
  assert.equal(
    screenGroup.children.filter(object => object.isMesh).length,
    1,
    '原墙只附加一层投影图像，不再造人工墙或支撑板',
  );
  for (const object of [projector, screenGroup, beam])
    object.traverse(item =>
      assert(!item.userData.walkObstacle, '图像和光束不扩大家具碰撞体'),
    );

  const lens = projector.getObjectByName('projector-visible-lens');
  const origin = lens.getWorldPosition(new THREE.Vector3());
  const target = screen.getWorldPosition(new THREE.Vector3());
  const axis = new THREE.Vector3(0, 0, 1).applyQuaternion(
    lens.getWorldQuaternion(new THREE.Quaternion()),
  );
  assert(
    axis.dot(target.clone().sub(origin).normalize()) > 0.99999,
    '镜头真实光轴指向投屏中心',
  );
  assert(
    new THREE.Vector3(0, 0, 1).applyQuaternion(
      screen.getWorldQuaternion(new THREE.Quaternion()),
    ).z < -0.999,
    '南墙画面面向床和屋内',
  );
  assert(
    Math.abs(
      screen.geometry.parameters.width / screen.geometry.parameters.height -
        16 / 9,
    ) < 1e-8,
  );
  assert.equal(target.z, 5.949);
  assert(
    target.y - screen.geometry.parameters.height / 2 > 1.1,
    '画幅完全位于墙裙上方',
  );
  assert(
    target.y + screen.geometry.parameters.height / 2 < basement.ceilingHeight,
  );
  const wallMeshes = [];
  root.traverse(object => {
    if (
      object.isMesh &&
      object.material.name === 'basement-continuous-wood-wall'
    )
      wallMeshes.push(object);
  });
  // Raycaster构造器会保留传入的origin引用；用set避免后续采样改写画面中心。
  const ray = new THREE.Raycaster();
  ray.set(target, new THREE.Vector3(0, 0, 1));
  ray.near = 0;
  ray.far = 0.03;
  const hits = ray.intersectObjects(wallMeshes);
  assert(hits.length, '投影画面后方是楼梯门旁的实际南墙');
  assert(
    Math.abs(hits[0].distance - 0.011) < 1e-5,
    '图像与真实墙面保留11mm实距，避开深度冲突',
  );
  const bedForward = new THREE.Vector3(0, 0, 1).applyQuaternion(
    bed.getWorldQuaternion(new THREE.Quaternion()),
  );
  assert(bedForward.z > 0.999, '床头朝北、床尾朝南墙投屏，躺下无需反向扭头');
  assert(bed.scale.x >= 1 && bed.scale.z >= 1, '床恢复较大的完整尺度');

  const projectorBounds = new THREE.Box3().setFromObject(projector, true);
  assert(
    projectorBounds.max.y - projectorBounds.min.y <= 0.67,
    '支架机身高度自然',
  );
  const nightstands = root.children.filter(
    object => object.name === 'basement-nightstand',
  );
  const supportStand = nightstands.find(stand => {
    const bounds = new THREE.Box3().setFromObject(stand, true);
    return bounds.min.x < projectorBounds.min.x && bounds.max.x > projectorBounds.max.x &&
      bounds.min.z < projectorBounds.min.z && bounds.max.z > projectorBounds.max.z;
  });
  assert(supportStand, '投影仪保留在右侧床边柜内');
  const supportParts = supportStand.children.filter(part => part.isMesh);
  ray.near = 0;
  ray.far = .08;
  ray.set(projector.position.clone().add(new THREE.Vector3(0, .04, 0)), new THREE.Vector3(0, -1, 0));
  const centreSupport = ray.intersectObjects(supportParts, false)[0];
  assert(centreSupport, '投影支撑使用真实合批柜面');
  const supportHeight = centreSupport.point.y;
  assert(Math.abs(projectorBounds.min.y - supportHeight) < 1e-6,
    '脚架实物底面贴住随柜子调整后的实际桌面');
  assert(Math.abs(projector.userData.supportSurfaceY - supportHeight) < 1e-6,
    '投影仪承托元数据与柜面一致');
  for (const u of [-.09, 0, .09]) for (const v of [-.06, .06]) {
    const footPoint = projector.localToWorld(new THREE.Vector3(u, 0, -.12 + v));
    ray.set(footPoint.clone().add(new THREE.Vector3(0, .04, 0)), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObjects(supportParts, false)[0];
    assert(hit && Math.abs(footPoint.y - hit.point.y) < 1e-6,
      '脚架底板六点均由实际圆角柜面承托');
  }
  assert(
    nightstands.some(stand => {
      const bounds = new THREE.Box3().setFromObject(stand, true);
      return (
        bounds.min.x < projectorBounds.min.x &&
        bounds.max.x > projectorBounds.max.x &&
        bounds.min.z < projectorBounds.min.z &&
        bounds.max.z > projectorBounds.max.z
      );
    }),
    '整个机身都落在真实床边柜的支撑范围内',
  );
  assert(origin.y > 1.18 && origin.y < 1.25, '透镜抬高后不擦被子');
  assert(lens.material.emissiveIntensity > 0, '可见透镜为光束的实际发光源');

  const projectionParts = new Set();
  projector.traverse(object => projectionParts.add(object));
  const occluders = [];
  root.traverse(object => {
    if (
      object.isMesh &&
      object !== screen &&
      object !== beam &&
      !projectionParts.has(object)
    )
      occluders.push(object);
  });
  // 检查画幅25×15个采样点及四角，使用真正床体与织物面片求交。
  for (let x = 0; x <= 24; x++) {
    for (let y = 0; y <= 14; y++) {
      const point = target
        .clone()
        .add(
          new THREE.Vector3(
            (x / 24 - 0.5) * screen.geometry.parameters.width,
            (y / 14 - 0.5) * screen.geometry.parameters.height,
            0,
          ),
        );
      const direction = point.sub(origin);
      ray.set(origin, direction.clone().normalize());
      ray.near = 0;
      ray.far = direction.length();
      assert.equal(
        ray.intersectObject(bed, true).length,
        0,
        `实际床体和被子不截断投影光路(${x},${y})`,
      );
      const obstruction = ray.intersectObjects(occluders, false);
      assert.equal(
        obstruction.length,
        0,
        `家具和灯具不截断原墙投影(${x},${y})：${obstruction[0]?.object.name}`,
      );
    }
  }
  assert(beam.material.isShaderMaterial, '软光束使用连续渐变材质');
  assert(
    beam.material.fragmentShader.includes('smoothstep'),
    '光束边缘连续衰减，不呈现硬三角面',
  );
  assert(beam.material.uniforms.strength.value <= 0.03);
  assert.equal(beam.material.depthWrite, false);
  assert.equal(
    beam.geometry.attributes.uv.count,
    beam.geometry.attributes.position.count,
  );

  let meshes = 0;
  let triangles = 0;
  for (const object of [projector, screenGroup, beam])
    object.traverse(item => {
      if (!item.isMesh) return;
      meshes++;
      triangles +=
        ((item.geometry.index?.count ??
          item.geometry.attributes.position.count) /
          3) *
        (item.isInstancedMesh ? item.count : 1);
      for (const value of item.geometry.attributes.position.array)
        assert(Number.isFinite(value));
    });
  assert(meshes <= 20, `新增网格${meshes}受控`);
  assert(triangles <= 12000, `新增三角面${triangles}受控`);
  const {
    posterFrameAt,
    posterFrameNeedsPaint,
    createPosterProjectionTexture,
  } = load('src/lib/scene/basement/BedroomProjection.ts');
  for (let index = 0; index < POSTER_COUNT; index++) {
    assert.equal(
      posterFrameAt(index * 8 + 1).index,
      index,
      '十二张画面依序显示',
    );
    assert.equal(
      posterFrameAt(index * 8 + 7.4).nextIndex,
      (index + 1) % POSTER_COUNT,
    );
    assert(
      Math.abs(posterFrameAt(index * 8 + 7.4).blend - 0.5) < 1e-10,
      '1.2秒交叉淡化',
    );
  }
  assert.equal(posterFrameAt(96).index, 0, '第十二张之后循环第一张');
  assert.equal(posterFrameAt(137).index, 5, '慢帧跳转按绝对时间计算');
  assert.equal(posterFrameAt(-3).index, 0);
  assert.equal(posterFrameAt(Number.NaN).index, 0);
  assert.equal(posterFrameAt(7.4, 1).blend, 0, '仅一张成功载入时保持静态');
  assert.equal(
    posterFrameNeedsPaint(posterFrameAt(1), posterFrameAt(6)),
    false,
    '静止段不重新上传',
  );
  assert.equal(
    posterFrameNeedsPaint(posterFrameAt(7.1), posterFrameAt(7.1001)),
    false,
    '淡化段12FPS节流',
  );
  assert.equal(
    posterFrameNeedsPaint(posterFrameAt(7.1), posterFrameAt(7.2)),
    true,
  );
  const makeImages = () => {
    const captured = [];
    const controller = createPosterProjectionTexture(() => {
      const image = {
        width: 1280,
        height: 720,
        naturalWidth: 1280,
        naturalHeight: 720,
      };
      captured.push(image);
      return image;
    });
    return { captured, controller };
  };
  const { captured, controller } = makeImages();
  assert.equal(captured.length, POSTER_COUNT, '十二张素材仅创建十二个图片实例');
  captured.forEach(image => image.onload());
  const identity = controller.texture;
  assert.equal(identity.generateMipmaps, false, '淡化期间不重建多级纹理');
  assert.equal(identity.minFilter, THREE.LinearFilter, '柔化画面使用线性采样');
  const stableVersion = identity.version;
  for (let step = 1; step < 680; step++) controller.update(step / 100);
  assert.equal(identity.version, stableVersion, '稳定显示的680帧不增加上传');
  for (let step = 680; step < 800; step++) controller.update(step / 100);
  assert(identity.version - stableVersion <= 15, '1.2秒淡化上传不超过15帧');
  controller.update(8);
  assert.equal(identity.userData.posterIndex, 1);
  assert.equal(identity.userData.currentIndex, 1);
  assert.equal(identity.userData.nextIndex, 2);
  assert.equal(identity.userData.loadedCount, POSTER_COUNT);
  assert.equal(identity.userData.errorCount, 0);
  assert.equal(identity.userData.posterSources.length, POSTER_COUNT);
  controller.update(137);
  assert.equal(identity.userData.posterIndex, 5);
  assert.equal(controller.texture, identity, '所有海报复用同一CanvasTexture');
  for (let index = 0; index < POSTER_COUNT; index++) {
    controller.update(index * 8 + 1);
    assert.equal(identity.userData.currentIndex, index, '真实纹理完整轮播十二张');
    controller.update(index * 8 + 7.4);
    assert.equal(identity.userData.nextIndex, (index + 1) % POSTER_COUNT);
    assert(Math.abs(identity.userData.blend - 0.5) < 1e-10);
  }
  controller.update(96);
  assert.equal(identity.userData.currentIndex, 0, '真实纹理96秒返回第一张');
  const failed = makeImages();
  failed.captured[0].onerror();
  failed.captured[2].onload();
  assert.equal(
    failed.controller.texture.userData.posterCount,
    1,
    '失败海报被跳过',
  );
  assert.equal(
    failed.controller.texture.userData.currentIndex,
    2,
    '诊断保留成功海报的原素材序号',
  );
  assert.equal(failed.controller.texture.userData.errorCount, 1);
  const failedVersion = failed.controller.texture.version;
  failed.controller.update(137);
  assert.equal(
    failed.controller.texture.version,
    failedVersion,
    '剩余一张不反复上传',
  );
  const allFailed = makeImages();
  allFailed.captured.forEach(image => image.onerror());
  const emptyVersion = allFailed.controller.texture.version;
  allFailed.controller.update(137);
  assert.equal(
    allFailed.controller.texture.version,
    emptyVersion,
    '全部失败保留暖底且不崩溃',
  );
  assert.equal(allFailed.controller.texture.userData.posterCount, 0);
  assert.equal(allFailed.controller.texture.userData.errorCount, POSTER_COUNT);
  const invalid = makeImages();
  Object.assign(invalid.captured[0], {
    width: 0,
    height: 0,
    naturalWidth: 0,
    naturalHeight: 0,
  });
  assert.doesNotThrow(() => invalid.captured[0].onload());
  assert.equal(invalid.controller.texture.userData.errorCount, 1);
  assert.equal(
    invalid.controller.texture.userData.loadedCount,
    0,
    '无法解码的图片不作为成功画面占据轮播位置',
  );
  const unmounted = makeImages();
  const lateLoad = unmounted.captured[0].onload;
  const lateError = unmounted.captured[1].onerror;
  const disposedVersion = unmounted.controller.texture.version;
  unmounted.controller.texture.dispose();
  unmounted.captured.forEach(image => {
    assert.equal(image.onload, null);
    assert.equal(image.onerror, null);
  });
  lateLoad();
  lateError();
  unmounted.controller.update(137);
  assert.equal(
    unmounted.controller.texture.version,
    disposedVersion,
    '释放后已排队的回调及更新不重新上传纹理',
  );
  assert.equal(unmounted.controller.texture.userData.loadedCount, 0);
  const loadedVersion = identity.version;
  const lateLoadedCallback = captured[0].onload;
  identity.dispose();
  lateLoadedCallback();
  controller.update(160);
  assert.equal(
    identity.version,
    loadedVersion,
    '已载入投影释放后不重新分配GPU纹理',
  );
  const projectedTexture = screen.material.map;
  assert.equal(
    projectedTexture.userData.posterCount,
    0,
    '几何审计环境不虚构图片加载',
  );

  console.log(
    `南墙投影、375条实际光路、十二张画面96秒循环、淡化限帧与纹理复用验证通过（${meshes} meshes / ${Math.round(triangles)} triangles）`,
  );
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
