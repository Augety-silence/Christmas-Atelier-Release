import type { ChristmasScene } from '@/lib/scene/engine';
import type { DeskContentKind } from '@/lib/scene/home/DeskExam';
import type { SceneInteractionState } from '@/lib/scene/interactionState';
import type { SceneSettings } from '@/lib/scene/types';
import { SceneStartupTrace } from '@/lib/scene/SceneStartupTrace';
import { type MutableRefObject, useEffect, useRef } from 'react';

interface Props {
  settings: SceneSettings;
  sceneRef: MutableRefObject<ChristmasScene | null>;
  onReady: (needles: number) => void;
  onError: (message: string) => void;
  onPhotoSelect: (id: string, opening: 'front' | 'spread') => void;
  onRoomChange: (inside: boolean) => void;
  onRoomRendered?: () => void;
  onFireToggle: () => void;
  onTravel: (busy: boolean, label?: string, cancelled?: boolean) => void;
  onInteractionChange: (state: SceneInteractionState) => void;
  explorationEnabled?: boolean;
  interactive?: boolean;
  deferRendering?: boolean;
  onLevelChange: (basement: boolean) => void;
  onGiftView: (name: string | null) => void;
  onDeskEgg: (kind: DeskContentKind) => void;
}
export function ChristmasCanvas({
  settings,
  sceneRef,
  onReady,
  onError,
  onPhotoSelect,
  onRoomChange,
  onRoomRendered,
  onFireToggle,
  onTravel,
  onLevelChange,
  onGiftView,
  onDeskEgg,
  onInteractionChange,
  explorationEnabled = true,
  interactive = true,
  deferRendering = false,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const initial = useRef(settings);
  const deferred = useRef(deferRendering);
  deferred.current = deferRendering;
  const exploration = useRef(explorationEnabled);
  exploration.current = explorationEnabled;
  const interaction = useRef(interactive);
  interaction.current = interactive;
  const callbacks = useRef({
    onReady,
    onError,
    onPhotoSelect,
    onRoomChange,
    onRoomRendered,
    onFireToggle,
    onTravel,
    onLevelChange,
    onGiftView,
    onDeskEgg,
    onInteractionChange,
  });
  callbacks.current = {
    onReady,
    onError,
    onPhotoSelect,
    onRoomChange,
    onRoomRendered,
    onFireToggle,
    onTravel,
    onLevelChange,
    onGiftView,
    onDeskEgg,
    onInteractionChange,
  };
  useEffect(() => {
    let cancelled = false;
    const host = container.current;
    if (!host) return;
    const startup = SceneStartupTrace.create(host);
    const error = (event: Event) =>
      callbacks.current.onError((event as CustomEvent<string>).detail);
    host.addEventListener('scene-error', error);
    const select = (event: Event) =>
      callbacks.current.onPhotoSelect((event as CustomEvent<string>).detail, 'spread');
    host.addEventListener('memory-select', select);
    const album = (event: Event) =>
      callbacks.current.onPhotoSelect((event as CustomEvent<string>).detail, 'front');
    host.addEventListener('album-open', album);
    const room = (event: Event) =>
      callbacks.current.onRoomChange((event as CustomEvent<boolean>).detail);
    const fire = () => callbacks.current.onFireToggle();
    host.addEventListener('room-change', room);
    const rendered = () => callbacks.current.onRoomRendered?.();
    host.addEventListener('room-rendered', rendered);
    host.addEventListener('fire-toggle', fire);
    const start = (event: Event) => callbacks.current.onTravel(true,
      (event as CustomEvent<boolean>).detail ? '走进木屋' : '回到雪夜');
    const floorStart = (event: Event) => callbacks.current.onTravel(true,
      (event as CustomEvent<boolean>).detail ? 'Welcome to Zootopia' : '回到暖厅');
    const appearanceStart = (event: Event) => callbacks.current.onTravel(true,
      (event as CustomEvent<string>).detail);
    const end = (event: Event) => callbacks.current.onTravel(
      false, undefined, (event as CustomEvent<{ cancelled?: boolean }>).detail?.cancelled,
    );
    host.addEventListener('room-start', start);
    host.addEventListener('room-end', end);
    host.addEventListener('floor-start', floorStart);
    host.addEventListener('floor-end', end);
    host.addEventListener('appearance-start', appearanceStart);
    host.addEventListener('appearance-end', end);
    const level = (event: Event) =>
      callbacks.current.onLevelChange((event as CustomEvent<boolean>).detail);
    const gift = (event: Event) =>
      callbacks.current.onGiftView(
        (event as CustomEvent<string | null>).detail,
      );
    host.addEventListener('level-change', level);
    host.addEventListener('gift-view-change', gift);
    const deskEgg = (event: Event) =>
      callbacks.current.onDeskEgg(
        (event as CustomEvent<DeskContentKind>).detail,
      );
    host.addEventListener('desk-easter-egg', deskEgg);
    const interactionChange = (event: Event) => callbacks.current.onInteractionChange(
      (event as CustomEvent<SceneInteractionState>).detail);
    host.addEventListener('scene-interaction-change', interactionChange);
    startup?.mark('module-import-start');
    Promise.all([
      import('@/lib/scene/engine'),
      import('@/lib/scene/PackedGeometryRuntime').then(module => module.preparePackedFurniture()),
    ])
      .then(([{ ChristmasScene: Engine }]) => {
        if (cancelled) return;
        startup?.mark('module-import-end');
        try {
          startup?.mark('constructor-start');
          const engine = new Engine(host, initial.current);
          startup?.mark('constructor-end');
          sceneRef.current = engine;
          engine.deferRendering(deferred.current || Boolean(engine.requiresPreparedRendering));
          engine.holdPresentation(!interaction.current);
          engine.setExplorationEnabled(exploration.current);
          callbacks.current.onReady(engine.needleCount);
        } catch (cause) {
          startup?.mark('startup-error');
          startup?.dispose();
          callbacks.current.onError(
            cause instanceof Error
              ? cause.message
              : '无法启动三维场景，请使用支持 WebGL 2 的浏览器。',
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        startup?.mark('module-import-error');
        startup?.dispose();
        callbacks.current.onError('三维模块加载失败，请刷新后重试。');
      });
    return () => {
      cancelled = true;
      host.removeEventListener('scene-error', error);
      host.removeEventListener('memory-select', select);
      host.removeEventListener('album-open', album);
      host.removeEventListener('room-change', room);
      host.removeEventListener('room-rendered', rendered);
      host.removeEventListener('fire-toggle', fire);
      host.removeEventListener('room-start', start);
      host.removeEventListener('room-end', end);
    host.removeEventListener('floor-start', floorStart);
      host.removeEventListener('floor-end', end);
    host.removeEventListener('appearance-start', appearanceStart);
    host.removeEventListener('appearance-end', end);
      host.removeEventListener('level-change', level);
      host.removeEventListener('gift-view-change', gift);
      host.removeEventListener('desk-easter-egg', deskEgg);
      host.removeEventListener('scene-interaction-change', interactionChange);
      try {
        sceneRef.current?.dispose();
      } finally {
        sceneRef.current = null;
        startup?.dispose();
      }
    };
  }, [sceneRef]);
  useEffect(() => {
    initial.current = settings;
    sceneRef.current?.presentSettings(settings);
  }, [settings, sceneRef]);
  useEffect(() => {
    sceneRef.current?.holdPresentation(!interactive);
  }, [interactive, sceneRef]);
  useEffect(() => {
    sceneRef.current?.deferRendering(deferRendering);
  }, [deferRendering, sceneRef]);
  useEffect(() => {
    sceneRef.current?.setExplorationEnabled(explorationEnabled);
  }, [explorationEnabled, sceneRef]);
  return (
    <div ref={container} className="scene-canvas" data-testid="scene-canvas" />
  );
}
