const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
  const THREE = await import('three');
  const { EffectComposer } = await import('three/examples/jsm/postprocessing/EffectComposer.js');
  const source = fs.readFileSync('src/lib/scene/engine.ts', 'utf8');
  const statement = source.match(/const compositorTarget = this\.softwareRendering[\s\S]+?this\.composer = new EffectComposer\(this\.renderer, compositorTarget\);/)[0];
  const construct = new Function('THREE', 'EffectComposer', statement);
  for (const softwareRendering of [true, false]) {
    const renderer = { getPixelRatio: () => 1, getSize: v => v.set(1200, 800) };
    const state = { renderer, softwareRendering };
    construct.call(state, THREE, EffectComposer);
    const composer = state.composer;
    for (const target of [composer.readBuffer, composer.writeBuffer])
      assert.equal(target.texture.type, softwareRendering ? THREE.UnsignedByteType : THREE.HalfFloatType,
        '软件颜色有界，硬件继续保留HDR');
    composer.setPixelRatio(.5); composer.setSize(1200, 800);
    for (const target of [composer.readBuffer, composer.writeBuffer]) {
      assert.equal(target.width, 600); assert.equal(target.height, 400);
    }
    let disposed = 0;
    composer.readBuffer.addEventListener('dispose', () => disposed++);
    composer.writeBuffer.addEventListener('dispose', () => disposed++);
    composer.dispose(); assert.equal(disposed, 2, '两个颜色缓冲均释放');
  }
  console.log('软件/硬件后处理颜色格式、像素预算与缓冲释放通过。');
})().catch(error => { console.error(error); process.exitCode = 1; });
