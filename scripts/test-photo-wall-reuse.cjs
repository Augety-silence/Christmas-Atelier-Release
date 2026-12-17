const assert = require('node:assert/strict');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { PhotoWall } = load('src/lib/scene/PhotoWall.ts');
  const photos = Array.from({ length: 50 }, (_, i) => ({
    record: { id: `memory-${i}`, src: `photo-${i}`, story: i === 0 ? '冬夜' : '', aspect: 1.5 },
    texture: new THREE.Texture({ width: 600, height: 400 }),
  }));
  const wall = new PhotoWall();
  wall.setPhotos(photos);
  const collage = wall.root.getObjectByName('polaroid-collage');
  const groups = collage.children.filter(o => o.name === 'memory-print-group');
  const pictureMaps = groups.map(o => o.getObjectByName('polaroid-picture').material.map);
  let retiredMaps = 0, retiredGeometry = 0;
  for (const group of groups) group.traverse(o => {
    o.geometry?.addEventListener('dispose', () => retiredGeometry++);
  });
  for (const map of pictureMaps) map.addEventListener('dispose', () => retiredMaps++);
  const firstNote = collage.children.find(o => o.isMesh && o.userData.memoryId === 'memory-0');
  let retiredNote = 0;
  firstNote.material.map.addEventListener('dispose', () => retiredNote++);
  photos[0].record.story = '冬夜，一起回家';
  wall.setPhotos(photos);
  assert.equal(wall.root.getObjectByName('polaroid-collage'), collage);
  assert.equal(retiredMaps, 0, '文字编辑不销毁五十张照片纹理');
  assert.equal(retiredGeometry, 0, '文字编辑不销毁二百件相纸/图片/胶带几何');
  assert.equal(retiredNote, 1, '旧文字贴图及时释放');
  groups.forEach((o, i) => assert.equal(o, collage.children[i]));
  const note = collage.children.find(o => o.isMesh && o.userData.memoryId === 'memory-0');
  assert.notEqual(note, firstNote);
  wall.setPhotos(photos);
  assert.equal(collage.children.at(-1), note, '重复同步不重复创建文字');
  for (let i = 1; i < 5; i++) photos[i].record.story = `故事${i}`;
  wall.setPhotos(photos);
  const notes = collage.children.filter(o => o.isMesh);
  assert.equal(notes.length, 4);
  photos[4].record.story = '尚未展示的故事变化';
  wall.setPhotos(photos);
  assert.deepEqual(collage.children.filter(o => o.isMesh), notes, '第五条故事不刷新可见纸条');
  const replacement = new THREE.Texture({ width: 300, height: 600 });
  photos[2].texture = replacement;
  wall.setPhotos(photos);
  assert.notEqual(wall.root.getObjectByName('polaroid-collage'), collage, '同URL纹理/宽高比替换仍刷新');
  assert.equal(retiredMaps, 50);
  assert.equal(retiredGeometry, 200);
  for (const photo of photos) photo.record.story = '';
  const beforeNoStories = wall.root.getObjectByName('polaroid-collage');
  wall.setPhotos(photos);
  assert.notEqual(wall.root.getObjectByName('polaroid-collage'), beforeNoStories, '故事区有无改变仍重排');
  wall.setPhotos([]);
  assert.equal(wall.root.userData.memoryCount, 0);
  assert.equal(wall.root.userData.printCount, 0);
  console.log('50张照片文字编辑保留200件几何和50张纹理；文字、比例、纹理替换及布局切换通过。');
})().catch(error => { console.error(error); process.exitCode = 1; });
