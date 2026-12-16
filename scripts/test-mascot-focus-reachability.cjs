const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { createSceneLoader } = require('./scene-test-loader.cjs');

(async () => {
  const { load, THREE } = await createSceneLoader();
  const { ExhibitFocus } = load('src/lib/scene/ExhibitFocus.ts');
  const { createFocusWalkPredicate } = load('src/lib/scene/FocusWalkPredicate.ts');
  const { canWalkAt, canWalkSafelyAt } = load('src/lib/scene/WalkControls.ts');
  const { createBasement, createBasementAccess, BASEMENT_BOUNDS } = load('src/lib/scene/Basement.ts');
  const { addFurnitureContactShadows } = load('src/lib/scene/ContactShadows.ts');
  const room = load('src/lib/scene/interior.ts').createInterior({ loadAssets: false });
  await room.readyPromise;
  const basement = createBasement();
  // 执行生产初始化、人物净空与导航方法，避免只检查未扩展的家具包围盒。
  const engine = ts.createSourceFile('engine.ts', fs.readFileSync('src/lib/scene/engine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const definition = engine.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'ChristmasScene');
  const constructor = definition.members.find(ts.isConstructorDeclaration);
  const assignment = node => ts.isExpressionStatement(node) && ts.isBinaryExpression(node.expression)
    ? node.expression.left.getText(engine) : '';
  const focuses = constructor.body.statements.filter(node => ['this.exhibitFocus', 'this.basementFocus'].includes(assignment(node)));
  const collector = constructor.body.statements.find(node => ts.isForOfStatement(node) &&
    node.expression.getText(engine).includes('this.interior.root') && node.expression.getText(engine).includes('this.basement.root'));
  const contacts = constructor.body.statements.filter(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) &&
    node.expression.expression.getText(engine) === 'addFurnitureContactShadows');
  const access = constructor.body.statements.find(node => node.getText(engine) === 'this.interior.root.add(this.basementAccess);');
  const obstacleField = definition.members.find(node => node.name?.getText(engine) === 'roomObstacles');
  const walk = definition.members.find(node => node.name?.getText(engine) === 'canWalkRoom');
  const declaration = name => engine.statements.find(node => ts.isVariableStatement(node) &&
    node.declarationList.declarations.some(variable => variable.name.getText(engine) === name));
  const upperBounds = declaration('UPPER_BOUNDS'), desktopRest = declaration('UPPER_REST_POSITION');
  assert(collector && access && obstacleField && walk && upperBounds && desktopRest);
  assert.equal(focuses.length, 2);
  assert.equal(contacts.length, 2);
  const api = {};
  vm.runInNewContext(ts.transpileModule(`${upperBounds.getText(engine)}\n${desktopRest.getText(engine)}
    export class Probe {
      ${obstacleField.getText(engine)}
      ${walk.getText(engine)}
      setup() { ${contacts.map(node => node.getText(engine)).join('\n')}
        ${access.getText(engine)}
        ${collector.getText(engine)}
        ${focuses.map(node => node.getText(engine)).join('\n')}
      }
    }
    export { UPPER_REST_POSITION };`, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, { exports: api, THREE, ExhibitFocus, BASEMENT_BOUNDS, addFurnitureContactShadows,
      canWalkAt, canWalkSafelyAt, createFocusWalkPredicate });
  const camera = new THREE.PerspectiveCamera();
  const controls = { target: new THREE.Vector3(), enabled: true, update() {} };
  const probe = new api.Probe();
  Object.assign(probe, { camera, controls, interior: room, basement,
    basementAccess: createBasementAccess(), underground: false });
  probe.setup();
  const sofa = room.root.getObjectByName('sofa');
  const table = room.root.getObjectByName('coffee-table');
  const sofaBounds = new THREE.Box3().setFromObject(sofa, true);
  const tableBounds = new THREE.Box3().setFromObject(table, true);
  const starts = [api.UPPER_REST_POSITION, new THREE.Vector3(0, 2.05, 4.4), new THREE.Vector3(0, 1.6, 1.5)];
  const results = [];
  assert.equal(probe.canWalkRoom(-2.6, -.29), false, '原观察点确实被现有茶几人物净空阻塞');
  for (const name of ['sofa-pig-plush-keepsake', 'sofa-dog-plush-keepsake']) {
    const plush = sofa.getObjectByName(name), goal = plush.userData.roomFocus;
    assert(goal && plush.userData.inspectable, '两只纪念玩偶保留原观察及拿起功能');
    assert.equal(goal.position.x, -2.6);
    assert.equal(goal.position.y, 1.35);
    assert(probe.canWalkRoom(goal.position.x, goal.position.z), '共用观察点遵守生产人物净空');
    const tableMargin = goal.position.z - (tableBounds.max.z + .21);
    const sofaMargin = sofaBounds.min.z - .21 - goal.position.z;
    assert(tableMargin > .07 && sofaMargin > .07, '人物与一厘米边缘余量之后仍留出双方至少七厘米净空');
    const bounds = new THREE.Box3().setFromObject(plush, true);
    const centre = bounds.getCenter(new THREE.Vector3());
    assert(bounds.containsPoint(goal.target) && centre.distanceTo(goal.target) < 1e-8, '原目标继续准确指向真实玩偶中心');
    const distance = goal.position.distanceTo(goal.target);
    assert(distance > .75 && distance < 1.5, '观察距离保留完整外形并适合拿起查看');
    for (const from of starts) {
      assert(probe.canWalkRoom(from.x, from.z), '每个实测出发点具有人物净空');
      probe.exhibitFocus.clear();
      camera.position.copy(from);
      controls.target.set(0, 1, 0);
      const path = probe.exhibitFocus.planPath(from, goal.position);
      assert(path && path.length >= 2, '从三个实际安全位置均能规划完整路径');
      let samples = 0;
      for (let i = 1; i < path.length; i++) {
        const steps = Math.max(1, Math.ceil(path[i].distanceTo(path[i - 1]) / .02));
        for (let j = 0; j <= steps; j++) {
          const point = path[i - 1].clone().lerp(path[i], j / steps);
          assert(probe.canWalkRoom(point.x, point.z), '每两厘米连续路段都不会穿过家具');
          samples++;
        }
      }
      assert.equal(probe.exhibitFocus.request(goal.id, goal.position, goal.target), 'moving');
      assert.equal(controls.enabled, false, '自动靠近期间保留原控制生命周期');
      probe.exhibitFocus.update(9);
      assert.equal(probe.exhibitFocus.busy, false, '慢帧也能安全完成靠近');
      assert(camera.position.distanceTo(goal.position) < 1e-8);
      assert(controls.target.distanceTo(goal.target) < 1e-8);
      assert.equal(controls.enabled, true);
      assert.equal(probe.exhibitFocus.request(goal.id, goal.position, goal.target), 'detail', '站稳后第二次操作进入详情');
      results.push({ name, from: from.toArray(), segments: path.length - 1, samples, distance, tableMargin, sofaMargin });
    }
  }
  console.log(JSON.stringify({ result: '两只沙发玩偶共用安全站位、六条连续路径、慢帧到达与原观察目标通过',
    obstacleCounts: probe.roomObstacles.map(objects => objects.length), results }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
