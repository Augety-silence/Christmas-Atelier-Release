import { Vector2 } from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { pairVerticalGaussianSamples, verticalGaussianPairs } from './SceneBloomGaussian';

/** HDR 中的单个异常值会经五级卷积污染整屏；在高通入口限制传播。 */
export function createSceneBloom(resolution: Vector2, strength: number, radius: number, threshold: number) {
  const pass = new UnrealBloomPass(resolution, strength, radius, threshold);
  for (const [index, material] of pass.separableBlurMaterials.entries()) {
    const paired = verticalGaussianPairs(material.uniforms.gaussianCoefficients.value);
    material.uniforms.pairedGaussianWeights = { value: paired.weights };
    material.uniforms.pairedGaussianOffsets = { value: paired.offsets };
    const sameSizeHorizontal = index === 0 &&
      pass.renderTargetBright.width === pass.renderTargetsHorizontal[0].width &&
      pass.renderTargetBright.height === pass.renderTargetsHorizontal[0].height;
    material.fragmentShader = pairVerticalGaussianSamples(material.fragmentShader, sameSizeHorizontal);
  }
  // 辉光只承担柔和光晕；主画面仍使用完整高清分辨率。
  const resize = pass.setSize.bind(pass);
  pass.setSize = (width, height) => {
    const scale = Math.min(1, 1536 / Math.max(width, height, 1));
    resize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  };
  pass.setSize(resolution.x, resolution.y);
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
