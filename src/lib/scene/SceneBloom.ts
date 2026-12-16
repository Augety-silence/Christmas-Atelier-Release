import { Vector2 } from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** HDR 中的单个异常值会经五级卷积污染整屏；在高通入口限制传播。 */
export function createSceneBloom(resolution: Vector2, strength: number, radius: number, threshold: number) {
  const pass = new UnrealBloomPass(resolution, strength, radius, threshold);
  // r170 的原方法遗漏高通材质；统一销毁时补齐并允许重复清理。
  const release = pass.dispose.bind(pass);
  let disposed = false;
  pass.dispose = () => {
    if (disposed) return;
    disposed = true;
    pass.materialHighPassFilter.dispose();
    release();
  };
  pass.materialHighPassFilter.fragmentShader = pass.materialHighPassFilter.fragmentShader.replace(
    'float v = luminance( texel.xyz );',
    `// NaN 的比较结果为 false；保留正常 HDR 强度并避免半浮点溢出。
    if (!(texel.r >= 0.0)) texel.r = 0.0;
    if (!(texel.g >= 0.0)) texel.g = 0.0;
    if (!(texel.b >= 0.0)) texel.b = 0.0;
    if (!(texel.a >= 0.0)) texel.a = 0.0;
    texel = min(texel, vec4(64.0));
    float v = luminance( texel.xyz );`,
  );
  return pass;
}
