/** 静态雪粒按行列复用单坐标弯曲量，保留原像素计算顺序与双精度。 */
export function fillLandscapeMicroSurfacePixels(pixels: Uint8Array, size: number) {
  const angles = new Float64Array(size), crossGrain = new Float64Array(size);
  for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2;
    angles[x] = u; crossGrain[x] = Math.sin(u * 7);
  }
  for (let y = 0; y < size; y++) {
    const v = y / size * Math.PI * 2, bend = Math.sin(v * 11);
    for (let x = 0; x < size; x++) {
      const u = angles[x];
      const grain = Math.sin(u * 43 + bend) * Math.sin(v * 47 + crossGrain[x]);
      const soft = Math.cos(u * 9 + v * 13) * Math.cos(v * 17 - u * 5);
      const i = (y * size + x) * 4;
      pixels[i] = Math.round(128 + grain * 9 + soft * 4);
      pixels[i + 1] = Math.round(244 + grain * 3);
      pixels[i + 2] = 128; pixels[i + 3] = 255;
    }
  }
}
