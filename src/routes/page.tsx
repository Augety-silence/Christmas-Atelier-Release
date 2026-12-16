import favicon from '@/assets/favicon.svg';
import { BookDetailControls } from '@/components/BookDetailControls';
import { SceneInteractionHint } from '@/components/SceneInteractionHint';
import { IDLE_INTERACTION, type SceneInteractionState } from '@/lib/scene/interactionState';
import { ChristmasCanvas } from '@/components/ChristmasCanvas';
import { ScenePreparationRetry } from '@/components/ScenePreparationRetry';
import { ExamViewer } from '@/components/ExamViewer';
import { MemoryViewer } from '@/components/MemoryViewer';
import { StudioDock } from '@/components/StudioDock';
import { StudioHeader } from '@/components/StudioHeader';
import { StudioMedia } from '@/components/StudioMedia';
import { StudioArrival } from '@/components/StudioArrival';
import { CabinEntryTransition } from '@/components/CabinEntryTransition';
import { SceneTransition } from '@/components/SceneTransition';
import { DiscoveryJournal, DiscoveryMoment, DiscoveryToast } from '@/components/DiscoveryJournal';
import { useDiscoveryJournal } from '@/hooks/useDiscoveryJournal';
import { useDiscoveryChime } from '@/hooks/useDiscoveryChime';
import { useFullscreenKeyboard } from '@/hooks/useFullscreenKeyboard';
import { useCabinArrival } from '@/hooks/useCabinArrival';
import { type StudioPanel, StudioPanels } from '@/components/StudioPanels';
import { useCabinAmbience } from '@/hooks/useCabinAmbience';
import { useCampfireSound } from '@/hooks/useCampfireSound';
import type { ChristmasScene } from '@/lib/scene/engine';
import { loadExampleMemories } from '@/lib/scene/examples';
import type { DeskContentKind } from '@/lib/scene/home/DeskExam';
import type { MemoryRecord } from '@/lib/scene/memories';
import { PRESET_COVERS } from '@/lib/scene/presetCovers';
import { PRESETS } from '@/lib/scene/presets';
import { DEFAULT_SETTINGS, type SceneSettings } from '@/lib/scene/types';
import { readSettings } from '@/lib/settings';
import { canUseSceneShortcuts } from '@/lib/scene/sceneKeyboard';
import {
  Check,
  Loader2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import './atelier.css';
import './keepsakes.css';
import './arrival.css';
import './discovery.css';

export default function Page() {
  const [settings, setSettings] = useState<SceneSettings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);
  const [deferPreparation, setDeferPreparation] = useState(false);
  const [interaction, setInteraction] = useState<SceneInteractionState>(IDLE_INTERACTION);
  const [failure, setFailure] = useState('');
  const [panel, setPanel] = useState<StudioPanel>(null);
  const [immersive, setImmersive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [albumOpening, setAlbumOpening] = useState<'front' | 'spread'>('front');
  const [deskContent, setDeskContent] = useState<DeskContentKind | null>(null);
  const sceneRef = useRef<ChristmasScene | null>(null);
  const app = useRef<HTMLDivElement>(null);
  useFullscreenKeyboard(app);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ambient = useCabinAmbience();
  const campfire = useCampfireSound();
  const [inside, setInside] = useState(false);
  const [underground, setUnderground] = useState(false);
  const [giftViewing, setGiftViewing] = useState<string | null>(null);
  const [travelling, setTravelling] = useState(false);
  const [transitionLabel, setTransitionLabel] = useState('');
  const [prepared, setPrepared] = useState(false);
  const preparationPending = deferPreparation && !prepared;
  const [enteringCabin, setEnteringCabin] = useState(false);
  const [cabinRendered, setCabinRendered] = useState(false);
  const completeCabinEntry = useCallback(() => setEnteringCabin(false), []);
  const arrival = useCabinArrival(sceneRef, prepared);
  const [fireOn, setFireOn] = useState(true);
  const achievementSound = useDiscoveryChime(ambient.enabled);
  const journal = useDiscoveryJournal(sceneRef, underground ? 'basement' : inside ? 'interior' : 'exterior',
    Boolean(ready && !preparationPending && !failure && !arrival.active && !enteringCabin && !travelling && !giftViewing && !selected && !deskContent && !panel), achievementSound);
  const journalCount = journal.points.filter(point => journal.collected.has(point.id)).length;
  const selectedMemory = memories.find(memory => memory.id === selected);
  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 4000);
  }, []);
  useEffect(() => {
    document.title = 'Christmas Atelier';
    const icon =
      document.querySelector<HTMLLinkElement>('link[rel="icon"]') ||
      document.createElement('link');
    icon.rel = 'icon';
    icon.href = favicon;
    document.head.appendChild(icon);
    setSettings(readSettings());
  }, []);
  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem('christmas-atelier-v2', JSON.stringify(settings));
      } catch {
        /* 隐私模式继续使用。 */
      }
  }, [settings, ready]);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );
  const change = <K extends keyof SceneSettings>(
    key: K,
    value: SceneSettings[K],
  ) => setSettings(previous => ({ ...previous, [key]: value }));
  const openPanel = (next: StudioPanel) => {
    if (next === 'memories') {
      journal.mark('album');
      setAlbumOpening('front');
      setSelected(memories[0]?.id || null);
      setPanel(null);
      return;
    }
    setPanel(previous => (previous === next ? null : next));
  };
  const onReady = async () => {
    setReady(true);
    const engine = sceneRef.current;
    if (!engine) return;
    setDeferPreparation(engine.requiresPreparedRendering);
    engine.recordStartup('ready-callback');
    try {
      const photosReady = loadExampleMemories(
      engine,
      record => setMemories(previous => [...previous, record]),
      () => sceneRef.current === engine,
      engine.photoStartupTrace,
    );
      await Promise.all([engine.readyPromise, engine.startupDiagnosticsEnabled ? photosReady.then(() => {
      if (sceneRef.current === engine) engine.recordStartup('photos-ready');
    }) : photosReady]);
    if (sceneRef.current === engine) {
      engine.recordStartup('prepared');
      setPrepared(true);
    }
    } catch {
      if (sceneRef.current === engine) {
        engine.recordStartup('assets-error');
        setFailure('木屋素材加载失败，请重新加载。');
      }
    }
  };
  const capture = async () => {
    if (!sceneRef.current || busy) return;
    const scene = sceneRef.current;
    setBusy(true);
    try {
      // 先显示保存状态，再开始单次高清绘制；后台调用仍可直接导出。
      if (!document.hidden) await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
      const blob = await scene.capture();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `Christmas-Atelier-${Date.now()}.png`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      notify('画面已保存');
    } catch {
      notify('保存失败，请重试');
    }
    setBusy(false);
  };
  const toggleSound = async () => {
    try {
      const enable = !ambient.playing;
      const fire = enable && inside && fireOn ? campfire.start() : (campfire.stop(), Promise.resolve());
      await Promise.all([ambient.toggle(), fire]);
    } catch {
      notify('音效无法播放，请重试');
    }
  };
  const toggleFire = () => {
    const next = !fireOn;
    setFireOn(next);
    sceneRef.current?.setFireBurning(next);
    if (next && inside) journal.mark('fireplace');
    if (next && inside && ambient.enabled)
      void campfire.start().catch(() => notify('音效无法播放，请重试'));
    else campfire.stop();
  };
  const roomChange = (value: boolean) => {
    setInside(value);
    setUnderground(false);
    setPanel(null);
    void ambient.setRoom(value).catch(() => {});
    if (value && fireOn && ambient.enabled)
      void campfire.start().catch(() => {});
    else campfire.stop();
  };
  const toggleCampfireSound = () => {
    if (campfire.playing) campfire.stop();
    else if (fireOn)
      void campfire.start().catch(() => notify('音效无法播放，请重试'));
    else {
      setFireOn(true);
      sceneRef.current?.setFireBurning(true);
      void campfire.start().catch(() => notify('音效无法播放，请重试'));
    }
  };
  const toggleImmersive = async () => {
    setPanel(null);
    const root = app.current;
    if (!root) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (root.requestFullscreen) await root.requestFullscreen();
      else notify('当前浏览器未开放网页全屏，请使用浏览器的全屏菜单。');
    } catch {
      notify('浏览器未允许全屏，请再次点击全屏按钮。');
    }
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        document.querySelector('dialog[open]') ||
        app.current?.classList.contains('gift-viewing')
      )
        return;
      if (event.key === 'Escape') {
        setPanel(null);
        return;
      }
      if (!canUseSceneShortcuts(event, app.current)) return;
      if (event.key.toLowerCase() === 'r') sceneRef.current?.resetView();
      if (
        event.code === 'Space' &&
        !(event.target instanceof HTMLElement && event.target.closest('button'))
      ) {
        event.preventDefault();
        setSettings(previous => ({
          ...previous,
          scattered: !previous.scattered,
        }));
      }
    };
    const fullscreen = () => {
      setImmersive(Boolean(document.fullscreenElement));
    };
    window.addEventListener('keydown', key);
    document.addEventListener('fullscreenchange', fullscreen);
    return () => {
      window.removeEventListener('keydown', key);
      document.removeEventListener('fullscreenchange', fullscreen);
    };
  }, []);
  const soundPlaying = ambient.playing;
  const explorationEnabled = ready && !preparationPending && !failure && !arrival.active && !enteringCabin && !travelling && !giftViewing && !selected && !deskContent && !panel && !journal.open;
  return (
    <main
      ref={app}
      className={`atelier ${inside ? 'inside' : ''} ${immersive ? 'immersive' : ''} ${giftViewing ? 'gift-viewing' : ''}`}
      data-level={underground ? 'basement' : inside ? 'interior' : 'exterior'}
      data-room={inside ? 'interior' : 'exterior'}
      data-arrival={arrival.phase}
      data-preparation-pending={preparationPending ? 'true' : undefined}
    >
      <div className="scene-stage" inert={arrival.active || enteringCabin || preparationPending}>
        <ChristmasCanvas
          settings={settings}
          sceneRef={sceneRef}
          onInteractionChange={setInteraction}
          explorationEnabled={Boolean(explorationEnabled)}
          interactive={!arrival.active && !enteringCabin && !preparationPending}
          deferRendering={arrival.phase === 'loading' || preparationPending}
          onReady={() => void onReady()}
          onError={setFailure}
          onRoomChange={roomChange}
          onRoomRendered={() => setCabinRendered(true)}
          onLevelChange={value => { setUnderground(value); if (value) journal.mark('basement'); }}
          onGiftView={name => {
            setGiftViewing(name);
            if (name && /项链|Lucrece/i.test(name)) journal.mark('necklace');
            setPanel(null);
          }}
          onFireToggle={toggleFire}
          onTravel={(value, label, cancelled) => {
            setTravelling(value);
            if (cancelled) {
              setEnteringCabin(false);
              setCabinRendered(false);
            }
            if (value && label === '走进木屋') {
              setCabinRendered(false);
              setEnteringCabin(true);
            }
            if (label) setTransitionLabel(label);
            if (value) {
              ambient.prepare();
              if (ambient.enabled && fireOn) void campfire.prepare().catch(() => {});
            }
          }}
          onPhotoSelect={(id, opening) => {
            journal.mark('album');
            setAlbumOpening(opening);
            setSelected(id);
            setPanel(null);
          }}
          onDeskEgg={kind => {
            setSelected(null);
            setPanel(null);
            setDeskContent(kind);
          }}
        />
      </div>
      <div className="scene-shade" />
      <div className="studio-interface" inert={arrival.active || enteringCabin || preparationPending}>
      {!immersive && (
        <StudioHeader
          ready={ready}
          busy={busy}
          onImmersive={() => void toggleImmersive()}
          onSave={() => void capture()}
          onReplay={ready && !inside && !travelling && !giftViewing && !selected && !deskContent ? () => {
            if (!arrival.replay()) notify('请稍候，物品正在打开。');
          } : undefined}
        />
      )}
      {ready && !immersive && !giftViewing && (
        <>
          <StudioPanels
            panel={panel}
            settings={settings}
            memories={memories}
            covers={PRESET_COVERS}
            onClose={() => setPanel(null)}
            onPreset={id => {
              const preset = PRESETS.find(item => item.id === id);
              if (preset) setSettings({ ...preset.settings });
            }}
            onChange={change}
            onSelect={id => {
              setAlbumOpening('spread');
              setSelected(id);
              setPanel(null);
            }}
            inside={inside}
            fireOn={fireOn}
            fireSoundOn={campfire.playing}
            onFire={toggleFire}
            onFireSound={toggleCampfireSound}
          />
          <div className="zoom-controls">
            <button
              type="button"
              className="studio-icon"
              onClick={() => sceneRef.current?.zoom(0.86)}
              aria-label="放大"
              title="放大"
            >
              <Plus size={19} />
            </button>
            <button
              type="button"
              className="studio-icon"
              onClick={() => sceneRef.current?.zoom(1.16)}
              aria-label="缩小"
              title="缩小"
            >
              <Minus size={19} />
            </button>
            <button
              type="button"
              className="studio-icon"
              onClick={() => sceneRef.current?.resetView()}
              aria-label="重置视角"
              title="重置视角"
            >
              <RotateCcw size={17} />
            </button>
          </div>
          <StudioDock
            panel={panel}
            inside={inside}
            fireOn={fireOn}
            soundPlaying={soundPlaying}
            onPanel={openPanel}
            underground={underground}
            onBasement={() => sceneRef.current?.setBasement(true)}
            travelling={travelling}
            onDoor={() => sceneRef.current?.pushDoor()}
            onRoom={() =>
              underground
                ? sceneRef.current?.setBasement(false)
                : sceneRef.current?.setInside(!inside)
            }
            onFire={toggleFire}
            onSound={() => void toggleSound()}
            onJournal={() => journal.setOpen(true)}
            journalCount={journalCount}
          />
        </>
      )}
      </div>
      {ready && !preparationPending && !failure && !arrival.active && !enteringCabin && !travelling && !giftViewing && !selected && !deskContent && !journal.open &&
        <DiscoveryMoment
          onOpen={() => journal.setOpen(true)} count={journalCount} total={journal.points.length} immersive={immersive} />}
      {journal.open && <DiscoveryJournal points={journal.points} collected={journal.collected} onClose={() => journal.setOpen(false)} />}
      {explorationEnabled && <SceneInteractionHint state={interaction}
        onActivate={() => sceneRef.current?.activateInteraction()}
        onCancel={() => sceneRef.current?.cancelInteraction()}
        movementEnabled={inside}
        onMove={(direction, pressed) => sceneRef.current?.setMoveIntent(direction, pressed)} />}
      <SceneTransition active={travelling && !enteringCabin} label={transitionLabel} />
      {enteringCabin && !failure && <CabinEntryTransition rendered={cabinRendered}
        travelling={travelling} onComplete={completeCabinEntry} />}
      {!failure && <StudioArrival phase={arrival.phase} onStart={arrival.start}
        fullscreen={immersive} onFullscreen={() => void toggleImmersive()}
        onRetry={() => window.location.reload()} />}
      {immersive && (
        <button
          type="button"
          className="exit-immersive studio-icon"
          onClick={toggleImmersive}
          aria-label="退出沉浸浏览"
          title="退出沉浸浏览"
        >
          <Minimize2 size={21} />
        </button>
      )}
      {(!ready || preparationPending) && !failure && !arrival.active && (
        <div className="scene-loading" role="status" aria-label="正在加载场景">
          <Loader2 size={30} strokeWidth={1.2} className="spin" />
          <ScenePreparationRetry active={preparationPending} onRetry={() => window.location.reload()} />
        </div>
      )}
      {failure && (
        <div className="scene-failure">
          <p>{failure}</p>
          <button type="button" onClick={() => window.location.reload()}>
            重新加载
          </button>
        </div>
      )}
      <StudioMedia
        outdoorRef={ambient.outdoorRef}
        indoorRef={ambient.indoorRef}
      />
      {selectedMemory && (
        <MemoryViewer
          memory={selectedMemory}
          memories={memories}
          initialStage={albumOpening}
          onSelect={setSelected}
          onClose={() => setSelected(null)}
        />
      )}
      {deskContent && (
        <ExamViewer kind={deskContent} onClose={() => setDeskContent(null)} />
      )}
      {giftViewing && (
        <section
          className={`gift-showcase-hud${(/^(摆渡人[123]|要么孤独，要么庸俗)$/.test(giftViewing)) ? " gift-showcase-book" : ""}`}
          aria-label={`${giftViewing}三维展示`}
        >
          <button
            type="button"
            className="studio-icon"
            onClick={() => sceneRef.current?.rotateGift(-1)}
            aria-label="向左旋转礼物"
          >
            <RotateCcw size={20} />
          </button>
          <button
            type="button"
            className="studio-icon gift-zoom"
            onClick={() => sceneRef.current?.zoomGift(0.85)}
            aria-label="缩小礼物"
          >
            <Minus size={19} />
          </button>
          <span>{giftViewing}</span>
          {(/^(摆渡人[123]|要么孤独，要么庸俗)$/.test(giftViewing)) && <BookDetailControls sceneRef={sceneRef} />}
          <button
            type="button"
            className="studio-icon gift-zoom"
            onClick={() => sceneRef.current?.zoomGift(1.18)}
            aria-label="放大礼物"
          >
            <Plus size={19} />
          </button>
          <button
            type="button"
            className="studio-icon"
            onClick={() => sceneRef.current?.rotateGift(1)}
            aria-label="向右旋转礼物"
          >
            <RotateCw size={20} />
          </button>
          <button
            type="button"
            className="studio-icon"
            onClick={() => sceneRef.current?.closeGiftView()}
            aria-label="收起礼物"
          >
            <X size={20} />
          </button>
        </section>
      )}
      {toast && (
        <output className="toast" aria-live="polite">
          <Check size={17} />
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast('')}
            aria-label="关闭提示"
          >
            <X size={14} />
          </button>
        </output>
      )}
      {journal.last && ready && !preparationPending && !failure && !arrival.active &&
        <DiscoveryToast key={journal.last.id} point={journal.last} immersive={immersive} />}
    </main>
  );
}
