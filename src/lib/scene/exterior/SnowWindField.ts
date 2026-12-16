import { atmosphereAt } from '../cpuAtmosphere';

const originalDriftX = 't * 0.18 + sin(t * 0.23) * 0.65';
const originalDriftZ = 'sin(t * 0.19) * 0.30';
const sharedDriftX = 't * 0.18 + (0.16 / 0.23) * (1.0 - cos(t * 0.23))';
const sharedDriftZ = '(0.06 / 0.19) * (1.0 - cos(t * 0.19))';

/** 同一宏观风场的绝对时间采样；雪花颤动、下落和烟团年龄各自保留。 */
export function snowWindAt(time: number) {
  const { windX, windZ, driftX, driftZ } = atmosphereAt(time);
  return { windX, windZ, driftX, driftZ };
}

/** 只生成候选字符串；不触碰材质、uniform、粒子缓冲区或视觉时钟。 */
export function createSnowWindVertexShader(source: string) {
  const count = (text: string) => source.split(text).length - 1;
  if (count(originalDriftX) !== 1 || count(originalDriftZ) !== 1) {
    throw new Error('风雪候选需要原GPU雪宏观漂移各出现一次。');
  }
  const snowBody = source.match(/if\s*\(snow\s*>\s*0\.5\)\s*\{([\s\S]*?)\}\s*else\s*\{/);
  if (!snowBody || !snowBody[1].includes(originalDriftX) || !snowBody[1].includes(originalDriftZ)) {
    throw new Error('原漂移必须属于雪分支，不能修改室内光尘。');
  }
  const shader = source.replace(originalDriftX, sharedDriftX).replace(originalDriftZ, sharedDriftZ);
  return { shader, replacements: 2 as const, addedVertices: 0 as const, addedTextures: 0 as const,
    scope: '只把GPU雪宏观漂移改为CPU风场闭式积分，保留seed颤动、下落、覆盖、边缘透明度和外部phase。' };
}
