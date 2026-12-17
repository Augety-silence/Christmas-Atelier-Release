/** 家具木色的弯曲纤维按行计算；取整与低对比色阶保持原公式。 */
export function fillWoodAlbedoPixels(pixels: Uint8ClampedArray, size: number, phase: number) {
  for (let y = 0; y < size; y++) {
    const bend = Math.sin(y / size * Math.PI * 2 + phase) * 12 + Math.sin(y / size * Math.PI * 4) * 3;
    const fiberBend = Math.sin(y * .009) * 1.8, growthScale = Math.sin(y * .007 + phase);
    for (let x = 0; x < size; x++) {
      const fiber = Math.sin((x + bend) * .16 + fiberBend);
      const growth = Math.sin((x + bend) * .031 + phase) * growthScale;
      const value = Math.round(247 - fiber * 3 - growth * 4), i = (y * size + x) * 4;
      pixels[i] = value; pixels[i+1] = value - 2; pixels[i+2] = value - 6; pixels[i+3] = 255;
    }
  }
}
