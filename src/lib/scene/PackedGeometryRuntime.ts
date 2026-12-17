import packs from 'virtual:packed-furniture';
import { registerFurniturePack } from './home/FurnitureDecode';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

let pending: Promise<void> | undefined;

async function unpack(bytes: ArrayBuffer) {
  if (typeof DecompressionStream === 'function') {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }
  // 旧版 WebGL 浏览器仍能使用相同附件；只在需要时加载解码器。
  const { gunzipSync } = await import('three/examples/jsm/libs/fflate.module.js');
  const decoded = gunzipSync(new Uint8Array(bytes));
  return new Uint8Array(decoded).buffer;
}

/** 加载与引擎模块并行；构造场景前顶点必须全部到齐，碰撞无需占位模型。 */
export function preparePackedFurniture(): Promise<void> {
  if (pending) return pending;
  pending = Promise.all(packs.map(async pack => {
    let cause: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await fetch(pack.url);
        if (!response.ok) throw Error('家具模型加载失败');
        const encoded = new Uint8Array(await unpack(await response.arrayBuffer()));
        if (encoded.byteLength !== pack.encodedBytes) throw Error('家具模型长度校验失败');
        await MeshoptDecoder.ready;
        const decoded = new Uint8Array(pack.bytes);
        for (const segment of pack.segments) MeshoptDecoder.decodeGltfBuffer(
          decoded.subarray(segment.offset, segment.offset + segment.bytes), segment.count, segment.stride,
          encoded.subarray(segment.encodedOffset, segment.encodedOffset + segment.encodedBytes), segment.mode,
        );
        const bytes = decoded.buffer;
        if (globalThis.crypto?.subtle) {
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
          const digest = Array.from(hash, value => value.toString(16).padStart(2, '0')).join('');
          if (digest !== pack.sha256) throw Error('家具模型完整性校验失败');
        }
        return { name: pack.name, bytes };
      } catch (error) { cause = error; }
    }
    throw cause;
  })).then(loaded => { for (const pack of loaded) registerFurniturePack(pack.name, pack.bytes); })
    .catch(error => { pending = undefined; throw error; });
  return pending;
}
