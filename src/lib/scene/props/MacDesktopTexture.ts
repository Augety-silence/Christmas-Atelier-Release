import * as THREE from 'three';

/** 自绘暖色桌面，内容随项目生成；无需网络图片或每帧上传。 */
export function createMacDesktopTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 640;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const sky = ctx.createLinearGradient(0, 0, 0, 640);
    sky.addColorStop(0, '#dccdb9'); sky.addColorStop(1, '#8f6751');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, 1024, 640);
    const dune = (y: number, color: string, bend: number) => {
      ctx.beginPath(); ctx.moveTo(0, y);
      ctx.bezierCurveTo(240, y - bend, 590, y + bend, 1024, y - 80);
      ctx.lineTo(1024, 640); ctx.lineTo(0, 640); ctx.closePath();
      ctx.fillStyle = color; ctx.fill();
    };
    dune(340, '#c6a18a', 170); dune(450, '#b38c72', -160); dune(550, '#94735d', 140);
    ctx.fillStyle = '#e9ddcb'; ctx.fillRect(0, 0, 1024, 26);
    ctx.fillStyle = '#493c32'; ctx.font = '600 12px -apple-system, Arial, sans-serif';
    ctx.fillText('访达    文件    编辑    显示    前往    窗口    帮助', 22, 18);
    ctx.fillText('周二  10:24', 916, 18);
    ctx.shadowColor = 'rgba(46,28,17,.23)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 12;
    ctx.fillStyle = '#faf5eb'; ctx.beginPath(); ctx.roundRect(200, 95, 625, 405, 14); ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.fillStyle = '#e9dfd0'; ctx.fillRect(200, 123, 625, 1);
    ['#d58d79', '#d2b074', '#97a884'].forEach((color, i) => {
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(218 + i * 18, 110, 5, 0, Math.PI * 2); ctx.fill();
    });
    ctx.font = '12px -apple-system, Arial, sans-serif'; ctx.fillStyle = '#74634f';
    ctx.fillText('一个安静的下午', 454, 114);
    ctx.fillStyle = '#ebe0cc'; ctx.beginPath(); ctx.roundRect(225, 150, 260, 305, 6); ctx.fill();
    const paper = ctx.createLinearGradient(225, 150, 485, 455);
    paper.addColorStop(0, '#d6bea0'); paper.addColorStop(1, '#b28e6f');
    ctx.fillStyle = paper; ctx.fillRect(225, 160, 260, 220);
    ctx.fillStyle = '#a78468'; ctx.beginPath(); ctx.moveTo(225, 322);
    ctx.bezierCurveTo(295, 210, 393, 360, 485, 265); ctx.lineTo(485, 380); ctx.lineTo(225, 380); ctx.fill();
    ctx.fillStyle = '#7c6650'; ctx.font = '13px -apple-system, Arial, sans-serif';
    ctx.fillText('慢慢过，把小事记下来。', 244, 412);
    ctx.fillStyle = '#4c4034'; ctx.font = '500 24px Georgia, Songti SC, serif';
    ctx.fillText('慢一点，也很好。', 516, 188);
    ctx.fillStyle = '#806f5b'; ctx.font = '14px -apple-system, Arial, sans-serif';
    ['一杯热饮。', '一本还没合上的书。', '今天不必着急。'].forEach((line, i) =>
      ctx.fillText(line, 517, 231 + i * 26));
    ctx.strokeStyle = '#ddcfba'; ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {ctx.beginPath(); ctx.moveTo(516, 348 + i * 28); ctx.lineTo(783, 348 + i * 28); ctx.stroke();}
    ctx.fillStyle = 'rgba(244,234,217,.75)'; ctx.beginPath(); ctx.roundRect(295, 559, 435, 65, 17); ctx.fill();
    ['#7994a1', '#a4967d', '#bca175', '#97a38a', '#d1b097', '#a8a2b4', '#a58067', '#ddd4c6'].forEach((color, i) => {
      const x = 308 + i * 52;
      ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, 571, 41, 41, 10); ctx.fill();
      ctx.strokeStyle = '#f6f0e5'; ctx.lineWidth = 2.2; ctx.beginPath();
      if (i % 3 === 0) {ctx.moveTo(x + 10, 594); ctx.quadraticCurveTo(x + 20, 607, x + 31, 594);}
      else if (i % 3 === 1) {ctx.moveTo(x + 12, 581); ctx.lineTo(x + 29, 581); ctx.lineTo(x + 29, 602); ctx.lineTo(x + 12, 602); ctx.closePath();}
      else {ctx.arc(x + 20.5, 591.5, 10, 0, Math.PI * 2);}
      ctx.stroke();
    });
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'Mac · 暖色静态桌面';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
