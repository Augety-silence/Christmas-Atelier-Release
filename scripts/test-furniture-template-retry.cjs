const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const furniture = load('src/lib/scene/home/ImportedFurniture.ts');
  const { disposeObject } = load('src/lib/scene/materials.ts');
  const originalLoad = THREE.ImageLoader.prototype.loadAsync;
  const requests = [];
  THREE.ImageLoader.prototype.loadAsync = function (url) {
    return new Promise((resolve, reject) => requests.push({ url, resolve, reject }));
  };
  const mesh = root => {
    let found;
    root.traverse(object => { if (!found && object.isMesh) found = object; });
    return found;
  };
  const watch = root => root.ready.then(() => ({ loaded: true }), error => ({ error }));
  const image = generation => ({ width: 1024, height: 1024, generation });
  try {
    const dry = furniture.createModernSofa('dry', false);
    await dry.ready;
    const dryMaterial = mesh(dry).material, dryGeometry = mesh(dry).geometry;
    assert.equal(requests.length, 0, 'geometry-only工厂保持零图片请求');
    const failedRoots = ['failed-a', 'failed-b', 'failed-c'].map(name => furniture.createModernSofa(name, true));
    const failedResults = failedRoots.map(watch), oldBatch = requests.slice();
    assert.equal(oldBatch.length, 3, '三个同款实例共享一次三张素材请求');
    const oldMaterial = mesh(failedRoots[0]).material;
    let automaticDisposes = 0;
    oldMaterial.addEventListener('dispose', () => automaticDisposes++);
    for (const root of failedRoots) {
      assert.equal(mesh(root).material, oldMaterial);
      assert.equal(mesh(root).geometry, mesh(failedRoots[0]).geometry);
    }
    failedRoots[1].position.x = 3;
    assert.equal(failedRoots[0].position.x, 0, '共享素材仍保持独立位置');
    const other = furniture.createModernLounge('independent-asset', .94, true);
    const otherResult = watch(other), otherBatch = requests.slice(oldBatch.length);
    const firstError = new Error('controlled first sofa image failure');
    oldBatch[0].reject(firstError);
    otherBatch.forEach(request => request.resolve(image('other-success')));
    const outcomes = await Promise.all(failedResults);
    assert(outcomes.every(result => result.error === firstError), '每个共享实例保留原ready拒绝');
    for (const root of failedRoots) {
      assert.equal(root.userData.importedFurniture.status, 'error');
      assert(root.userData.importedFurniture.error.includes(firstError.message));
      assert.equal(root.userData.assetDisposed, undefined, '失败不等于显式销毁');
    }
    assert.equal(automaticDisposes, 0, '加载失败不擅自释放仍活跃的旧实例材质');
    assert((await otherResult).loaded, '一款失败不影响另一款素材模板');
    const dryAgain = furniture.createModernSofa('dry-again', false);
    await dryAgain.ready;
    assert.equal(mesh(dryAgain).material, dryMaterial);
    assert.equal(mesh(dryAgain).geometry, dryGeometry, 'true失败不剔除false模板');
    const beforeRetry = requests.length;
    const retry = furniture.createModernSofa('retry', true), retryResult = watch(retry);
    const retryBatch = requests.slice(beforeRetry);
    assert.equal(retryBatch.length, 3, '失败后下一次创建重新请求三张素材');
    const retryMaterial = mesh(retry).material;
    assert.notEqual(retryMaterial, oldMaterial);
    assert.notEqual(retryMaterial, dryMaterial, '两种loadflag继续隔离');
    // 第一代其它素材晚失败或晚成功，不得影响新的同款模板或贴图。
    const newMap = retryMaterial.map, newNormal = retryMaterial.normalMap;
    const newVersions = [newMap.version, newNormal.version];
    oldBatch[1].reject(new Error('controlled late old image failure'));
    oldBatch[2].resolve(image('old-late-success'));
    await Promise.resolve(); await Promise.resolve();
    assert.deepEqual([newMap.version, newNormal.version], newVersions);
    assert.equal(newMap.image, null);
    assert.equal(newNormal.image, null);
    const retryShared = furniture.createModernSofa('retry-shared', true), sharedResult = watch(retryShared);
    assert.equal(requests.length, beforeRetry + 3, '旧失败不剔除新模板，重试中的另一实例继续共享');
    assert.equal(mesh(retryShared).material, retryMaterial);
    retryBatch.forEach(request => request.resolve(image('fresh-success')));
    assert((await retryResult).loaded && (await sharedResult).loaded);
    assert.equal(retry.userData.importedFurniture.status, 'loaded');
    assert.equal(retryShared.userData.importedFurniture.status, 'loaded');
    assert.equal(newMap.image.generation, 'fresh-success');
    assert.equal(newNormal.image.generation, 'fresh-success');
    assert(failedRoots.every(root => root.userData.importedFurniture.status === 'error'));
    assert.equal(automaticDisposes, 0);
    disposeObject(failedRoots[0]);
    const afterOldRelease = furniture.createModernSofa('after-old-release', true);
    await afterOldRelease.ready;
    assert.equal(mesh(afterOldRelease).material, retryMaterial, '释放旧失败代不影响成功的新模板');
    assert.equal(requests.length, beforeRetry + 3);
    assert.equal(mesh(furniture.createModernSofa('dry-still-shared', false)).material, dryMaterial);

    // 旧加载代显式释放后先重建，再收到旧失败：检查按template identity剔除。
    const oldStart = requests.length;
    const oldArm = furniture.createModernArmchair('disposed-pending', .86, true), oldArmResult = watch(oldArm);
    const oldArmBatch = requests.slice(oldStart), oldArmMap = mesh(oldArm).material.map;
    const oldArmVersion = oldArmMap.version;
    disposeObject(oldArm);
    const oldArmState = { ...oldArm.userData.importedFurniture };
    const freshStart = requests.length;
    const freshArm = furniture.createModernArmchair('fresh-armchair', .86, true), freshArmResult = watch(freshArm);
    const freshArmBatch = requests.slice(freshStart), freshArmMaterial = mesh(freshArm).material;
    assert.notEqual(freshArmMaterial.map, oldArmMap);
    const lateError = new Error('controlled disposed old template failure');
    oldArmBatch[0].reject(lateError);
    oldArmBatch.slice(1).forEach(request => request.resolve(image('disposed-late-success')));
    assert.equal((await oldArmResult).error, lateError);
    assert.deepEqual({ ...oldArm.userData.importedFurniture }, oldArmState, '已销毁实例的晚失败保留原状态与错误元数据');
    assert.equal(oldArmMap.version, oldArmVersion, '已销毁旧图不因晚回调重新上传');
    const freshArmShared = furniture.createModernArmchair('fresh-armchair-shared', .86, true), freshArmSharedResult = watch(freshArmShared);
    assert.equal(requests.length, freshStart + freshArmBatch.length, '晚到旧失败不能剔除另一identity的新模板');
    assert.equal(mesh(freshArmShared).material, freshArmMaterial);
    freshArmBatch.forEach(request => request.resolve(image('fresh-armchair-success')));
    assert((await freshArmResult).loaded && (await freshArmSharedResult).loaded);
    assert.equal(freshArmMaterial.map.image.generation, 'fresh-armchair-success');
    assert.equal(freshArm.userData.importedFurniture.status, 'loaded');
    assert.equal(freshArmShared.userData.importedFurniture.status, 'loaded');
    const releasedPendingStart = requests.length;
    const releasedPending = furniture.createModernSideboard(true), releasedPendingResult = watch(releasedPending);
    const releasedPendingBatch = requests.slice(releasedPendingStart);
    disposeObject(releasedPending);
    const releasedPendingState = { ...releasedPending.userData.importedFurniture };
    const releasedError = new Error('controlled released pending template failure');
    releasedPendingBatch[0].reject(releasedError);
    releasedPendingBatch.slice(1).forEach(request => request.resolve(image('released-pending-late')));
    assert.equal((await releasedPendingResult).error, releasedError, '已销毁实例仍传递原ready错误');
    assert.deepEqual({ ...releasedPending.userData.importedFurniture }, releasedPendingState,
      '晚拒绝不改已销毁root的status/error');
    const sideboardRetryStart = requests.length;
    const sideboardRetry = furniture.createModernSideboard(true), sideboardRetryResult = watch(sideboardRetry);
    const sideboardRetryBatch = requests.slice(sideboardRetryStart);
    assert.equal(sideboardRetryBatch.length, releasedPendingBatch.length, '销毁后的晚失败缓存仍允许下一次完整重建');
    sideboardRetryBatch.forEach(request => request.resolve(image('sideboard-rebuilt')));
    assert((await sideboardRetryResult).loaded);
    assert.equal(sideboardRetry.userData.importedFurniture.status, 'loaded');
    const releasedStart = requests.length;
    disposeObject(retry);
    const rebuilt = furniture.createModernSofa('released-success-rebuilt', true), rebuiltResult = watch(rebuilt);
    assert.notEqual(mesh(rebuilt).material, retryMaterial, '成功模板显式释放后仍按原生命周期重建');
    requests.slice(releasedStart).forEach(request => request.resolve(image('released-rebuild')));
    assert((await rebuiltResult).loaded);
    console.log(JSON.stringify({ result: '共享家具失败状态、重试成功、按identity剔除、晚回调、释放及loadflag隔离通过',
      sharedFailedRoots: failedRoots.length, firstSofaRequests: oldBatch.length, retrySofaRequests: retryBatch.length,
      oldFailureDoesNotEvictFresh: true, automaticDisposesBeforeExplicitRelease: 0,
      disposedArmchairLateFailureGuard: true, totalMockImageRequests: requests.length }, null, 2));
  } finally {
    THREE.ImageLoader.prototype.loadAsync = originalLoad;
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
