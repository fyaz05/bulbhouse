import { onBackButtonPress } from '@tauri-apps/api/app';
import { isPhone } from './connection';
import { isLight } from './theme';

/* What only a phone has: the edges of its screen, its keyboard, a Back button, and an app that is put to sleep. */
/** Kotlin's side of it (src-tauri/gen/android/.../MainActivity.kt). */
type Bridge = { edges(): string; bars(light: boolean): void; leave(): void };
const bridge = () => (window as { BulbhousePhone?: Bridge }).BulbhousePhone;

/** How much of the screen's top, right, bottom and left the phone keeps for itself, in CSS pixels, and how much its keyboard takes. */
function fit(edges: string) {
  const sizes = edges.split(',').map(Number); if (sizes.length !== 5 || !sizes.every(Number.isFinite)) return;
  document.documentElement.toggleAttribute('data-typing', sizes[4]! > 0);
  ['--bar', '--right', '--foot', '--left'].forEach((name, i) => document.documentElement.style.setProperty(name, `${sizes[i]}px`));
}
/** Something is open on top of the page: Back closes that first, as Escape does. */
const onTop = () => document.querySelector('[role="dialog"]');
function back(canGoBack: boolean) {
  if (onTop()) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  else if (canGoBack && location.pathname !== '/') history.back();
  else bridge()?.leave();
}

export function startPhone(follow: (f: () => void) => void) {
  if (!isPhone) return;
  document.documentElement.dataset.phone = '';
  addEventListener('bulbhouse:edges', (e) => fit(String((e as CustomEvent).detail))); fit(bridge()?.edges() ?? '');
  const paint = () => bridge()?.bars(isLight()); follow(paint); paint();
  void onBackButtonPress(({ canGoBack }) => back(canGoBack)).catch(() => {});
}
