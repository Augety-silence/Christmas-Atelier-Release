export type ThemeId =
  | 'classic'
  | 'champagne'
  | 'frost'
  | 'rose'
  | 'woodland'
  | 'midnight';
export type WorldId =
  | 'chalet'
  | 'forest'
  | 'sunset'
  | 'aurora'
  | 'alpine'
  | 'moonlight';
export interface SceneSettings {
  theme: ThemeId;
  world: WorldId;
  snow: number;
  glow: number;
  rotation: boolean;
  scattered: boolean;
  frame: 'polaroid' | 'gold' | 'wood';
}
export const DEFAULT_SETTINGS: SceneSettings = {
  theme: 'classic',
  world: 'chalet',
  snow: 35,
  glow: 56,
  rotation: false,
  scattered: false,
  frame: 'wood',
};
export const THEMES = {
  classic: {
    name: '经典圣诞',
    colors: ['#a93035', '#ddb76b', '#f7e9ca'],
    light: '#ffe2a1',
  },
  champagne: {
    name: '香槟金辉',
    colors: ['#c99c4d', '#e5cda3', '#efeee3'],
    light: '#ffeac5',
  },
  frost: {
    name: '冰晶之夜',
    colors: ['#72a9b9', '#d7e8ee', '#bdc6cd'],
    light: '#cbf3ff',
  },
  rose: {
    name: '玫瑰',
    colors: ['#c38891', '#e9cec9', '#cbb17f'],
    light: '#ffe5cf',
  },
  woodland: {
    name: '松语',
    colors: ['#748060', '#ba9d72', '#ede1bd'],
    light: '#ffdfa6',
  },
  midnight: {
    name: '星河',
    colors: ['#536a8e', '#bacada', '#c9a864'],
    light: '#cfdeff',
  },
} as const;
