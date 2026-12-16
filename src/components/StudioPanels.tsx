import type { MemoryRecord } from '@/lib/scene/memories';
import { PRESETS } from '@/lib/scene/presets';
import {
  type SceneSettings,
  THEMES,
  type ThemeId,
  type WorldId,
} from '@/lib/scene/types';
import {
  Check,
  Flame,
  Home,
  Moon,
  RotateCw,
  Snowflake,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

export type StudioPanel = 'presets' | 'memories' | 'atmosphere' | null;
interface Props {
  panel: StudioPanel;
  settings: SceneSettings;
  memories: MemoryRecord[];
  covers: Record<string, string>;
  onClose: () => void;
  onPreset: (id: string) => void;
  onChange: <K extends keyof SceneSettings>(
    key: K,
    value: SceneSettings[K],
  ) => void;
  onSelect: (id: string) => void;
  inside: boolean;
  fireOn: boolean;
  fireSoundOn: boolean;
  onFire: () => void;
  onFireSound: () => void;
}
const worlds: Array<{ id: WorldId; name: string; Icon: typeof Home }> = [
  { id: 'chalet', name: '暖屋', Icon: Home },
  { id: 'sunset', name: '暮色', Icon: Sun },
  { id: 'moonlight', name: '月夜', Icon: Moon },
];
export function StudioPanels(props: Props) {
  const { panel, settings, memories, covers } = props;
  if (!panel) return null;
  return (
    <section
      className={`studio-panel panel-${panel}`}
      aria-label={
        panel === 'presets' ? '预设' : panel === 'memories' ? '回忆' : '氛围'
      }
    >
      <header className="panel-header">
        <h2>
          {panel === 'presets'
            ? '预设'
            : panel === 'memories'
              ? '回忆'
              : '氛围'}
        </h2>
        {panel === 'memories' && (
          <span className="memory-count">{memories.length}</span>
        )}
        <button
          type="button"
          className="studio-icon"
          onClick={props.onClose}
          aria-label="关闭面板"
        >
          <X size={19} />
        </button>
      </header>
      <div className="panel-content">
        {panel === 'presets' && (
          <div className="preset-grid">
            {PRESETS.map(preset => {
              const selected = [
                'world',
                'theme',
                'snow',
                'glow',
                'frame',
              ].every(
                key =>
                  preset.settings[key as keyof SceneSettings] ===
                  settings[key as keyof SceneSettings],
              );
              return (
                <button
                  type="button"
                  className={`preset-card ${selected ? 'selected' : ''}`}
                  key={preset.id}
                  data-preset={preset.id}
                  aria-pressed={selected}
                  onClick={() => props.onPreset(preset.id)}
                >
                  <span
                    className="preset-cover"
                    style={{
                      background: `linear-gradient(160deg,${preset.colors[0]},${preset.colors[2]})`,
                    }}
                  >
                    {covers[preset.id] ? (
                      <img src={covers[preset.id]} alt={preset.name} />
                    ) : (
                      <Home size={38} strokeWidth={0.8} />
                    )}
                  </span>
                  <span className="preset-name">
                    {preset.name}
                    {selected && <Check size={14} />}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {panel === 'memories' && (
          <div className="memory-grid">
            {memories.map(memory => (
              <div className="memory-tile" key={memory.id}>
                <button
                  type="button"
                  onClick={() => props.onSelect(memory.id)}
                  aria-label={`查看${memory.name}`}
                >
                  <img
                    src={memory.src}
                    alt={memory.example ? '冬日风景' : memory.name}
                  />
                </button>
              </div>
            ))}
          </div>
        )}
        {panel === 'atmosphere' && (
          <>
            <div className="world-grid">
              {worlds.map(({ id, name, Icon }) => (
                <button
                  type="button"
                  key={id}
                  data-world={id}
                  className={settings.world === id ? 'selected' : ''}
                  aria-pressed={settings.world === id}
                  onClick={() => props.onChange('world', id)}
                >
                  <Icon size={21} strokeWidth={1.3} />
                  <span>{name}</span>
                </button>
              ))}
            </div>
            <div className="swatch-grid" aria-label="挂饰配色">
              {(Object.keys(THEMES) as ThemeId[]).map(theme => (
                <button
                  type="button"
                  key={theme}
                  data-theme={theme}
                  className={settings.theme === theme ? 'selected' : ''}
                  aria-label={THEMES[theme].name}
                  aria-pressed={settings.theme === theme}
                  onClick={() => props.onChange('theme', theme)}
                >
                  {THEMES[theme].colors.map(color => (
                    <i key={color} style={{ background: color }} />
                  ))}
                </button>
              ))}
            </div>
            {!props.inside && (
              <>
                <label className="atmosphere-label" htmlFor="snow">
                  <Snowflake size={17} />
                  <span>落雪</span>
                  <output>{settings.snow}</output>
                </label>
                <input
                  id="snow"
                  type="range"
                  min="0"
                  max="100"
                  value={settings.snow}
                  onChange={e => props.onChange('snow', Number(e.target.value))}
                  aria-label="落雪"
                />
              </>
            )}
            <label className="atmosphere-label" htmlFor="glow">
              <Sun size={17} />
              <span>微光</span>
              <output>{settings.glow}</output>
            </label>
            <input
              id="glow"
              type="range"
              min="0"
              max="100"
              value={settings.glow}
              onChange={e => props.onChange('glow', Number(e.target.value))}
              aria-label="微光"
            />
            <div className="atmosphere-actions">
              {props.inside ? (
                <>
                  <button
                    type="button"
                    aria-pressed={props.fireOn}
                    onClick={props.onFire}
                  >
                    <Flame size={18} />
                    {props.fireOn ? '熄灭壁炉' : '点燃壁炉'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={props.fireSoundOn}
                    onClick={props.onFireSound}
                  >
                    {props.fireSoundOn ? (
                      <Volume2 size={18} />
                    ) : (
                      <VolumeX size={18} />
                    )}
                    篝火声
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    aria-pressed={settings.rotation}
                    onClick={() =>
                      props.onChange('rotation', !settings.rotation)
                    }
                  >
                    <RotateCw size={18} />
                    环绕
                  </button>
                  <button
                    type="button"
                    aria-pressed={settings.scattered}
                    onClick={() =>
                      props.onChange('scattered', !settings.scattered)
                    }
                  >
                    <Sparkles size={18} />
                    {settings.scattered ? '聚合' : '散开'}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
