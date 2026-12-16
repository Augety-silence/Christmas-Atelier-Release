import { Check, MapPin, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import iconSheet from '@/assets/discoveries/achievement-icons.png';
import { discoveryCondition, type DiscoveryIcon, type DiscoveryPoint } from '@/lib/keepsakes/discovery';
const cells: Record<DiscoveryIcon, [number, number]> = {
  tree: [0, 0], home: [1, 0], flame: [2, 0], album: [0, 1], gem: [1, 1], film: [2, 1],
  book: [0, 2], cake: [1, 2], star: [2, 2],
};
export function DiscoveryGlyph({ icon, size = 32 }: { icon: DiscoveryIcon; size?: number }) {
  const [column, row] = cells[icon];
  return <span className="discovery-glyph" aria-hidden="true" style={{ width: size, height: size,
    backgroundImage: `url(${iconSheet})`, backgroundPosition: `${column * 50}% ${row * 50}%`,
  } as CSSProperties} />;
}
export function DiscoveryJournal({ points, collected, onClose }: {
  points: DiscoveryPoint[]; collected: ReadonlySet<string>; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selectedId, setSelectedId] = useState(points.find(point => !collected.has(point.id))?.id ?? points[0]?.id);
  const selected = points.find(point => point.id === selectedId);
  useEffect(() => { const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal(); return () => previous?.focus({ preventScroll: true }); }, []);
  const count = points.filter(point => collected.has(point.id)).length;
  return <dialog ref={dialog} className="discovery-journal" aria-label="足迹" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2><MapPin size={20} aria-hidden="true" />足迹</h2><span>{count} / {points.length}</span>
      <button type="button" onClick={onClose} aria-label="关闭足迹"><X size={20} /></button></header>
    <div className="discovery-stamps">{points.map(point => {
      const done = collected.has(point.id);
      return <button key={point.id} type="button" className="discovery-stamp" data-collected={done}
        aria-label={`${point.title}，${done ? '已达成' : '未达成'}，查看条件`} aria-pressed={selectedId === point.id}
        aria-controls="discovery-condition" onClick={() => setSelectedId(point.id)}>
        <i><DiscoveryGlyph icon={point.icon} size={60} />{done && <Check className="stamp-check" size={13} />}</i>
        <span>{point.title}</span>
      </button>;
    })}</div>
    {selected && <article id="discovery-condition" className="discovery-content" aria-live="polite">
      <div className="discovery-condition-heading"><DiscoveryGlyph icon={selected.icon} size={42} />
        <h3>{selected.title}</h3><span>{collected.has(selected.id) ? '已达成' : '未达成'}</span></div>
      <p className="discovery-condition">{discoveryCondition(selected)}</p>
      {collected.has(selected.id) && selected.content && <p className="discovery-memory">{selected.content}</p>}
    </article>}
  </dialog>;
}
export function DiscoveryToast({ point, immersive = false }: { point: DiscoveryPoint; immersive?: boolean }) {
  const toast = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = toast.current;
    const frame = requestAnimationFrame(() => {
      if (!node) return;
      if (node.showPopover) { try { node.showPopover(); } catch { node.removeAttribute('popover'); } }
      else node.removeAttribute('popover');
    });
    return () => { cancelAnimationFrame(frame); if (node?.hidePopover && node.matches(':popover-open')) node.hidePopover(); };
  }, [point.id]);
  return <div ref={toast} popover="manual" className="discovery-toast" data-immersive={immersive}
    role="status" aria-live="polite" aria-atomic="true">
    <DiscoveryGlyph icon={point.icon} size={64} />
    <div><span>成就达成！</span><strong>{point.title}</strong></div>
    <Check size={19} aria-hidden="true" />
  </div>;
}
export function DiscoveryMoment({ onOpen, count, total, immersive = false }: {
  onOpen: () => void;
  count: number; total: number; immersive?: boolean;
}) {
  return <aside className="discovery-moment" data-immersive={immersive} aria-label="足迹">
    {immersive && <button type="button" className="discovery-open" onClick={onOpen} aria-label={`足迹，${count}/${total}`} title="足迹"><MapPin size={21} /></button>}
  </aside>;
}
