import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { THEMES, applyTheme, currentTheme } from './theme.ts';
import { initPrefs } from './prefs.ts';

// Opened from My Smart Diary with ?theme=diary: switch to that look (remembered on this phone), then tidy the address.
const askedTheme = new URLSearchParams(location.search).get('theme');
if (askedTheme && THEMES.some(t => t.id === askedTheme)) {
  applyTheme(askedTheme);
  try {
    const u = new URL(location.href);
    u.searchParams.delete('theme');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  } catch {
    /* address stays as it is */
  }
}
applyTheme(currentTheme());
void initPrefs();

createRoot(document.getElementById('root')!).render(<App />);
