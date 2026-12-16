import { randomSource } from '../materials';

/** 仅霜松采用独立种子；同一组29×23细针保留连通主枝，破除等距镜像。 */
export function drawFrostedPineSpray(ctx: CanvasRenderingContext2D) {
  const rand = randomSource(64127);
  const audit = { seed: 64127, branches: 29, twigs: 0, needles: 0,
    minEndpoint: [Infinity, Infinity], maxEndpoint: [-Infinity, -Infinity],
    minNeedleLength: Infinity, maxNeedleLength: 0, branchStarts: [] as number[] };
  const record = (x: number, y: number) => {
    audit.minEndpoint[0] = Math.min(audit.minEndpoint[0], x);
    audit.minEndpoint[1] = Math.min(audit.minEndpoint[1], y);
    audit.maxEndpoint[0] = Math.max(audit.maxEndpoint[0], x);
    audit.maxEndpoint[1] = Math.max(audit.maxEndpoint[1], y);
  };
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#594c35';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(30, 256); ctx.quadraticCurveTo(490, 246, 1000, 256); ctx.stroke();
  record(30, 256); record(490, 246); record(1000, 256);
  for (let branch = 0; branch < 29; branch++) {
    const x = 35 + branch * 32 + (rand() - .5) * 18;
    audit.branchStarts.push(x);
    const width = Math.sin(branch / 31 * Math.PI) * 180 + 18;
    for (const side of [-1, 1]) {
      const startX = x + (rand() - .5) * 6;
      const stemT = (startX - 30) / 970;
      const startY = 256 - 20 * stemT * (1 - stemT);
      const endX = Math.min(startX + 75 + rand() * 45, 980);
      const endY = startY + side * (width * (.84 + rand() * .28) + (rand() - .5) * 10);
      const dx = endX - startX, dy = endY - startY, axisLength = Math.hypot(dx, dy);
      const tx = dx / axisLength, ty = dy / axisLength;
      ctx.strokeStyle = '#597058'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(startX, startY); ctx.lineTo(endX, endY); ctx.stroke();
      record(startX, startY); record(endX, endY); audit.twigs++;
      for (let leaf = 0; leaf < 23; leaf++) {
        const t = (leaf + .15 + rand() * .65) / 23;
        const nx = startX + dx * t, ny = startY + dy * t;
        for (const flip of [-1, 1]) {
          const length = 19 + rand() * 22, angle = .38 + rand() * .66;
          const forward = Math.cos(angle), spread = Math.sin(angle) * flip;
          // 端点保留至少17px上下透明边；原卡片尺寸、UV和alpha阈值不变。
          const ex = Math.max(24, Math.min(1007, nx + (tx * forward - ty * spread) * length));
          const ey = Math.max(17, Math.min(495, ny + (ty * forward + tx * spread) * length));
          ctx.lineWidth = 1.1 + rand() * 1.1;
          ctx.strokeStyle = rand() > .63
            ? `rgba(224,237,229,${.75 + rand() * .25})`
            : `rgb(${25 + rand() * 24},${55 + rand() * 40},${35 + rand() * 26})`;
          ctx.beginPath(); ctx.moveTo(nx, ny); ctx.lineTo(ex, ey); ctx.stroke();
          record(nx, ny); record(ex, ey); audit.needles++;
          const actualLength = Math.hypot(ex - nx, ey - ny);
          audit.minNeedleLength = Math.min(audit.minNeedleLength, actualLength);
          audit.maxNeedleLength = Math.max(audit.maxNeedleLength, actualLength);
        }
      }
    }
  }
  return audit;
}

/** 只供同纹理对象A/B回放原霜松像素；正式初始化只绘制候选。 */
export function drawOriginalFrostedPineSpray(ctx: CanvasRenderingContext2D) {
  const rand = randomSource(3409);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#594c35';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(30, 256);
  ctx.quadraticCurveTo(490, 246, 1000, 256);
  ctx.stroke();
  for (let branch = 0; branch < 29; branch++) {
    const x = 35 + branch * 32;
    const width = Math.sin((branch / 31) * Math.PI) * 180 + 18;
    for (const side of [-1, 1]) {
      const endX = Math.min(x + 100, 1007);
      const endY = 256 + side * width;
      ctx.strokeStyle = '#597058';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, 256);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      for (let leaf = 0; leaf < 23; leaf++) {
        const t = leaf / 23;
        const nx = x + (endX - x) * t;
        const ny = 256 + (endY - 256) * t;
        const length = 20 + rand() * 28;
        ctx.lineWidth = 1.1 + rand() * 1.1;
        ctx.strokeStyle = rand() > 0.63
          ? `rgba(224,237,229,${0.75 + rand() * 0.25})`
          : `rgb(${25 + rand() * 24},${55 + rand() * 40},${35 + rand() * 26})`;
        for (const flip of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(nx + length * 0.65, ny + side * flip * length * 0.65);
          ctx.stroke();
        }
      }
    }
  }
}
