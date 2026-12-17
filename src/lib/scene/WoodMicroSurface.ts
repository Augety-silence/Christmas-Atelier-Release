/** 每行共享沿木纤维方向的弯曲量，保持原像素与随机数消费顺序。 */
export function fillWoodMicroSurfacePixels(pixels: Uint8ClampedArray, size: number, rand: () => number) {
  for (let y = 0; y < size; y++) {
    const v = y / size * Math.PI * 2;
    const poreBend = Math.sin(v * 3) * .7;
    const poreStrength = .65 + .25 * Math.cos(v * 11);
    const fiberBend = Math.sin(v * 2) * .4;
    for (let x = 0; x < size; x++) {
      const u = x / size * Math.PI * 2;
      const pores = Math.sin(u * 67 + poreBend) * poreStrength;
      const fiber = Math.sin(u * 31 + fiberBend), noise = rand() - .5;
      const i = (y * size + x) * 4;
      pixels[i] = Math.round(128 + pores * 12 + fiber * 4 + noise * 5);
      pixels[i + 1] = Math.round(235 + fiber * 3 + noise * 3);
      pixels[i + 2] = 128; pixels[i + 3] = 255;
    }
  }
}
