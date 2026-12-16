const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const THREE = require('three');

/** 用真实模型代码审计几何，画布仅替代浏览器的像素绘制接口。 */
async function createSceneLoader() {
  const extras = new Map();
  for (const name of [
    'three/examples/jsm/geometries/RoundedBoxGeometry.js',
    'three/examples/jsm/utils/BufferGeometryUtils.js',
    'three/examples/jsm/math/ImprovedNoise.js',
    'three/examples/jsm/geometries/ParametricGeometry.js',
    'three/examples/jsm/loaders/GLTFLoader.js',
    'three/examples/jsm/curves/CurveExtras.js',
    'three/examples/jsm/objects/MarchingCubes.js',
  ])
    extras.set(name, await import(name));
  const gradient = { addColorStop() {} };
  const context = new Proxy(
    { measureText: value => ({ width: String(value).length * 16 }),
      createImageData: (width, height) => ({width, height, data: new Uint8ClampedArray(width * height * 4)}) },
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
    }),
  };
  const cache = new Map();
  function load(relative) {
    const file = path.resolve(relative);
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    vm.runInNewContext(
      ts.transpileModule(
        fs
          .readFileSync(file, 'utf8')
          .replaceAll(
            'import.meta.url',
            JSON.stringify(require('node:url').pathToFileURL(file).href),
          ),
        {
          compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
          },
        },
      ).outputText,
      {
        exports,
        Float32Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Uint8ClampedArray,
        document,
        URL,
        window: { matchMedia: () => ({ matches: false }) },
        require(name) {
          if (name === 'three') return THREE;
          if (extras.has(name)) return extras.get(name);
          if (name.endsWith('.json')) {
            const value = JSON.parse(
              fs.readFileSync(path.resolve(path.dirname(file), name), 'utf8'),
            );
            return { ...value, default: value };
          }
          return load(path.resolve(path.dirname(file), `${name}.ts`));
        },
      },
      { filename: file },
    );
    return exports;
  }
  return { load, THREE };
}
module.exports = { createSceneLoader };
