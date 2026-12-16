import type { WorldId } from './types';

interface NightPalette {
  top: string;
  bottom: string;
  fog: string;
  key: string;
  intensity: number;
  exposure: number;
  ambient: number;
}

/** 预设只改变冬夜色调，避免进出木屋时从暗室跳回白昼。 */
export const NIGHT_PALETTES: Record<WorldId, NightPalette> = {
  chalet: {
    top: '#050b17',
    bottom: '#142439',
    fog: '#142335',
    key: '#a9c8e6',
    intensity: 0.34,
    exposure: 1.04,
    ambient: 0.26,
  },
  forest: {
    top: '#07131c',
    bottom: '#162c36',
    fog: '#172934',
    key: '#b1d1da',
    intensity: 0.32,
    exposure: 1.04,
    ambient: 0.25,
  },
  sunset: {
    top: '#100d20',
    bottom: '#2c2233',
    fog: '#241e31',
    key: '#bfc2dd',
    intensity: 0.3,
    exposure: 1.04,
    ambient: 0.24,
  },
  aurora: {
    top: '#030c18',
    bottom: '#102a35',
    fog: '#142c37',
    key: '#a2cfdd',
    intensity: 0.32,
    exposure: 1.04,
    ambient: 0.25,
  },
  alpine: {
    top: '#060f21',
    bottom: '#182c44',
    fog: '#1a2c42',
    key: '#adccec',
    intensity: 0.38,
    exposure: 1.04,
    ambient: 0.27,
  },
  moonlight: {
    top: '#030818',
    bottom: '#101d34',
    fog: '#122139',
    key: '#a4c7ee',
    intensity: 0.34,
    exposure: 1.04,
    ambient: 0.23,
  },
};
