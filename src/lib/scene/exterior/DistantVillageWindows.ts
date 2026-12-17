import * as THREE from 'three';

/** 四种有帘、有窗洞阴影的暖窗共用64px图集，没有透明层或真实灯。 */
export function distantVillageWindowAtlas() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d'); if (!c) throw Error('远村窗光纹理无法生成');
  for (let tile = 0; tile < 4; tile++) {
    c.save(); c.translate(tile % 2 * 32, Math.floor(tile / 2) * 32);
    c.fillStyle = '#765e42'; c.fillRect(0, 0, 32, 32);
    const light = c.createLinearGradient(4, 3, 26, 30);
    light.addColorStop(0, ['#be945e', '#a87e4c', '#c29c67', '#ad8658'][tile]);
    light.addColorStop(.45, ['#efce97', '#ddb978', '#eed6a8', '#e7c18b'][tile]);
    light.addColorStop(1, '#cfa875'); c.fillStyle = light; c.fillRect(3, 3, 26, 26);
    // 窗洞暗边和上沿薄帘，保留窗后空间；左右开合程度各户不同。
    c.fillStyle = '#ac8758'; c.fillRect(3, 3, 26, 3); c.fillRect(3, 3, 1, 26);
    for (const side of [-1, 1]) {
      const width = tile === 1 && side === -1 ? 10 : tile === 3 ? 7 : 4;
      const x = side === -1 ? 3 : 29 - width;
      const linen = c.createLinearGradient(x, 0, x + width, 0);
      linen.addColorStop(0, '#b99c72'); linen.addColorStop(.45, '#dbc398'); linen.addColorStop(1, '#af9268');
      c.fillStyle = linen; c.beginPath(); c.moveTo(x, 5); c.lineTo(x + width, 5);
      c.bezierCurveTo(x + width - 1, 13, x + width + 1, 23, x + width - 1, 29);
      c.lineTo(x, 29); c.closePath(); c.fill();
    }
    c.fillStyle = '#94744c'; c.fillRect(15, 2, 2, 28); c.fillRect(2, 15, 28, 2);
    c.restore();
  }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  texture.name = 'distant-village-opaque-curtain-atlas-64'; return texture;
}

export function addDistantWindowAtlasUV(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.vertexShader = 'attribute float villageWindowTile;\n' + shader.vertexShader;
  shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
    #ifdef USE_MAP
    // 半像素内缩，近景双线性采样不会混入相邻户的窗帘。
    vMapUv = (vMapUv * 31.0 + 0.5) / 64.0 + vec2(mod(villageWindowTile, 2.0), floor(villageWindowTile / 2.0)) * 0.5;
    #endif
  `);
}
