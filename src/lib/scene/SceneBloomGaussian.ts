/** 配对权重只在材质初始化时计算，避免每个片元重复除法。 */
export function verticalGaussianPairs(coefficients: number[]) {
  const weights: number[] = [], offsets: number[] = [];
  for (let i = 1; i + 1 < coefficients.length; i += 2) {
    const a = Math.fround(coefficients[i]), b = Math.fround(coefficients[i + 1]);
    weights.push(a + b); offsets.push((i * a + (i + 1) * b) / (a + b));
  }
  return { weights, offsets };
}

/** 垂直卷积和首层横向卷积源与目标等尺寸，可合并相邻高斯采样。 */
export function pairVerticalGaussianSamples(fragment: string, sameSizeHorizontal = false) {
  const loop = /for\( int i = 1; i < KERNEL_RADIUS; i \+\+ \) \{([\s\S]*?)\n\s*\}/;
  // 横向的后四级同时缩小图像，步距跨越两个源像素，保留原采样。
  const condition = sameSizeHorizontal ? 'direction.y > 0.5 || direction.x > 0.5' : 'direction.y > 0.5';
  const paired = fragment.replace(loop, original => `if (${condition}) {
    for (int i = 0; i < (KERNEL_RADIUS - 1) / 2; i++) {
      float pairWeight = pairedGaussianWeights[i];
      float pairOffset = pairedGaussianOffsets[i];
      vec2 uvOffset = direction * invSize * pairOffset;
      vec3 sample1 = texture2D(colorTexture, vUv + uvOffset).rgb;
      vec3 sample2 = texture2D(colorTexture, vUv - uvOffset).rgb;
      diffuseSum += (sample1 + sample2) * pairWeight;
      weightSum += 2.0 * pairWeight;
    }
  } else {
    ${original}
  }`);
  if (paired === fragment) return fragment;
  return 'uniform float pairedGaussianWeights[(KERNEL_RADIUS - 1) / 2];\n' +
    'uniform float pairedGaussianOffsets[(KERNEL_RADIUS - 1) / 2];\n' + paired;
}
