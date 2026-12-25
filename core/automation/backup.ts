import type { Favourite, Restored, Timer } from '../types.ts';
import { list, object, params, words } from '../check.ts';
import { messageOf, Problem } from '../errors.ts';
import { newId, type Store } from '../store.ts';
import type { Away } from './away.ts';
import type { DayNight } from './daynight.ts';
import { checkName, type Favourites } from './favourites.ts';
import { checkScene, type Scenes } from './scenes.ts';
import type { Timers } from './timers.ts';

const TYPE = 'bulbhouse-backup', OLD_TYPE = 'wiz-control-backup';
const pickDefaults = (v: unknown) => Object.fromEntries(Object.entries(object(v)).map(([id, d]) => { const p = params({ ...object(d), sceneId: id }); return [id, { dimming: p.dimming ?? 100, ...(p.speed ? { speed: p.speed } : {}) }]; }));

/** Everything you set up, in one file. Keys, addresses and your location are left out. */
export function createBackup({ store, favourites, scenes, timers, day, away }: { store: Store; favourites: Favourites; scenes: Scenes; timers: Timers; day: DayNight; away: Away }) {
  return {
    make: () => ({
      type: TYPE, version: 1, savedAt: new Date().toISOString(), favourites: favourites.all(), scenes: scenes.all(), daylight: day.config(), holiday: { from: away.get().from, to: away.get().to },
      timers: timers.all().map(({ id, name, enabled, target, when, action }) => ({ id, name, enabled, target, when, action })),
      devices: Object.fromEntries(store.devices().map((d) => [d.key, { name: d.name, room: d.room, warmDim: d.warmDim ?? false, sceneDefaults: d.sceneDefaults ?? {} }])),
    }),
    /** Replaces the setup. Everything is checked as if typed in, and if any of it is wrong nothing changes. */
    async restore(input: unknown): Promise<Restored> {
      const b = object(input), before = store.snapshot(), keep = (id: unknown) => (typeof id === 'string' && /^[0-9a-f]{10}$/.test(id) ? id : newId()); let left = 0;
      if ((b.type !== TYPE && b.type !== OLD_TYPE) || b.version !== 1) throw new Problem('This is not a Bulbhouse backup file');
      try {
        const looks = list(b.favourites, 50).map((x): Favourite => { const f = object(x); return { id: keep(f.id), name: checkName(f.name), states: Object.fromEntries(Object.entries(object(f.states)).filter(([key]) => /^(wiz|tuya|hue):/.test(key)).map(([key, p]) => [key, params(p)])) }; });
        store.put({ favourites: looks, customScenes: list(b.scenes, 30).map((x) => ({ id: keep(object(x).id), ...checkScene(x) })), timers: [] });
        for (const [key, x] of Object.entries(object(b.devices))) { const d = store.device(key), was = object(x); if (d) store.update(key, { name: words(was.name) || d.name, room: words(was.room), warmDim: was.warmDim === true, sceneDefaults: pickDefaults(was.sceneDefaults) }); }
        day.set(b.daylight); const { from, to } = object(b.holiday); await away.set({ from, to });
        const good: Timer[] = [], seen = new Set<string>(), reasons = { noPlace: 0, noLight: 0, passed: 0 };
        for (const x of list(b.timers, 50)) {
          try {
            const raw = timers.check(x), t = seen.has(raw.id) ? { ...raw, id: newId() } : raw; seen.add(t.id);
            good.push(object(x).enabled === false ? { ...t, enabled: false, next: null } : t);
          }
          catch (e) {
            const msg = messageOf(e);
            if (/location first/.test(msg)) { left++; reasons.noPlace++; }
            else if (/No light matches/.test(msg)) { left++; reasons.noLight++; }
            else if (/has passed/.test(msg)) { left++; reasons.passed++; }
            else throw e;
          }
        }
        const leftReasons = left ? { ...(reasons.noPlace ? { noPlace: reasons.noPlace } : {}), ...(reasons.noLight ? { noLight: reasons.noLight } : {}), ...(reasons.passed ? { passed: reasons.passed } : {}) } : undefined;
        store.put({ timers: good }); return { favourites: looks.length, scenes: scenes.all().length, timers: good.length, left, ...(leftReasons ? { leftReasons } : {}) };
      } catch (e) { store.replace(before); throw new Problem(`The backup file is damaged: ${messageOf(e)}`); }
    },
  };
}
