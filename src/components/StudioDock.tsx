import {
  ArrowDownToLine,
  ArrowUpToLine,
  DoorClosed,
  DoorOpen,
  Flame,
  Grid2X2,
  Home,
  Images,
  MapPin,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { StudioPanel } from './StudioPanels';
interface Props {
  panel: StudioPanel;
  inside: boolean;
  underground: boolean;
  onBasement: () => void;
  travelling: boolean;
  onDoor: () => void;
  fireOn: boolean;
  soundPlaying: boolean;
  onPanel: (panel: StudioPanel) => void;
  onRoom: () => void;
  onFire: () => void;
  onSound: () => void;
  onJournal?: () => void;
  journalCount?: number;
}
export function StudioDock({
  panel,
  inside,
  underground,
  onBasement,
  travelling,
  onDoor,
  fireOn,
  soundPlaying,
  onPanel,
  onRoom,
  onFire,
  onSound,
  onJournal,
  journalCount = 0,
}: Props) {
  return (
    <nav className="studio-dock" aria-label="场景工具">
      <button
        type="button"
        className={`dock-menu ${panel === 'presets' ? 'active' : ''}`}
        aria-label="预设"
        aria-pressed={panel === 'presets'}
        onClick={() => onPanel('presets')}
      >
        <Grid2X2 size={19} />
        <span>预设</span>
      </button>
      <button
        type="button"
        className={`dock-menu ${panel === 'memories' ? 'active' : ''}`}
        aria-label="回忆"
        aria-pressed={panel === 'memories'}
        onClick={() => onPanel('memories')}
      >
        <Images size={19} />
        <span>回忆</span>
      </button>
      <button
        type="button"
        className={`dock-menu ${panel === 'atmosphere' ? 'active' : ''}`}
        aria-label="氛围"
        aria-pressed={panel === 'atmosphere'}
        onClick={() => onPanel('atmosphere')}
      >
        <Sun size={19} />
        <span>氛围</span>
      </button>
      <i className="dock-divider" />
      <button
        type="button"
        className={`room-action ${inside ? 'active' : ''}`}
        onClick={onRoom}
        disabled={travelling}
        aria-label={underground ? '返回客厅' : inside ? '回到雪地' : '进入小屋'}
      >
        {underground ? (
          <ArrowUpToLine size={19} />
        ) : inside ? (
          <DoorOpen size={19} />
        ) : (
          <Home size={19} />
        )}
        <span>{underground ? '上楼' : inside ? '出屋' : '进屋'}</span>
      </button>
      {inside && !underground && (
        <button
          type="button"
          className="dock-icon basement-action"
          onClick={onBasement}
          disabled={travelling}
          aria-label="进入地下室"
          title="地下室"
        >
          <ArrowDownToLine size={19} />
        </button>
      )}
      {!underground && (
        <button
          type="button"
          className="dock-icon door-action"
          onClick={onDoor}
          disabled={travelling}
          aria-label="拉开或合上木门"
          title="拉门"
        >
          <DoorClosed size={19} />
        </button>
      )}
      {inside && !underground && (
        <button
          type="button"
          className={`dock-icon fire-action ${fireOn ? 'active' : ''}`}
          onClick={onFire}
          aria-label={fireOn ? '熄灭壁炉' : '点燃壁炉'}
          aria-pressed={fireOn}
          title={fireOn ? '熄灭壁炉' : '点燃壁炉'}
        >
          <Flame size={19} />
        </button>
      )}
      <button
        type="button"
        className={`dock-icon ${soundPlaying ? 'active' : ''}`}
        onClick={onSound}
        aria-label={
          inside
            ? soundPlaying
              ? '关闭屋内音效'
              : '开启屋内音效'
            : soundPlaying
              ? '关闭屋外音效'
              : '开启屋外音效'
        }
        title={inside ? '屋内音效' : '屋外音效'}
      >
        {soundPlaying ? <Volume2 size={19} /> : <VolumeX size={19} />}
      </button>
      {onJournal && <button type="button" className="dock-icon discovery-dock" onClick={onJournal}
        aria-label="足迹" title="足迹"><MapPin size={19} />{journalCount > 0 && <i aria-hidden="true">{journalCount}</i>}</button>}
    </nav>
  );
}
