const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

/** 使用实际 glTF 解码器和模型，画布仅替代离线测试中的像素接口。 */
async function createGiftTestLoader() {
  const THREE = await import('three');
  const extras = new Map();
  for (const name of [
    'three/examples/jsm/geometries/RoundedBoxGeometry.js',
    'three/examples/jsm/geometries/ParametricGeometry.js',
    'three/examples/jsm/utils/BufferGeometryUtils.js',
    'three/examples/jsm/curves/CurveExtras.js',
    'three/examples/jsm/loaders/GLTFLoader.js',
  ])
    extras.set(name, await import(name));
  global.ProgressEvent ??= class ProgressEvent extends Event {
    constructor(type, properties) {
      super(type);
      Object.assign(this, properties);
    }
  };
  const gradient = { addColorStop() {} };
  const context = new Proxy(
    { measureText: s => ({ width: String(s).length * 16 }),
      createImageData: (width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}) },
    {
      get(target, key) {
        return (
          target[key] ||
          (String(key).startsWith('create') ? () => gradient : () => {})
        );
      },
    },
  );
  const document = {
    createElement: () => ({
      width: 512,
      height: 512,
      getContext: () => context,
      toDataURL: () => 'data:image/jpeg;base64,AA==',
    }),
  };
  const cache = new Map();
  function load(input) {
    const file = path.resolve(input);
    if (file.endsWith('.json'))
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    vm.runInNewContext(
      code,
      {
        exports,
        document,
        Promise,
        URL,
        fetch,
        console,
        window: { matchMedia: () => ({ matches: false }) },
        createImageBitmap: async () => ({
          width: 800,
          height: 1000,
          close() {},
        }),
        require(name) {
          if (name === 'three') return THREE;
          if (extras.has(name)) return extras.get(name);
          return load(
            path.resolve(
              path.dirname(file),
              name.endsWith('.json') ? name : `${name}.ts`,
            ),
          );
        },
      },
      { filename: file },
    );
    return exports;
  }
  return { load, THREE };
}
module.exports = { createGiftTestLoader };
