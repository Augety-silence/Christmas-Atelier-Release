/** 真实场景的确定性产品分镜；普通行走和交互不使用本模块。 */
export type CinematicZone = 'exterior' | 'interior' | 'basement';
export type CinematicPoint = readonly [number, number, number];
export type CinematicDetailAction = 'reveal-ring' | 'open-book';
export type CinematicUiAction = 'album' | 'computer' | 'notes' | 'achievements';

interface CinematicActions {
  /** 真实场景物品的name；详情在全黑的镜头边界切换。 */
  readonly inspect?: string;
  /** 总水平摆角（弧度），相对原详情朝向对称慢转。 */
  readonly inspectSweep?: number;
  readonly detailAction?: CinematicDetailAction;
  readonly uiAction?: CinematicUiAction;
  readonly doorOpen?: boolean;
}
export interface CinematicShot extends CinematicActions {
  readonly id: string;
  /** 仅用于分镜清单和审阅，不自动作为屏幕字幕。 */
  readonly label: string;
  readonly zone: CinematicZone;
  readonly start: number;
  readonly duration: number;
  readonly from: CinematicPoint;
  readonly to: CinematicPoint;
  readonly lookFrom: CinematicPoint;
  readonly lookTo: CinematicPoint;
  readonly fov: number;
}
export interface CinematicFrame extends CinematicActions {
  zone: CinematicZone;
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  /** 0为正常画面，1为全黑。所有跳位和详情切换均在黑场内。 */
  fade: number;
  shotId: string;
  shotProgress: number;
  /** 相对原详情朝向的水平角（弧度），不依赖帧调用次数。 */
  inspectYaw: number;
}
export const CINEMATIC_FPS = 60;
export const CINEMATIC_FADE_SECONDS = 0.3;
// 一分钟关键渲染：空间与纪念物交替，减少逐件设备展示。
const SHOT_PLAN: readonly Omit<CinematicShot, 'start'>[] = [
  {"id":"snow-and-hearth","label":"雪夜的家","zone":"exterior","duration":4,"from":[1.7,4,13.6],"to":[1,3.6,11.8],"lookFrom":[2.4,2,-2.8],"lookTo":[3,2,-2.8],"fov":43},
  {"id":"tree-and-hanging-photos","label":"圣诞树与挂照","zone":"exterior","duration":2.5,"from":[-1.4,2.9,5.8],"to":[-1.65,2.8,5.25],"lookFrom":[0,2.9,0],"lookTo":[0,2.7,0],"fov":43},
  {"id":"porch-and-warm-door","label":"门廊与暖光","zone":"exterior","duration":2.5,"from":[5.6,1.8,0.25],"to":[5.3,1.7,-0.05],"lookFrom":[5.6,1.6,-2.55],"lookTo":[5.6,1.4,-2.55],"fov":45,"doorOpen":true},
  {"id":"living-by-the-fire","label":"客厅的暖夜","zone":"interior","duration":3,"from":[0,1.8,3.4],"to":[-0.45,1.8,2.65],"lookFrom":[-2.7,1.1,-1.8],"lookTo":[-2.65,1.12,-2.1],"fov":60},
  {"id":"hearth-and-firewood","label":"柴火与壁炉","zone":"interior","duration":2.5,"from":[-1.6,1.7,-0.3],"to":[-1.52,1.64,-0.34],"lookFrom":[-2.6,1.05,-3.8],"lookTo":[-2.6,1.05,-3.8],"fov":48},
  {"id":"sofa-plush-and-cushions","label":"沙发与毛绒","zone":"interior","duration":2.5,"from":[0.15,1.05,-0.55],"to":[0.05,1,-0.5],"lookFrom":[-2.6,0.58,0.65],"lookTo":[-2.6,0.58,0.65],"fov":57},
  {"id":"desserts-on-the-table","label":"甜点拼盘","zone":"interior","duration":2.5,"from":[-2,1.18,-2.25],"to":[-2.05,1.16,-2.2],"lookFrom":[-2.3,0.5,-1.12],"lookTo":[-2.3,0.5,-1.12],"fov":52,"inspect":"snacks-plate","inspectSweep":0.6},
  {"id":"our-square-album","label":"我们的相册","zone":"interior","duration":4,"from":[-2.8,1.35,-2.25],"to":[-2.85,1.3,-2.25],"lookFrom":[-3,0.446,-1.28],"lookTo":[-3,0.446,-1.28],"fov":52,"uiAction":"album"},
  {"id":"the-long-curved-desk","label":"长弧书桌","zone":"interior","duration":3,"from":[1.15,1.78,-0.1],"to":[1.55,1.75,-0.6],"lookFrom":[2.25,1.1,-3.1],"lookTo":[2.25,1.1,-3.15],"fov":52},
  {"id":"fifty-memories-on-the-wall","label":"五十张照片","zone":"interior","duration":2.5,"from":[2.2,1.85,-2.56],"to":[2.15,1.9,-2.55],"lookFrom":[2.2,2.17,-4.42],"lookTo":[2.2,2.17,-4.42],"fov":52},
  {"id":"kitchen-preparation","label":"厨房与备菜","zone":"interior","duration":2.5,"from":[-4.2,1.65,3.95],"to":[-4.05,1.65,3.9],"lookFrom":[-4.2,1.05,4.95],"lookTo":[-4.2,1.05,4.95],"fov":53},
  {"id":"keepsake-cabinet","label":"纪念物展柜","zone":"interior","duration":3,"from":[3.95,1.66,-0.9],"to":[3.8,1.54,-1.25],"lookFrom":[5.48,1.48,-1.4],"lookTo":[5.48,1.38,-1.4],"fov":56},
  {"id":"keepsake-pooh","label":"维尼水晶球","zone":"interior","duration":3,"from":[3.95,1.66,-1.15],"to":[3.92,1.64,-1.17],"lookFrom":[5.568,1.621,-0.892],"lookTo":[5.568,1.621,-0.892],"fov":52,"inspect":"pooh-crystal-keepsake","inspectSweep":0.82},
  {"id":"keepsake-pig-and-ring","label":"猪猪与钻戒","zone":"interior","duration":3,"from":[3.95,1.66,-1.15],"to":[3.92,1.64,-1.17],"lookFrom":[5.57,1.629,-1.909],"lookTo":[5.57,1.629,-1.909],"fov":52,"inspect":"pig-ice-cream-keepsake","inspectSweep":0.6,"detailAction":"reveal-ring"},
  {"id":"keepsake-necklace","label":"500天项链","zone":"interior","duration":3.5,"from":[3.95,1.66,-1.15],"to":[3.92,1.64,-1.17],"lookFrom":[5.568,1.187,-1.914],"lookTo":[5.568,1.187,-1.914],"fov":52,"inspect":"lucrece-necklace","inspectSweep":0.72,"uiAction":"achievements"},
  {"id":"winter-pastel-scarf","label":"雾蓝粉灰围巾","zone":"interior","duration":3,"from":[2.5,1.8,3.2],"to":[2.55,1.82,3.17],"lookFrom":[3.07,1.568,5.215],"lookTo":[3.07,1.568,5.215],"fov":50,"inspect":"entry-pastel-scarf","inspectSweep":0.82},
  {"id":"bed-and-soft-linen","label":"卧室与床品","zone":"basement","duration":3,"from":[-1.65,1.58,-3.45],"to":[-1.62,1.62,-3.15],"lookFrom":[-3.75,0.85,-3],"lookTo":[-3.75,0.8,-2.9],"fov":55},
  {"id":"projector-and-its-beam","label":"床头投影仪","zone":"basement","duration":2.5,"from":[-0.8,1.6,-3],"to":[-0.7,1.5,-3.12],"lookFrom":[-1.9,0.98,-4.1],"lookTo":[-1.9,0.98,-4.1],"fov":48},
  {"id":"bedroom-cinema","label":"疯狂动物城投影","zone":"basement","duration":4,"from":[-1.4,1.78,-1.05],"to":[-1.65,1.8,-0.7],"lookFrom":[-3.75,2.45,5.949],"lookTo":[-3.75,2.55,5.949],"fov":65},
  {"id":"a-lit-home-in-the-snow","label":"雪夜归家","zone":"exterior","duration":3.5,"from":[3,3.2,11.5],"to":[2.3,3.6,13],"lookFrom":[2.8,2.1,-3.6],"lookTo":[2.8,2.1,-3.6],"fov":43},
];
let start = 0;
export const CINEMATIC_SHOTS: readonly CinematicShot[] = SHOT_PLAN.map(shot => {
  const result = { ...shot, start };
  start += shot.duration;
  return result;
});
export const CINEMATIC_DURATION = start;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const smooth = (value: number) => value * value * (3 - 2 * value);
const mix = (from: CinematicPoint, to: CinematicPoint, progress: number): [number, number, number] => [
  from[0] + (to[0] - from[0]) * progress,
  from[1] + (to[1] - from[1]) * progress,
  from[2] + (to[2] - from[2]) * progress,
];
export function sampleCinematicTour(time: number): CinematicFrame {
  const seconds = clamp(Number.isFinite(time) ? time : 0, 0, CINEMATIC_DURATION);
  const shot = CINEMATIC_SHOTS.find(value => seconds < value.start + value.duration)
    ?? CINEMATIC_SHOTS[CINEMATIC_SHOTS.length - 1];
  const local = seconds - shot.start;
  const progress = smooth(clamp(local / shot.duration, 0, 1));
  const reveal = smooth(clamp(local / CINEMATIC_FADE_SECONDS, 0, 1));
  const conceal = smooth(clamp((shot.duration - local) / CINEMATIC_FADE_SECONDS, 0, 1));
  return {
    zone: shot.zone,
    position: mix(shot.from, shot.to, progress),
    target: mix(shot.lookFrom, shot.lookTo, progress),
    fov: shot.fov,
    fade: 1 - Math.min(reveal, conceal),
    shotId: shot.id,
    shotProgress: progress,
    inspect: shot.inspect,
    inspectSweep: shot.inspectSweep,
    inspectYaw: (progress - 0.5) * (shot.inspectSweep ?? 0),
    detailAction: shot.detailAction,
    uiAction: shot.uiAction,
    doorOpen: shot.doorOpen,
  };
}
