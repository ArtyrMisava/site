import { setPersistentItem } from './siteStorage';

export type ColorTheme = 'light' | 'dark';

export const COLOR_THEME_STORAGE_KEY = 'dus-color-theme-v1';
export const COLOR_THEME_EVENT = 'dus-color-theme-change';

export function isColorTheme(value: unknown): value is ColorTheme {
  return value === 'light' || value === 'dark';
}

export function storedColorTheme(): ColorTheme {
  const stored = localStorage.getItem(COLOR_THEME_STORAGE_KEY);
  if (isColorTheme(stored)) return stored;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyColorTheme(theme: ColorTheme): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColor) themeColor.content = theme === 'dark' ? '#18211d' : '#f3f2ed';
}

export function initializeColorTheme(): ColorTheme {
  const theme = storedColorTheme();
  applyColorTheme(theme);
  return theme;
}

export function saveColorTheme(theme: ColorTheme): void {
  applyColorTheme(theme);
  setPersistentItem(COLOR_THEME_STORAGE_KEY, theme);
  window.dispatchEvent(new CustomEvent<ColorTheme>(COLOR_THEME_EVENT, { detail: theme }));
}
