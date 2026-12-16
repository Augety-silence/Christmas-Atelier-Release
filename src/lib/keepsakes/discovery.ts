export type DiscoveryZone = 'exterior' | 'interior' | 'basement';
export type DiscoveryIcon = 'tree' | 'home' | 'flame' | 'album' | 'gem' | 'film' | 'book' | 'cake' | 'star';
export interface DiscoveryPoint {
  id: string;
  title: string;
  icon: DiscoveryIcon;
  zone: DiscoveryZone;
  position?: [number, number, number];
  radius: number;
  event?: string;
  content?: string;
  condition?: string;
  enabled: boolean;
}
export const DEFAULT_DISCOVERIES: DiscoveryPoint[] = [
  { id: 'snow-tree', title: '雪夜', icon: 'tree', zone: 'exterior', position: [0, 1.7, 4], radius: 2, enabled: true },
  { id: 'cabin-porch', title: '门廊', icon: 'home', zone: 'exterior', position: [5.4, 1.7, -0.5], radius: 1.7, enabled: true },
  { id: 'fireplace', title: '炉边', icon: 'flame', zone: 'interior', position: [-2.6, 1.7, -1.6], radius: 1.6, event: 'fireplace', enabled: true },
  { id: 'our-album', title: '相册', icon: 'album', zone: 'interior', event: 'album', radius: 1.4, enabled: true },
  { id: '500-days', title: '500天', icon: 'gem', zone: 'interior', event: 'necklace', radius: 1.4, enabled: true },
  { id: 'movie-night', title: '电影夜', icon: 'film', zone: 'basement', position: [-3.7, 1.7, 1], event: 'basement', radius: 2, enabled: true },
  { id: 'reading-corner', title: '书香', icon: 'book', zone: 'interior', position: [-4.5, 1.7, -1.3], radius: 1.5, enabled: true },
  { id: 'home-dinner', title: '晚餐', icon: 'cake', zone: 'interior', position: [-4.2, 1.7, 3.8], radius: 1.4, enabled: true },
  { id: 'frozen-bridge', title: '溪桥', icon: 'star', zone: 'exterior',
    position: [-12.273181289518343, 1.7975098609924316, 4.204102491029518], radius: 2, enabled: true,
    condition: '从门廊沿雪路向左，走到溪桥停留片刻。' },
];
const defaultConditions: Record<string, string> = {
  'snow-tree': '走近圣诞树前的雪地，停留片刻。',
  'cabin-porch': '走到木屋门廊，停留片刻；沿雪路向左可到溪桥。',
  fireplace: '在屋内开启炉火，或走近壁炉停留片刻。',
  'our-album': '在屋内打开照片墙，或打开底部「回忆」中的相册。',
  '500-days': '在一楼展柜里，拿起查看珍珠土星环项链。',
  'movie-night': '走下楼梯进入地下室，即可解锁电影夜。',
  'reading-corner': '走到一楼窗边阅读椅旁，停留片刻。',
  'home-dinner': '走近厨房备餐台，停留片刻。',
};
export function discoveryCondition(point: DiscoveryPoint) {
  if (point.condition?.trim()) return point.condition.trim();
  if (defaultConditions[point.id]) return defaultConditions[point.id];
  const place = { exterior: '屋外', interior: '屋内', basement: '地下室' }[point.zone];
  if (point.position) return `到${place}寻找这个地点，靠近并停留片刻。`;
  return `在${place}完成这个彩蛋对应的互动。`;
}
const zones = new Set<unknown>(['exterior', 'interior', 'basement']);
const icons = new Set<unknown>(['tree', 'home', 'flame', 'album', 'gem', 'film', 'book', 'cake', 'star']);
/** 自定义入口仅接受有界坐标、唯一ID和纯文本；不存在的纪念内容不自动生成。 */
export function parseDiscoveries(value: unknown): DiscoveryPoint[] {
  if (!Array.isArray(value)) return [];
  const result: DiscoveryPoint[] = [], ids = new Set<string>();
  for (const row of value.slice(0, 80)) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    if (typeof r.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(r.id) || ids.has(r.id) ||
        typeof r.title !== 'string' || !r.title.trim() || r.title.length > 30 || !zones.has(r.zone)) continue;
    const position = Array.isArray(r.position) && r.position.length === 3 &&
      r.position.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 100)
      ? r.position as [number, number, number] : undefined;
    const event = typeof r.event === 'string' && /^[a-z][a-z0-9-]{0,49}$/.test(r.event) ? r.event : undefined;
    if (!position && !event) continue;
    ids.add(r.id);
    result.push({ id: r.id, title: r.title.trim(), zone: r.zone as DiscoveryZone,
      icon: icons.has(r.icon) ? r.icon as DiscoveryIcon : 'star', position,
      radius: typeof r.radius === 'number' && Number.isFinite(r.radius) ? Math.max(.5, Math.min(3, r.radius)) : 1.4,
      event, content: typeof r.content === 'string' ? r.content.slice(0, 1200) : '',
      condition: typeof r.condition === 'string' ? r.condition.trim().slice(0, 160) : undefined,
      enabled: r.enabled !== false });
  }
  return result;
}
export function nearestDiscovery(points: DiscoveryPoint[], zone: DiscoveryZone,
  position: { x: number; y: number; z: number }, collected: ReadonlySet<string>,
  visible?: (position: [number, number, number]) => boolean) {
  let nearest: DiscoveryPoint | null = null, distance = Infinity;
  for (const point of points) {
    if (!point.enabled || point.zone !== zone || !point.position || collected.has(point.id)) continue;
    const d = Math.hypot(position.x - point.position[0], position.y - point.position[1], position.z - point.position[2]);
    if (d <= point.radius && d < distance && (!visible || visible(point.position))) { nearest = point; distance = d; }
  }
  return nearest;
}
export function eventDiscoveries(points: DiscoveryPoint[], event: string, zone?: DiscoveryZone) {
  return points.filter(point => point.enabled && point.zone === zone && point.event === event);
}
