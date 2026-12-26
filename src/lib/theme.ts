import { useSyncExternalStore } from 'react';

/** Dark unless someone chooses otherwise: this is mostly used in the evening. */
type Theme = 'dark' | 'light' | 'auto';
const KEY = 'bulbhouse.theme', system = matchMedia('(prefers-color-scheme: light)'), subs = new Set<() => void>();
const saved = (): Theme => { try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'auto' ? t : 'dark'; } catch { return 'dark'; } };
let theme = saved();
export const isLight = () => theme === 'light' || (theme === 'auto' && system.matches);
function show() {
  const mode = isLight() ? 'light' : 'dark';
  document.documentElement.dataset.theme = mode;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', mode);
  subs.forEach((f) => f());
}
export function setTheme(t: Theme) { theme = t; try { localStorage.setItem(KEY, t); } catch { /* private window */ } show(); }
export const follow = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useTheme = () => useSyncExternalStore(follow, () => theme);
export const useIsLight = () => useSyncExternalStore(follow, isLight);
system.addEventListener('change', show); show();
