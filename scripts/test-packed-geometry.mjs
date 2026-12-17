import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import { packFurniture, packedGeometryPlugin } from './packed-geometry-plugin.mjs';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

await MeshoptDecoder.ready;

const api = {};
vm.runInNewContext(ts.transpileModule(readFileSync('src/lib/scene/home/FurnitureDecode.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: api, Uint8Array, ArrayBuffer, atob });
const plugin = packedGeometryPlugin();
plugin.configResolved({ root: process.cwd(), command: 'build' });
const models = packFurniture(process.cwd()), rows = [];
assert.throws(() => api.decodeFurnitureBuffer('packed-v1|missing|0|4'));
for (const model of models) {
  const encoded = gunzipSync(model.packed), unpacked = Buffer.alloc(model.bytes.length);
  assert.deepEqual(encoded, model.encoded);
  for (const segment of model.segments) MeshoptDecoder.decodeGltfBuffer(
    unpacked.subarray(segment.offset, segment.offset + segment.bytes), segment.count, segment.stride,
    encoded.subarray(segment.encodedOffset, segment.encodedOffset + segment.encodedBytes), segment.mode,
  );
  assert.deepEqual(unpacked, model.bytes);
  api.registerFurniturePack(model.name, unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength));
  const code = 'export default ' + JSON.stringify(JSON.parse(model.source));
  const output = plugin.transform(code, model.file).code;
  const escaped = plugin.transform('JSON.parse(' + JSON.stringify(JSON.stringify(JSON.parse(model.source))) + ')', model.file).code;
  const escapedData = vm.runInNewContext(escaped);
  const data = JSON.parse(output.slice('export default '.length)), original = JSON.parse(model.source);
  assert.equal(JSON.stringify(escapedData), JSON.stringify(data));
  let attributes = 0, vertices = 0, triangles = 0;
  data.meshes.forEach((mesh, m) => mesh.primitives.forEach((primitive, p) => {
    const source = original.meshes[m].primitives[p];
    for (const [name, attribute] of Object.entries(primitive.attributes)) {
      const bytes = Buffer.from(api.decodeFurnitureBuffer(attribute.data));
      assert.deepEqual(bytes, Buffer.from(source.attributes[name].data, 'base64'));
      assert.equal(api.decodeFurnitureBuffer(attribute.data), api.decodeFurnitureBuffer(attribute.data));
      assert.equal(attribute.size, source.attributes[name].size);
      if (name === 'POSITION') vertices += bytes.length / 4 / attribute.size;
      attributes++;
    }
    if (primitive.indices) assert.deepEqual(Buffer.from(api.decodeFurnitureBuffer(primitive.indices)), Buffer.from(source.indices, 'base64'));
    assert.equal(primitive.material, source.material); triangles += primitive.triangles;
  }));
  for (const key of ['nodes', 'roots', 'materials', 'textures', 'images']) assert.deepEqual(data[key], original[key]);
  assert.throws(() => api.decodeFurnitureBuffer(`packed-v1|${model.name}|-4|4`));
  assert.throws(() => api.decodeFurnitureBuffer(`packed-v1|${model.name}|0|${unpacked.length + 4}`));
  rows.push({ model: model.name, vertices, triangles, attributes, rawBytes: model.bytes.length,
    gzipBytes: model.packed.length, originalJsonBytes: Buffer.byteLength(code),
    originalJsonGzipBytes: (await import('node:zlib')).gzipSync(code, { level: 9 }).length,
    packedJsonBytes: Buffer.byteLength(output), exactBytes: true });
}
const total = key => rows.reduce((sum, row) => sum + row[key], 0);
const report = { models: rows, total: { originalJsonBytes: total('originalJsonBytes'),
  originalJsonGzipBytes: total('originalJsonGzipBytes'), binaryGzipBytes: total('gzipBytes'),
  metadataBytes: total('packedJsonBytes'), originalVerticesPreserved: true } };
mkdirSync('docs/iterations/2026-12-17/full-optimization', { recursive: true });
writeFileSync('docs/iterations/2026-12-17/full-optimization/geometry-transport.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report.total));
