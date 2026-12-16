import { ChevronDown, ChevronUp, CircleSlash, Eye, Hand, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { SceneInteractionState } from '@/lib/scene/interactionState';
import '../routes/exploration.css';

type Direction = 'forward' | 'backward';
interface Props {
  state: SceneInteractionState;
  onActivate: () => void;
  onCancel: () => void;
  onMove: (direction: Direction, pressed: boolean) => void;
  movementEnabled: boolean;
}

function HeldMoveButton({ direction, onMove }: {
  direction: Direction;
  onMove: Props['onMove'];
}) {
  const pointer = useRef<number | null>(null);
  const callback = useRef(onMove);
  callback.current = onMove;
  const [pressed, setPressed] = useState(false);
  const finish = (event?: PointerEvent<HTMLButtonElement>) => {
    if (pointer.current === null || (event && event.pointerId !== pointer.current)) return;
    pointer.current = null;
    setPressed(false);
    callback.current(direction, false);
  };
  useEffect(() => {
    const release = () => finish();
    const hidden = () => { if (document.hidden) release(); };
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', hidden);
      if (pointer.current !== null) {
        pointer.current = null;
        callback.current(direction, false);
      }
    };
  }, [direction]);
  const down = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || pointer.current !== null) return;
    event.preventDefault();
    event.stopPropagation();
    pointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    setPressed(true);
    callback.current(direction, true);
  };
  return (
    <button type="button" className="exploration-move" aria-label={direction === 'forward' ? '按住向前走' : '按住向后走'}
      data-pressed={pressed} onPointerDown={down} onPointerUp={finish}
      onPointerCancel={finish} onLostPointerCapture={finish}
      onContextMenu={event => event.preventDefault()}>
      {direction === 'forward' ? <ChevronUp size={23} aria-hidden="true" /> : <ChevronDown size={23} aria-hidden="true" />}
    </button>
  );
}

function useBadgeVisibility(phase: SceneInteractionState['phase']) {
  const badge = useRef<HTMLDivElement>(null);
  const current = useRef(phase);
  current.current = phase;
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    let active = false;
    let keyboard = false;
    let left = false;
    const inCanvas = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('.scene-canvas'));
    const inBadge = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('.exploration-badge'));
    const update = () => {
      const node = badge.current;
      if (!node) return;
      const shown = !document.hidden && current.current !== 'idle' &&
        (active || keyboard || (!left && current.current !== 'hover'));
      if (node.dataset.visible !== String(shown)) {
        node.dataset.visible = String(shown);
        node.setAttribute('aria-hidden', String(!shown));
      }
    };
    refresh.current = update;
    const move = (event: globalThis.PointerEvent) => {
      if (inBadge(event.target)) return;
      active = inCanvas(event.target);
      keyboard = false;
      left = !active;
      update();
    };
    const leave = (event: globalThis.PointerEvent) => {
      // 触屏抬手的 pointerout 不是离开画布，保留交互按钮。
      if (event.pointerType === 'touch' && !event.relatedTarget) return;
      if (!inCanvas(event.target) || inCanvas(event.relatedTarget) || inBadge(event.relatedTarget)) return;
      active = false;
      keyboard = false;
      left = true;
      update();
    };
    const hide = () => { active = false; keyboard = false; left = true; update(); };
    const hidden = () => { if (document.hidden) hide(); };
    const key = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'e' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true],dialog')) return;
      if (!active) { keyboard = true; left = false; }
      update();
    };
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerdown', move, true);
    document.addEventListener('pointerout', leave, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('blur', hide);
    update();
    return () => {
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerdown', move, true);
      document.removeEventListener('pointerout', leave, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('blur', hide);
      refresh.current = () => {};
    };
  }, []);
  useEffect(() => { refresh.current(); }, [phase]);
  return badge;
}

function shortAction(state: SceneInteractionState) {
  if (state.phase === 'approaching') return '靠近中';
  if (state.phase === 'blocked') return '受阻';
  if (state.actionLabel === '靠近') return '靠近';
  if (state.actionLabel.includes('拿起') || state.actionLabel.includes('拾取')) return '拾取';
  return '查看';
}

export function SceneInteractionHint({ state, onActivate, onCancel, onMove, movementEnabled }: Props) {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(any-pointer: coarse)');
    const update = () => setCoarse(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const badge = useBadgeVisibility(state.phase);
  const actionable = Boolean(state.actionLabel);
  const action = shortAction(state);
  const label = state.phase === 'approaching' ? `正在靠近${state.name}`
    : state.phase === 'blocked' ? `${state.name}暂时无法靠近`
      : state.phase === 'ready' ? actionable ? `${state.name}，${state.actionLabel}` : `${state.name}，已到观察位置`
        : `${state.name}，按 E ${action}`;
  const icon = state.phase === 'approaching' ? <Loader2 size={16} className="exploration-spinner" aria-hidden="true" />
    : state.phase === 'blocked' ? <CircleSlash size={16} aria-hidden="true" />
      : !actionable && state.phase === 'ready' ? <Eye size={16} aria-hidden="true" />
        : coarse ? <Hand size={19} aria-hidden="true" /> : <kbd aria-hidden="true">E</kbd>;
  return (
    <>
      <div ref={badge} className="exploration-badge" data-phase={state.phase} data-coarse={coarse}
        role="status" aria-label={label}>
        {coarse && (state.phase === 'hover' || (state.phase === 'ready' && actionable))
          ? <button type="button" onClick={onActivate} aria-label={label}>{icon}<span aria-hidden="true">{action}</span></button>
          : coarse && state.phase === 'approaching'
            ? <button type="button" onClick={onCancel} aria-label={`取消靠近${state.name}`}><X size={18} aria-hidden="true" /><span aria-hidden="true">取消</span></button>
            : <>{icon}<span aria-hidden="true">{action}</span></>}
      </div>
      {movementEnabled && coarse && <div className="exploration-walk" role="group" aria-label="按住行走，拖动画面环顾">
        <HeldMoveButton direction="forward" onMove={onMove} />
        <HeldMoveButton direction="backward" onMove={onMove} />
      </div>}
    </>
  );
}
