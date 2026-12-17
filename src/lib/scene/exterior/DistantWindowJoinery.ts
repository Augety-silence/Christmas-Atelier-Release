import * as THREE from 'three';

export const VILLAGE_WINDOW_PANES = [
  { x: -0.27, y: 0.38, z: 0.502, turn: 0, w: 0.18, h: 0.24 },
  { x: 0.27, y: 0.38, z: 0.502, turn: 0, w: 0.18, h: 0.24 },
  { x: -0.502, y: 0.38, z: 0.12, turn: -Math.PI / 2, w: 0.2, h: 0.23 },
  { x: 0.502, y: 0.38, z: -0.12, turn: Math.PI / 2, w: 0.2, h: 0.23 },
  { x: 0, y: 0.76, z: 0.502, turn: 0, w: 0.1, h: 0.12 },
] as const;

/** 五窗共用实体空心窗套，背面嵌墙；窗台接住下框，仍合入原屋体批次。 */
export function distantWindowJoinery() {
  return VILLAGE_WINDOW_PANES.flatMap((pane, index) => {
    const a = pane.w / 2, b = pane.h / 2, border = .008;
    const outline = new THREE.Shape();
    outline.moveTo(-a - border, -b - border); outline.lineTo(a + border, -b - border);
    outline.lineTo(a + border, b + border); outline.lineTo(-a - border, b + border); outline.closePath();
    const opening = new THREE.Path();
    opening.moveTo(-a, -b); opening.lineTo(-a, b);
    opening.lineTo(a, b); opening.lineTo(a, -b); opening.closePath();
    outline.holes.push(opening);
    const frame = new THREE.ExtrudeGeometry(outline, { depth: .018, bevelEnabled: false });
    frame.translate(0, 0, -.003);
    const sill = new THREE.BoxGeometry(pane.w + border * 2, .015, .067);
    sill.translate(0, -b - .012, .0305);
    // 暖窗图集位于外面；没有点灯的窗仍能看到暗玻璃，不能露出背后的木墙。
    const glass = new THREE.BoxGeometry(pane.w, pane.h, .002);
    glass.translate(0, 0, -.002);
    return [frame, sill, glass].map((geometry, kind) => {
      geometry.rotateY(pane.turn); geometry.translate(pane.x, pane.y, pane.z);
      return { geometry, tag: kind === 2 ? 11 + index : index * 2 + kind + 1 };
    });
  });
}
