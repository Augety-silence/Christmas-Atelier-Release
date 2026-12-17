import fs from 'node:fs/promises';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const dir = path.resolve('src/assets/models/neighbours');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const manifest = JSON.parse(await fs.readFile(path.join(dir, 'cloud-models-manifest.json'), 'utf8'));
for (const home of manifest.neighbours) for (const model of home.models) {
  const original = await fs.readFile(path.join(dir, model.file));
  const document = await io.readBinary(original);
  const before = document.getRoot().listAccessors().map(a => ({count: a.getCount(), type: a.getType()}));
  document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const compressed = await io.writeBinary(document);
  const reloaded = await io.readBinary(compressed);
  const after = reloaded.getRoot().listAccessors().map(a => ({count: a.getCount(), type: a.getType()}));
  if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Accessor count changed');
  for (const accessor of reloaded.getRoot().listAccessors()) if (!Array.from(accessor.getArray()).every(Number.isFinite)) throw Error('Nonfinite geometry');
  await fs.writeFile(path.join(dir, model.file), compressed);
  model.originalBytes = original.length; model.bytes = compressed.length;
  model.compression = 'EXT_meshopt_compression'; model.nodeReloadValidated = true;
  model.colorPrimitives = reloaded.getRoot().listMeshes().reduce((sum,m)=>sum+m.listPrimitives().filter(p=>p.getAttribute('COLOR_0')).length,0);
}
manifest.compressionNotes = 'Meshopt only; no lossy attribute quantization transform. Verified decoder reload and finite attributes.';
await fs.writeFile(path.join(dir, 'cloud-models-manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest));
