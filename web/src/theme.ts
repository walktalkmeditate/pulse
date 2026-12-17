export type Theme = 'light' | 'dark';

export const THEME_KEY = 'pulse-theme';

export function chosenTheme(saved: string | null, prefersDark: boolean): Theme {
  if (saved === 'light' || saved === 'dark') return saved;
  return prefersDark ? 'dark' : 'light';
}

export function otherTheme(theme: Theme): Theme {
  return theme === 'light' ? 'dark' : 'light';
}

export const PAPER: Record<Theme, string> = { light: '#F3F1EB', dark: '#12161D' };
export const TEXT: Record<Theme, string> = { light: '#2C241E', dark: '#E8E1D5' };
