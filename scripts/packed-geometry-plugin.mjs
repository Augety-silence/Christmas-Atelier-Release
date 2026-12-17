import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { MeshoptEncoder } from 'meshoptimizer';

await MeshoptEncoder.ready;

const modelNames = ['lounge', 'sofa', 'armchair', 'coffee-table', 'sideboard', 'ottoman', 'floor-lamp'];
const virtualId = 'virtual:packed-furniture';
const resolvedId = '\0' + virtualId;

/** 源工程保留可审计的原始附件；发布时把相同顶点搬出 JavaScript。 */
export function packFurniture(root) {
  return modelNames.map(name => {
    const file = resolve(root, `src/assets/models/home/modern-${name}.json`);
    const source = readFileSync(file, 'utf8');
    const data = JSON.parse(source), replacements = new Map(), parts = [], encodedParts = [], segments = [];
    let length = 0, encodedLength = 0;
    const collect = (value, stride, mode) => {
      if (replacements.has(value)) return;
      const bytes = Buffer.from(value, 'base64');
      if (!bytes.length || bytes.length % 4) throw Error(`无效模型缓冲：${name}`);
      replacements.set(value, `packed-v1|${name}|${length}|${bytes.length}`);
      const count = bytes.length / stride;
      const encoded = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode, 0);
      segments.push({ offset: length, bytes: bytes.length, encodedOffset: encodedLength,
        encodedBytes: encoded.length, count, stride, mode });
      encodedParts.push(Buffer.from(encoded)); encodedLength += encoded.length;
      parts.push(bytes); length += bytes.length;
    };
    for (const mesh of data.meshes) for (const primitive of mesh.primitives) {
      for (const attribute of Object.values(primitive.attributes)) collect(attribute.data, attribute.size * 4, 'ATTRIBUTES');
      if (primitive.indices) collect(primitive.indices, 4, 'INDICES');
    }
    const bytes = Buffer.concat(parts);
    const encoded = Buffer.concat(encodedParts), packed = gzipSync(encoded, { level: 9 });
    return { name, file, source, replacements, bytes, encoded, packed, segments,
      sha256: createHash('sha256').update(bytes).digest('hex') };
  });
}

export function packedGeometryPlugin() {
  let records, command;
  return {
    name: 'atelier-packed-furniture', enforce: 'post',
    configResolved(config) { command = config.command; records = packFurniture(config.root); },
    buildStart() {
      if (command !== 'build') return;
      for (const record of records) record.reference = this.emitFile({ type: 'asset',
        name: `furniture-${record.name}.bin.gz`, source: record.packed });
    },
    resolveId(id) { if (id === virtualId) return resolvedId; },
    load(id) {
      if (id !== resolvedId) return;
      if (command !== 'build') return 'export default [];';
      return 'export default [' + records.map(r => `{name:${JSON.stringify(r.name)},` +
        `url:import.meta.ROLLUP_FILE_URL_${r.reference},bytes:${r.bytes.length},encodedBytes:${r.encoded.length},` +
        `segments:${JSON.stringify(r.segments)},sha256:${JSON.stringify(r.sha256)}}`).join(',') + '];';
    },
    transform(code, id) {
      if (command !== 'build') return;
      const record = records.find(r => r.file === id.split('?')[0]);
      if (!record) return;
      for (const [original, marker] of record.replacements) {
        code = code.split(JSON.stringify(original)).join(JSON.stringify(marker));
        // Vite 对大字段使用 JSON.parse 字符串，内部双引号经过一次转义。
        code = code.split('\\"' + original + '\\"').join('\\"' + marker + '\\"');
      }
      if ([...record.replacements.keys()].some(original => code.includes(original)))
        throw Error(`家具二进制替换不完整：${record.name}`);
      return { code, map: null };
    },
  };
}
