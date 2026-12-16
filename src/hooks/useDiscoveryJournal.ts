import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { ChristmasScene } from '@/lib/scene/engine';
import { DEFAULT_DISCOVERIES, eventDiscoveries, nearestDiscovery, parseDiscoveries, type DiscoveryPoint, type DiscoveryZone } from '@/lib/keepsakes/discovery';
const STORAGE = 'christmas-discovery-journal-v1';
function saved() {
  try { const value: unknown = JSON.parse(localStorage.getItem(STORAGE) || '[]');
    return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []); }
  catch { return new Set<string>(); }
}
export function useDiscoveryJournal(scene: MutableRefObject<ChristmasScene | null>, zone: DiscoveryZone, active: boolean,
  onComplete?: (point: DiscoveryPoint) => void) {
  const [points, setPoints] = useState(DEFAULT_DISCOVERIES);
  const [configurationReady, setConfigurationReady] = useState(false);
  const [collected, setCollected] = useState(saved);
  const seen = useRef(collected);
  const queue = useRef<DiscoveryPoint[]>([]);
  const complete = useRef(onComplete);
  complete.current = onComplete;
  const approach = useRef<{ id: string; since: number } | null>(null);
  const [last, setLast] = useState<DiscoveryPoint | null>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch(`${import.meta.env.BASE_URL}discoveries.json`, { signal: abort.signal })
      .then(r => r.ok ? r.json() : []).then(value => {
        const configured = parseDiscoveries(value);
        if (!abort.signal.aborted && configured.length) {
          setPoints(configured); setConfigurationReady(true);
        }
      }).catch(() => {});
    return () => { abort.abort(); if (timer.current) clearTimeout(timer.current); timer.current = null; queue.current = []; };
  }, []);
  useEffect(() => {
    if (!configurationReady) return;
    const allowed = new Set(points.filter(point => point.enabled).map(point => point.id));
    const next = new Set([...seen.current].filter(id => allowed.has(id)));
    if (next.size === seen.current.size) return;
    seen.current = next; setCollected(next);
    try { localStorage.setItem(STORAGE, JSON.stringify([...next])); } catch { /* 本次仍可使用。 */ }
  }, [points, configurationReady]);
  const collect = useCallback((point: DiscoveryPoint) => {
    if (!point.enabled || seen.current.has(point.id)) return;
    const next = new Set(seen.current); next.add(point.id);
    seen.current = next; setCollected(next);
    try { localStorage.setItem(STORAGE, JSON.stringify([...next])); } catch { /* 无持久化权限时保留本次足迹。 */ }
    queue.current.push(point);
    // 队列逐项呈现，通知与提示音从真实达成事件启动，避免渲染重放。
    const reveal = () => {
      const moment = queue.current.shift();
      if (!moment) { timer.current = null; setLast(null); return; }
      setLast(moment);
      complete.current?.(moment);
      timer.current = setTimeout(reveal, 4200);
    };
    if (!timer.current) reveal();
  }, []);
  const mark = useCallback((event: string) => {
    const actualZone = scene.current?.discoveryPose.zone;
    for (const point of eventDiscoveries(points, event, actualZone)) collect(point);
  }, [points, collect, scene]);
  useEffect(() => {
    approach.current = null;
    if (!active || open) return;
    const poll = () => {
      if (document.hidden) { approach.current = null; return; }
      const pose = scene.current?.discoveryPose;
      const next = pose && pose.zone === zone ? nearestDiscovery(points, zone, pose.position, seen.current,
        position => Boolean(scene.current?.isDiscoveryVisible(position))) : null;
      if (!next) { approach.current = null; return; }
      const now = performance.now();
      if (approach.current?.id !== next.id) { approach.current = { id: next.id, since: now }; return; }
      // 自然靠近即可解锁；短暂穿过、隔墙及后台等待不累计观察时间。
      if (now - approach.current.since >= 600) { approach.current = null; collect(next); }
    };
    poll(); const interval = setInterval(poll, 300);
    const visibility = () => { approach.current = null; };
    document.addEventListener('visibilitychange', visibility);
    return () => { clearInterval(interval); approach.current = null; document.removeEventListener('visibilitychange', visibility); };
  }, [active, scene, zone, points, open, collect]);
  return { points: points.filter(point => point.enabled), collected, last, open, setOpen, mark };
}
