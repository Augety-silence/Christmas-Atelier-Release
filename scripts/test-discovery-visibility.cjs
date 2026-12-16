const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

// 执行实际engine方法，避免复制遮挡算法后测试另一份实现。
const source = fs.readFileSync('src/lib/scene/engine.ts', 'utf8');
const syntax = ts.createSourceFile('engine.ts', source, ts.ScriptTarget.Latest, true);
const sceneClass = syntax.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'ChristmasScene');
const method = sceneClass.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(syntax) === 'isDiscoveryVisible');
const output = ts.transpileModule(`function visible(position: [number,number,number]) ${method.body.getText(syntax)}`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const context = { THREE };
vm.runInNewContext(output, context);
const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 1.7, 6); camera.updateMatrixWorld();
const world = new THREE.Group(), tree = new THREE.Group();
const glow = new THREE.Sprite(new THREE.SpriteMaterial());
glow.position.set(0, 1.7, 5); tree.add(glow); tree.updateMatrixWorld(true);
const instance = { camera, discoveryRay: new THREE.Raycaster(), inside: false, underground: false,
  world: { root: world }, tree: { root: tree } };
const visible = position => context.visible.call(instance, position);
assert.equal(visible([0, 1.7, 4]), true, '实际方法遇室外Sprite不崩溃，光晕不当实体墙');
const wall = new THREE.Mesh(new THREE.BoxGeometry(1, 2, .1), new THREE.MeshStandardMaterial());
wall.position.set(0, 1.7, 5); world.add(wall); world.updateMatrixWorld(true);
assert.equal(visible([0, 1.7, 4]), false, '真实不透明实体遮挡不能隔墙打卡');
world.visible = false;
assert.equal(visible([0, 1.7, 4]), true, '隐藏的祖先及其实体不拦截可见地点');
world.visible = true; wall.material.transparent = true; wall.material.opacity = .3;
assert.equal(visible([0, 1.7, 4]), true, '低透明玻璃不当实体墙');
wall.material.transparent = false;
instance.inside = true; instance.interior = { root: world }; instance.basement = { root: new THREE.Group() };
assert.equal(visible([0, 1.7, 4]), false, '一楼使用一楼实际遮挡');
instance.underground = true;
assert.equal(visible([0, 1.7, 4]), true, '地下室不被隐藏一楼阻挡');
assert.equal(visible([0, 1.7, 5.9]), true, '近点容差可正常使用');
console.log(JSON.stringify({ result: '实际engine遮挡方法与室外Sprite回归通过', tests: 7 }));
