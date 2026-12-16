const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ts = require('typescript');
const jsx = (type, props) => ({ type, props: props || {} });
const cache = new Map();
function load(input) {
  const file = path.resolve(input);
  if (cache.has(file)) return cache.get(file);
  const exports = {};
  cache.set(file, exports);
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
    {
      exports,
      require(name) {
        if (name === 'react/jsx-runtime')
          return { jsx, jsxs: jsx, Fragment: 'fragment' };
        if (name === 'lucide-react')
          return new Proxy({}, { get: (_, key) => String(key) });
        const target = name.startsWith('@/')
          ? path.resolve('src', name.slice(2))
          : path.resolve(path.dirname(file), name);
        return load(`${target}.ts`);
      },
    },
  );
  return exports;
}
function all(node, test) {
  const results = [];
  const visit = value => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== 'object') return;
    if (test(value)) results.push(value);
    visit(value.props?.children);
  };
  visit(node);
  return results;
}
const { PRESETS } = load('src/lib/scene/presets.ts');
assert.deepEqual(
  Array.from(PRESETS, item => item.id),
  ['hearth', 'amber', 'midnight'],
);
assert(
  PRESETS.every(item =>
    ['chalet', 'sunset', 'moonlight'].includes(item.settings.world),
  ),
  '仅保留带小屋的既有场景类型',
);
const { StudioHeader } = load('src/components/StudioHeader.tsx');
const headerActions = [];
const header = StudioHeader({
  ready: true,
  busy: false,
  onImmersive: () => headerActions.push('fullscreen'),
  onSave: () => headerActions.push('save'),
});
const topButtons = all(header, node => node.type === 'button');
assert.equal(topButtons.length, 2, '顶部仅普通全屏与保存，不重复预设入口');
topButtons.forEach(button => button.props.onClick());
assert.deepEqual(headerActions, ['fullscreen', 'save']);
assert(
  all(
    StudioHeader({ ready: false, busy: false }),
    node => node.type === 'button',
  ).every(button => button.props.disabled),
);
const { StudioDock } = load('src/components/StudioDock.tsx');
const dockActions = [];
const dockProps = {
  panel: null,
  inside: false,
  underground: false,
  travelling: false,
  fireOn: true,
  soundPlaying: false,
  onPanel: panel => dockActions.push(panel),
  onRoom: () => dockActions.push('room'),
  onDoor: () => dockActions.push('door'),
  onFire: () => dockActions.push('fire'),
  onSound: () => dockActions.push('sound'),
  onBasement: () => dockActions.push('basement'),
};
const buttons = all(StudioDock(dockProps), node => node.type === 'button');
assert.deepEqual(
  buttons.slice(0, 3).map(button => button.props['aria-label']),
  ['预设', '回忆', '氛围'],
  '图标化菜单仍有明确的无障碍名称',
);
assert(
  !buttons.some(button => /VR/.test(button.props['aria-label'] || '')),
  '无头显连接按钮',
);
buttons[0].props.onClick();
buttons[1].props.onClick();
buttons[2].props.onClick();
buttons
  .find(button => button.props['aria-label'] === '进入小屋')
  .props.onClick();
buttons
  .find(button => button.props['aria-label'] === '拉开或合上木门')
  .props.onClick();
buttons
  .find(button => button.props['aria-label'] === '开启屋外音效')
  .props.onClick();
assert.deepEqual(
  dockActions,
  ['presets', 'memories', 'atmosphere', 'room', 'door', 'sound'],
  '底部真实按钮保留预设/回忆/氛围/房门/声音回调',
);
const indoors = all(
  StudioDock({ ...dockProps, inside: true }),
  node => node.type === 'button',
);
assert.equal(indoors.length, 8, '室内八个可用交互全部保留');
indoors
  .find(button => button.props['aria-label'] === '进入地下室')
  .props.onClick();
indoors
  .find(button => button.props['aria-label'] === '熄灭壁炉')
  .props.onClick();
assert.deepEqual(dockActions.slice(-2), ['basement', 'fire']);
const underground = all(
  StudioDock({ ...dockProps, inside: true, underground: true }),
  node => node.type === 'button',
);
assert(underground.some(button => button.props['aria-label'] === '返回客厅'));
assert(
  !underground.some(button =>
    /拉开|壁炉/.test(button.props['aria-label'] || ''),
  ),
);
const moving = all(
  StudioDock({ ...dockProps, inside: true, travelling: true }),
  node => node.type === 'button',
);
assert(
  moving
    .filter(button =>
      ['回到雪地', '进入地下室', '拉开或合上木门'].includes(
        button.props['aria-label'],
      ),
    )
    .every(button => button.props.disabled),
  '旅程中仍禁用重复房间动作',
);
const { StudioPanels } = load('src/components/StudioPanels.tsx');
const panelActions = [];
const panelProps = {
  panel: 'presets',
  settings: PRESETS[0].settings,
  memories: [],
  covers: {},
  inside: false,
  fireOn: true,
  fireSoundOn: false,
  onClose: () => panelActions.push('close'),
  onPreset: id => panelActions.push(id),
  onChange: (key, value) => panelActions.push([key, value]),
  onSelect: id => panelActions.push(id),
  onFire: () => panelActions.push('fire'),
  onFireSound: () => panelActions.push('fire-sound'),
};
const cards = all(
  StudioPanels(panelProps),
  node => node.type === 'button' && node.props['data-preset'],
);
assert.equal(cards.length, 3);
assert.equal(cards[0].props['aria-pressed'], true);
cards[2].props.onClick();
assert.equal(panelActions.at(-1), 'midnight');
const atmosphere = StudioPanels({ ...panelProps, panel: 'atmosphere' });
assert(
  !all(atmosphere, node => node.type === 'button').some(button =>
    /VR/.test(String(button.props.children)),
  ),
);
const snow = all(
  atmosphere,
  node => node.type === 'input' && node.props.id === 'snow',
)[0];
snow.props.onChange({ target: { value: '68' } });
assert.deepEqual(Array.from(panelActions.at(-1)), ['snow', 68]);
const recall = StudioPanels({
  ...panelProps,
  panel: 'memories',
  memories: [{ id: 'photo', name: '回忆.jpg', src: 'photo.jpg' }],
});
all(
  recall,
  node => node.type === 'button' && node.props['aria-label'] === '查看回忆.jpg',
)[0].props.onClick();
assert.equal(panelActions.at(-1), 'photo');
assert.equal(
  all(recall, node => node.type === 'input' || node.type === 'textarea').length,
  0,
  '回忆仍只读',
);
console.log(
  '3种树屋预设、唯一底部入口、全屏保存、进出门/楼层/声音/壁炉、旅程锁定、氛围滑条与只读回忆的实际按钮回调通过。',
);
