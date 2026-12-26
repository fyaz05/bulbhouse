import { useSyncExternalStore } from 'react';
import type { Engine } from '@core/engine';
import type { Info } from '@core/types';

/*
 * Who answers the screens.
 *  - The app: the engine, running right here (native.ts).
 *  - The demo: a pretend home that is gone when you leave it. In a plain browser, while working on the screens, there
 *    is only the demo.
 */
type Status = 'broken' | 'starting' | 'new' | 'on';
type Connection = { status: Status; demo: boolean; info: Info | null; problem?: string };

const store = { get: (k: string) => { try { return localStorage.getItem(`bulbhouse.${k}`); } catch { return null; } }, set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(`bulbhouse.${k}`); else localStorage.setItem(`bulbhouse.${k}`, v); } catch { /* not kept, then */ } } };
let state: Connection = { status: 'starting', demo: false, info: null };
const subs = new Set<() => void>();
const set = (p: Partial<Connection>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const useConnection = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);

type Handler = (method: string, path: string, body?: unknown) => Promise<unknown>;
let demo: Handler | null = null, engine: Engine | null = null;
export const isApp = '__TAURI_INTERNALS__' in window;
/** The same app on an Android phone. */
export const isPhone = isApp && /Android/.test(navigator.userAgent);
export const thisDevice = isPhone ? 'this phone' : 'this computer';
export const localEngine = () => engine;

/** Ask for something, or for something to be done. A copy comes back, so that no screen can change the engine's own data. */
export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (demo) return (await demo(method, path, body)) as T;
  if (!engine) throw new Error('Bulbhouse is still starting'); return structuredClone(await engine.ask(method, path, body)) as T;
}

let startingEngine: Promise<Engine> | undefined;
async function startEngine() {
  startingEngine ??= import('./native').then((n) => n.startNative());
  try { engine = await startingEngine; } catch (e) { startingEngine = undefined; set({ status: 'broken', problem: e instanceof Error ? e.message : String(e) }); throw e; }
  return engine;
}
export async function connect() { const e = await startEngine(); demo = null; store.set('mode', 'home'); set({ status: 'on', demo: false, info: e.info(), problem: undefined }); }
export const refreshInfo = (info: Info) => set({ info });
export async function startDemo() {
  const { createDemo } = await import('./demo');
  demo = createDemo(); store.set('mode', 'demo'); set({ status: 'on', demo: true, info: (await demo('GET', '/api/ping')) as Info });
}
export function leaveDemo() { demo = null; store.set('mode', null); set({ status: 'new', demo: false, info: null }); }

export async function start() {
  if (!isApp || location.search === '?demo') return startDemo();
  const mode = store.get('mode'), { store: saved } = await startEngine(); // routines have to run whether or not anyone has looked at the lights yet
  if (mode === 'demo') return startDemo();
  if (mode === 'home' || saved.devices().length) return connect();
  set({ status: 'new' });
}
