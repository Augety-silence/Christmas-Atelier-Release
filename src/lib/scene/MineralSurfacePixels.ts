/** 静态矿物与金属微表面；保留原随机次序及RGBA，仅共享每行常量。 */
export function fillMineralSurfacePixels(albedo: Uint8ClampedArray, relief: Uint8ClampedArray,
  size: number, family: 'mineral' | 'metal', random: () => number) {
  for (let y = 0; y < size; y++) {
    // 金属不使用云纹；只计算这一行的拉丝亮度。
    const bend = family === 'mineral' ? Math.sin(y / size * Math.PI * 4) : 0;
    const cloudRow = family === 'mineral' ? Math.sin(y / size * Math.PI * 6) : 0;
    const brushedRow = family === 'metal' ? Math.sin(y / size * Math.PI * 180) * .5 : 0;
    for (let x = 0; x < size; x++) {
      const noise = random() - .5;
      const grain = family === 'metal' ? brushedRow + noise * .18
        : Math.sin(x / size * Math.PI * 8 + bend) * cloudRow * .3 + noise * .5;
      const i = (y * size + x) * 4;
      const color = Math.round(244 + grain * (family === 'metal' ? 3 : 16));
      albedo[i] = albedo[i + 1] = albedo[i + 2] = color;
      relief[i] = Math.round(128 + grain * 68);
      relief[i + 1] = Math.round((family === 'metal' ? 191 : 224) + grain * 12);
      relief[i + 2] = 128;
      albedo[i + 3] = relief[i + 3] = 255;
    }
  }
}
