const packedBuffers = new Map<string, ArrayBuffer>();
const decodedRanges = new Map<string, ArrayBuffer>();

export function registerFurniturePack(name: string, bytes: ArrayBuffer) {
  const previous = packedBuffers.get(name);
  if (previous && previous !== bytes) {
    for (const key of decodedRanges.keys()) if (key.startsWith(`packed-v1|${name}|`)) decodedRanges.delete(key);
  }
  packedBuffers.set(name, bytes);
}

/** 原始顶点逐字节一致；发布资源已预载，不在场景构造时再解码大段字符串。 */
export function decodeFurnitureBuffer(value: string): ArrayBuffer {
  if (value.startsWith('packed-v1|')) {
    const existing = decodedRanges.get(value);
    if (existing) return existing;
    const [, name, start, size] = value.split('|'), offset = Number(start), length = Number(size);
    const packed = packedBuffers.get(name);
    if (!packed || !Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
        offset < 0 || length <= 0 || offset % 4 || length % 4 || offset + length > packed.byteLength)
      throw Error('家具顶点尚未准备完成或缓冲无效');
    const bytes = packed.slice(offset, offset + length);
    decodedRanges.set(value, bytes);
    return bytes;
  }
  const native = Uint8Array as unknown as { fromBase64?: (value: string) => Uint8Array<ArrayBuffer> };
  if (typeof native.fromBase64 === 'function') return native.fromBase64(value).buffer;
  if (typeof atob === 'function') {
    const binary = atob(value), bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }
  // 离线几何审计与较旧运行时仍可读取同一份附件。
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const length = value.length * 3 / 4 - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0);
  const bytes = new Uint8Array(length);
  let at = 0;
  for (let i = 0; i < value.length; i += 4) {
    const n = (alphabet.indexOf(value[i]) << 18) | (alphabet.indexOf(value[i + 1]) << 12) |
      ((alphabet.indexOf(value[i + 2]) & 63) << 6) | (alphabet.indexOf(value[i + 3]) & 63);
    if (at < length) bytes[at++] = n >> 16;
    if (at < length) bytes[at++] = n >> 8;
    if (at < length) bytes[at++] = n;
  }
  return bytes.buffer;
}
