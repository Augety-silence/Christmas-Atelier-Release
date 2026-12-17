import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const RADIUS = 12;
const SIGMA = 8;
const rawWeights = Array.from({ length: RADIUS * 2 + 1 }, (_, index) =>
  Math.exp(-((index - RADIUS) ** 2) / (2 * SIGMA ** 2)),
);
const weightSum = rawWeights.reduce((sum, weight) => sum + weight, 0);

function continuousBlur(axis: 'h' | 'v') {
  // 逐像素连续采样；旧的3px稀疏步距会把单像素亮边变成多条平行线。
  // 保留±12px覆盖及接近原来的柔化宽度，不增加后处理缓冲或pass。
  const weights = rawWeights.map(weight => weight / weightSum);
  const taps = axis === 'h' ? weights.map((weight, index) => ({ offset: index - RADIUS, weight }))
    : [{ offset: 0, weight: weights[RADIUS] }];
  if (axis === 'v') for (let i = 1; i < RADIUS; i += 2) {
    const a = weights[RADIUS + i], b = weights[RADIUS + i + 1];
    const weight = a + b, offset = i + b / weight;
    taps.push({ offset, weight }, { offset: -offset, weight });
  }
  // 水平仍逐输入隔离NaN/Inf并限制HDR；垂直源已有限且同尺寸，线性过滤可配对。
  const samples = taps.map(({ offset, weight }) =>
    `  sum += safeTexel( vUv + direction * ${offset.toFixed(axis === 'h' ? 1 : 15)} ) * ${weight.toFixed(15)};`,
  ).join('\n');
  return {
    name: axis === 'h' ? 'ContinuousHorizontalDefocus' : 'PairedVerticalDefocus',
    uniforms: { tDiffuse: { value: null }, [axis]: { value: 1 / 512 } },
    vertexShader: `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,
    fragmentShader: `
uniform sampler2D tDiffuse;
uniform float ${axis};
varying vec2 vUv;
vec4 safeTexel( vec2 point ) {
  vec4 texel = texture2D( tDiffuse, point );
  // 防止一个非有限HDR像素经两轴卷积扩散；源几何仍需另行修复。
  // NaN比较为false，正常HDR保留；上限仅防半浮点异常强度溢出。
  if (!(texel.r >= 0.0)) texel.r = 0.0;
  if (!(texel.g >= 0.0)) texel.g = 0.0;
  if (!(texel.b >= 0.0)) texel.b = 0.0;
  if (!(texel.a >= 0.0)) texel.a = 0.0;
  return min( texel, vec4( 64.0 ) );
}
void main() {
  vec2 direction = ${axis === 'h' ? 'vec2( h, 0.0 )' : 'vec2( 0.0, v )'};
  vec4 sum = vec4( 0.0 );
${samples}
  gl_FragColor = sum;
}`,
  };
}

/** 只模糊主场景，独立展品在后处理之后以清晰的前景层绘制。 */
export class SceneDefocus {
  readonly horizontal = new ShaderPass(continuousBlur('h'));
  readonly vertical = new ShaderPass(continuousBlur('v'));

  constructor() {
    this.setActive(false);
  }

  /** width/height为后处理颜色缓冲的实际像素尺寸。 */
  resize(width: number, height: number) {
    this.horizontal.uniforms.h.value = 1 / Math.max(width, 1);
    this.vertical.uniforms.v.value = 1 / Math.max(height, 1);
  }

  setActive(active: boolean) {
    this.horizontal.enabled = this.vertical.enabled = active;
  }

  dispose() {
    this.horizontal.dispose();
    this.vertical.dispose();
  }
}
