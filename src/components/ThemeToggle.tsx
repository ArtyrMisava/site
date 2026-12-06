import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import {
  applyColorTheme,
  COLOR_THEME_EVENT,
  COLOR_THEME_STORAGE_KEY,
  isColorTheme,
  saveColorTheme,
  storedColorTheme,
  type ColorTheme,
} from '../colorTheme';

export function ThemeToggle() {
  const [theme, setTheme] = useState<ColorTheme>(storedColorTheme);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== COLOR_THEME_STORAGE_KEY || !isColorTheme(event.newValue)) return;
      setTheme(event.newValue);
      applyColorTheme(event.newValue);
      window.dispatchEvent(new CustomEvent<ColorTheme>(COLOR_THEME_EVENT, { detail: event.newValue }));
    };
    const handleTheme = (event: Event) => {
      const next = (event as CustomEvent<ColorTheme>).detail;
      if (isColorTheme(next)) setTheme(next);
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener(COLOR_THEME_EVENT, handleTheme);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(COLOR_THEME_EVENT, handleTheme);
    };
  }, []);

  const nextTheme: ColorTheme = theme === 'dark' ? 'light' : 'dark';
  const label = nextTheme === 'dark' ? 'Включить тёмную тему' : 'Включить светлую тему';

  return (
    <button
      className="theme-toggle-button"
      type="button"
      onClick={() => saveColorTheme(nextTheme)}
      title={label}
      aria-label={label}
    >
      {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      <span>{theme === 'dark' ? 'Светлая' : 'Тёмная'}</span>
    </button>
  );
}
