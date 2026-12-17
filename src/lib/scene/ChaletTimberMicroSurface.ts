/** 行列独立相位使用双精度缓存，保留逐像素随机序列和通道取整。 */
export function fillChaletTimberMicroSurface(pixels: Uint8Array, size: number, rand: () => number) {
  const fiberWarp = new Float64Array(size), poreWarp = new Float64Array(size);
  for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2;
    fiberWarp[x] = Math.sin(u * 3) * .7;
    poreWarp[x] = Math.sin(u * 5) * .4;
  }
  for (let y = 0; y < size; y++) {
    const v = y / size * Math.PI * 2, fiberPhase = v * 43, porePhase = v * 91;
    for (let x = 0; x < size; x++) {
      const fiber = Math.sin(fiberPhase + fiberWarp[x]);
      const pores = Math.sin(porePhase + poreWarp[x]);
      const noise = rand() - .5;
      const index = (y * size + x) * 4;
      pixels[index] = Math.round(128 + fiber * 12 + pores * 5 + noise * 4);
      pixels[index + 1] = Math.round(235 + fiber * 4 + noise * 3);
      pixels[index + 2] = 128;
      pixels[index + 3] = 255;
    }
  }
}
