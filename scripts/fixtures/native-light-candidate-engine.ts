/** 仅测试中恢复历史原生灯球接入；生产engine保持默认完整几何。 */
export function restoreNativeLightSphereLodIntegration(source: string) {
  if (/NativeLightSphereLod|nativeLightSphereLod/.test(source))
    throw new Error('候选夹具需要已撤回原生灯球接入的engine源码');
  const once = (anchor: string, replacement: string) => {
    if (source.split(anchor).length !== 2) throw new Error('候选engine夹具锚点不唯一');
    source = source.replace(anchor, replacement);
  };
  const importLine = "import { TreeSphereLod } from './TreeSphereLod';";
  once(importLine, `${importLine}\nimport { NativeLightSphereLod } from './NativeLightSphereLod';`);
  const field = '  private treeSphereLod?: TreeSphereLod;';
  once(field, `${field}\n  private nativeLightSphereLod?: NativeLightSphereLod;`);
  const create = '    if (this.softwareRendering) this.treeSphereLod = new TreeSphereLod(this.tree);';
  once(create, `${create}\n    else this.nativeLightSphereLod = new NativeLightSphereLod(this.tree.bulbs);`);
  const update = `    this.treeSphereLod?.update(this.camera, this.renderer.domElement.height,
      highTreeDetail || this.filmCaptureActive || this.scattering || this.settings.scattered);`;
  once(update, `${update}\n    this.nativeLightSphereLod?.update(this.camera, this.renderer.domElement.height,
      highTreeDetail || this.filmCaptureActive || this.scattering || this.settings.scattered);`);
  const hold = 'this.treeSphereLod?.holdHighDetail()';
  if (source.split(hold).length !== 3) throw new Error('候选engine夹具需要保存和film两处hold');
  source = source.replaceAll(hold, `${hold} ?? this.nativeLightSphereLod?.holdHighDetail()`);
  const dispose = '      this.treeSphereLod?.dispose();';
  once(dispose, `${dispose}\n      this.nativeLightSphereLod?.dispose();`);
  return source;
}
