import type { Device, Info } from './types.ts';
import { createAutomation } from './automation/index.ts';
import { createHue, lightsOf } from './brands/hue.ts';
import { createTuya } from './brands/tuya.ts';
import { createWiz } from './brands/wiz.ts';
import { createHistory } from './history.ts';
import { createHome } from './home.ts';
import { createAsk, createRoutes, type Routes } from './routes.ts';
import { createStore } from './store.ts';
import type { Files, System } from './system.ts';

export type Engine = ReturnType<typeof createEngine>;
type Needs = {
  system: System; files: Files; wizPorts?: { port: number; livePort: number };
  /** What the program around the engine knows, such as its version and the computer's name. */
  about: () => Omit<Info, 'wizKey' | 'dataFile' | 'home'>;
  /** What only the program around it can do. */
  extra?: Routes;
  /** Something people should know about, such as a full disk. */
  trouble?: (text: string) => void;
};

/** Everything but the screens: saved data, the lights, and what they do by themselves. */
export function createEngine({ system, files, wizPorts, about, extra = {}, trouble }: Needs) {
  const store = createStore(files, trouble);
  const wiz = createWiz({ system, ...wizPorts, key: () => store.data.wizKey, known: (mac) => !!store.device(`wiz:${mac}`), heard: (mac, ip, state) => home.heard(`wiz:${mac}`, state, ip) });
  const home = createHome({
    store, brands: { wiz, tuya: createTuya({ system }), hue: createHue(system) },
    async discover() {
      const known = store.devices().filter((d) => d.driver === 'wiz').flatMap((d) => d.ip ?? []);
      return (await Promise.all([wiz.discover(known), ...store.data.hueBridges.map((b) => lightsOf(system, b).catch(() => []))])).flat();
    },
  });
  const auto = createAutomation({ store, now: Date.now, apply: home.apply, read: home.read, last: home.last, limits: home.limits }), history = createHistory();
  const listeners = new Set<(d: Device) => void>(), told = new Map<string, string>();
  home.extend(auto.extras);
  home.onNews((d, state, before) => {
    auto.heard(d.key, state, before); history.note(d.key, state);
    const text = JSON.stringify(state); if (told.get(d.key) === text) return; told.set(d.key, text); // a heartbeat with nothing new
    if (listeners.size) { const now = home.view(d, true); listeners.forEach((f) => f(now)); }
  });
  const info = (): Info => ({ ...about(), wizKey: !!store.data.wizKey, dataFile: store.file, home: store.data.homeName ?? '' });
  return {
    store, info, ask: createAsk({ ...createRoutes({ system, store, home, auto, history, info }), ...extra }),
    /** Hear about every light that changes, whoever changed it. */
    onLight(f: (d: Device) => void) { listeners.add(f); return () => { listeners.delete(f); }; },
    start: () => auto.start(system.every),
    /** Says whether everything was saved. */
    async close(patience = 8000) { wiz.close(); return store.settle(patience); },
  };
}
