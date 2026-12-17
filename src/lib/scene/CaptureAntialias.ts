import { HalfFloatType, UnsignedByteType, type WebGLRenderer } from 'three';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';

/** 高清导出暂时启用双采样；结束即归还多采样缓冲，日常浏览预算保持原值。 */
export function holdCaptureAntialias(
  renderer: WebGLRenderer,
  composer: EffectComposer,
  softwareRendering: boolean,
) {
  const idle = () => {};
  if (softwareRendering) return idle;
  const gl = renderer.getContext();
  if (!('getInternalformatParameter' in gl) || typeof gl.getInternalformatParameter !== 'function' ||
      gl.isContextLost()) return idle;
  const targets = [composer.renderTarget1, composer.renderTarget2];
  // 默认半浮点 HDR 与软件路径的八位颜色缓冲都按真实格式查询。
  const format = targets[0].texture.type === HalfFloatType ? gl.RGBA16F :
    targets[0].texture.type === UnsignedByteType ? gl.RGBA8 : undefined;
  if (format === undefined) return idle;
  const supportsTwo = (internalFormat: number) =>
    Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, internalFormat, gl.SAMPLES) as Int32Array)
      .includes(2);
  if (!supportsTwo(format) || !supportsTwo(gl.DEPTH_COMPONENT24)) return idle;
  const previous = targets.map(target => target.samples);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      if (targets[0].samples !== previous[0]) {
        targets[0].samples = previous[0]; targets[0].dispose();
      }
    } finally {
      if (targets[1].samples !== previous[1]) {
        targets[1].samples = previous[1]; targets[1].dispose();
      }
    }
  };
  try {
    for (const target of targets) if (target.samples !== 2) {
      target.samples = 2; target.dispose();
    }
    return release;
  } catch (cause) {
    release();
    throw cause;
  }
}
