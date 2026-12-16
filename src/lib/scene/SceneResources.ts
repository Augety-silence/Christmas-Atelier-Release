import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';

/** Three r170 的 composer.dispose 只释放自身缓冲，应用负责各个 pass。 */
export function disposeSceneCompositor(composer: Pick<EffectComposer, 'passes' | 'dispose'>) {
  for (const pass of new Set(composer.passes)) pass.dispose();
  composer.dispose();
}
