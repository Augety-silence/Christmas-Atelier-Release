import { DEFAULT_SETTINGS, type SceneSettings } from './types';

export interface ScenePreset {
  id: string;
  name: string;
  settings: SceneSettings;
  colors: string[];
}
const preset = (
  id: string,
  name: string,
  world: SceneSettings['world'],
  theme: SceneSettings['theme'],
  snow: number,
  glow: number,
  frame: SceneSettings['frame'],
  colors: string[],
): ScenePreset => ({
  id,
  name,
  colors,
  settings: { ...DEFAULT_SETTINGS, world, theme, snow, glow, frame },
});
export const PRESETS: ScenePreset[] = [
  preset('hearth', '雪夜暖屋', 'chalet', 'classic', 35, 56, 'wood', [
    '#39554c',
    '#a53f44',
    '#e5c084',
  ]),
  preset('amber', '琥珀之夜', 'sunset', 'champagne', 8, 32, 'gold', [
    '#9c7873',
    '#d3a965',
    '#efdfbd',
  ]),
  preset('midnight', '午夜星河', 'moonlight', 'midnight', 24, 65, 'gold', [
    '#21344b',
    '#8babc7',
    '#d4bc84',
  ]),
];
