import { DEFAULT_SETTINGS, type SceneSettings, THEMES } from './scene/types';
export function readSettings(): SceneSettings {
  try {
    const value = JSON.parse(
      localStorage.getItem('christmas-atelier-v2') || 'null',
    );
    if (!value) return { ...DEFAULT_SETTINGS };
    return {
      ...DEFAULT_SETTINGS,
      theme: Object.keys(THEMES).includes(value.theme)
        ? value.theme
        : DEFAULT_SETTINGS.theme,
      world: ['chalet', 'sunset', 'moonlight'].includes(value.world)
        ? value.world
        : DEFAULT_SETTINGS.world,
      snow: Number.isFinite(value.snow)
        ? Math.max(0, Math.min(100, value.snow))
        : 35,
      glow: Number.isFinite(value.glow)
        ? Math.max(0, Math.min(100, value.glow))
        : 56,
      frame: ['polaroid', 'wood', 'gold'].includes(value.frame)
        ? value.frame
        : 'wood',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
