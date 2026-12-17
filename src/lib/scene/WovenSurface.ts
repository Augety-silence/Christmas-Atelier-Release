type TextileStyle = 'linen' | 'wool' | 'velvet';

/** 行列独立的经纬量只采样一次，保留原双精度运算与逐通道取整。 */
export function fillWovenSurfacePixels(
  color: Uint8ClampedArray, relief: Uint8ClampedArray, size: number, style: TextileStyle,
) {
  const cell = style === 'wool' ? 10 : style === 'velvet' ? 4 : 12;
  const us = new Float64Array(size), warps = new Float64Array(size);
  const crossings = new Float64Array(size), melanges = new Float64Array(size), slubs = new Float64Array(size);
  for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2;
    us[x] = u; warps[x] = Math.cos(u * cell * 4);
    crossings[x] = Math.cos(u * cell * 2); melanges[x] = Math.cos(u * 2);
    if (style === 'linen') slubs[x] = Math.sin(u * 6);
  }
  for (let y = 0; y < size; y++) {
    const v = y / size * Math.PI * 2;
    const weft = Math.cos(v * cell * 4), crossingV = Math.cos(v * cell * 2);
    const fiberV = Math.sin(v * 7), fiberScale = Math.sin(v * 79), melangeV = Math.sin(v * 2);
    const slubV = style === 'linen' ? Math.sin(v * 6) : 0;
    for (let x = 0; x < size; x++) {
      const u = us[x], warp = warps[x], crossing = crossings[x] * crossingV;
      const fiber = Math.sin(u * 83 + fiberV) * fiberScale;
      let weave = style === 'wool' ? Math.cos((u-v)*32)*.45 + (warp+weft)*.16 : fiber*.18 + warp*.08;
      if (style === 'linen') {
        const warpYarn = ((warp + 1) / 2) ** 2, weftYarn = ((weft + 1) / 2) ** 2;
        const warpOver = (crossing + 1) / 2;
        const yarn = warpYarn * warpOver + weftYarn * (1 - warpOver);
        const slub = Math.sin(v * 12 + slubs[x] * .35) * warpOver +
          Math.sin(u * 12 + slubV * .35) * (1 - warpOver);
        weave = (yarn - .45) * .95 + slub * yarn * .045;
      }
      const melange = Math.sin(u*3+melangeV) * Math.sin(v*5+melanges[x]);
      const luminance = Math.round(239 + weave * (style==='linen'?12:7) + fiber * 2 + melange * (style==='wool'?7:4));
      const elevation = Math.round(146 + weave * 59 + fiber * 9), i = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) { color[i+k] = luminance; relief[i+k] = elevation; }
      relief[i+1] = Math.round(247 + weave * 6);
      color[i+3] = relief[i+3] = 255;
    }
  }
}
