import { MIN } from '../time.ts';
import type { Action, Automation, Params, Summary } from '../types.ts';
import type { Result } from '../home.ts';
import type { Saved } from '../store.ts';
import type { System } from '../system.ts';
import { createAway } from './away.ts';
import { createBackup } from './backup.ts';
import type { Context } from './context.ts';
import { createDayNight } from './daynight.ts';
import { createFades } from './fades.ts';
import { createFavourites } from './favourites.ts';
import { createScenes } from './scenes.ts';
import { createTimers } from './timers.ts';

const KEEP_TRYING = 2 * MIN, ROUND = 5000, SCENE_ROUND = 1000;

/**
 * Everything lights do by themselves. It runs here, so it works with no page open, as long as this
 * computer is awake. One rule comes first everywhere: what a person does by hand wins.
 */
export function createAutomation(given: Omit<Context, 'send' | 'lights'>) {
  const waiting = new Map<string, { params: Params; until: number }>(), touched = new Map<string, number>(); // changes for lights that didn't answer yet, and how often a person changed each light
  const c: Context = {
    ...given,
    lights: (target) => given.store.devices().filter((d) => !(d.driver === 'tuya' && !d.tuya) && (target === 'all' || target === d.key || target === `room:${d.room}`)),
    async send(d, params) {
      const before = touched.get(d.key), r = await given.apply(d, params);
      if (r.ok) waiting.delete(d.key); else if (touched.get(d.key) === before) waiting.set(d.key, { params, until: waiting.get(d.key)?.until ?? given.now() + KEEP_TRYING });
      return r;
    },
  };
  const { store } = c, scenes = createScenes(c), day = createDayNight(c, (key) => !!store.data.fades[key] || !!scenes.playing(key)), fades = createFades(c, scenes, day), favourites = createFavourites(c);
  /** Something else takes a light over: whatever was running on it stops. */
  const takeOver = (key: string) => { fades.stop(key); scenes.stop(key); day.pause(key); };

  async function run(target: string, a: Action, start: number): Promise<unknown> {
    let lights = c.lights(target);
    switch (a.type) {
      case 'favourite': return Promise.all(favourites.changes(a.favourite, target).map(([d, p]) => { takeOver(d.key); return c.send(d, p); }));
      case 'wake': case 'sleep': { const { type: kind, ...rest } = a; return Promise.all(lights.map((d) => fades.start(d.key, { kind, start, ...rest }).catch(() => {}))); }
      case 'set': if (a.ifOn) { const lit = await Promise.all(lights.map((d) => c.read(d).then((s) => s.on, () => false))); lights = lights.filter((_, i) => lit[i]); }
    }
    const level = a.type === 'set' ? a.dimming : a.type === 'on' ? undefined : 0;
    return Promise.all(lights.map((d) => {
      fades.stop(d.key); if (level === 0) { scenes.stop(d.key); day.resume(d.key); } else if (level) day.pause(d.key);
      return c.send(d, level === 0 ? { state: false } : { state: true, ...(level ? { dimming: Math.max(c.limits(d).minDimming, level) } : {}) });
    }));
  }
  const timers = createTimers(c, favourites, run), away = createAway(c, takeOver, () => timers.restart((t) => t.enabled)), backup = createBackup({ store, favourites, scenes, timers, day, away });

  /** Someone changed a light. Stops what was running on it, and returns what to send along. */
  function byHand(d: Saved, p: Params): Params {
    const only = Object.keys(p).join(), { key } = d; let extra: Params = {};
    touched.set(key, (touched.get(key) ?? 0) + 1); waiting.delete(key); fades.stop(key); if (only !== 'dimming') scenes.stop(key); // a playing scene can be dimmed
    if (only !== 'state') day.pause(key);
    else { day.resume(key); if (p.state) { day.soon(); if (d.wakeTo) extra = { dimming: d.wakeTo }; } } // after a fade-out the bulb only remembers its dimmest level
    if (p.state !== false && d.wakeTo) store.update(key, { wakeTo: null });
    return { ...p, ...extra, ...day.warm(d, p) };
  }
  let retrying: Promise<unknown> | undefined;
  /** Quiet lights are tried again beside everything else: a house full of them must not hold up the next routine. */
  const retry = () => (retrying ??= Promise.all([...waiting].map(async ([key, w]) => { const d = store.device(key); if (!d || c.now() > w.until) waiting.delete(key); else if ((await c.apply(d, w.params)).ok && waiting.get(key) === w) waiting.delete(key); })).catch(() => {}).finally(() => { retrying = undefined; }));
  async function round() {
    void retry();
    const gone = away.on(); await timers.tick(gone); await fades.tick(); await away.tick(); if (!gone) await day.tick();
  }
  let running: Promise<void> | undefined;
  const tick = () => (running ??= round().catch((e) => console.error('automation:', e)).finally(() => { running = undefined; })); // rounds never overlap

  return {
    scenes, day, fades, favourites, timers, away, backup, byHand, run, tick,
    change: (d: Saved, p: Params): Promise<Result> => c.apply(d, byHand(d, p)),
    applyFavourite: (id: string): Promise<Result[]> => Promise.all(favourites.changes(id).map(([d, p]) => c.apply(d, byHand(d, p)))),
    async playScene(key: string, id: string) { waiting.delete(key); fades.stop(key); await scenes.play(key, id); day.pause(key); },
    /** News about a light, from its own updates or because we asked: notices changes made in other apps. */
    heard(key: string, s: Summary, before: Summary | null) {
      scenes.heard(key, s); if (fades.heard(key, s)) waiting.delete(key);
      if (!store.device(key)?.auto) return; if (!s.on) day.resume(key); else if (before && !before.on) day.soon();
    },
    extras: (key: string) => ({ fade: fades.of(key) ?? null, play: scenes.playing(key) }),
    overview: (): Automation => ({ favourites: favourites.all(), timers: timers.all(), daylight: day.config(), scenes: scenes.all(), holiday: away.get(), place: timers.place() }),
    start(every: System['every']) { every(ROUND, () => void tick()); every(SCENE_ROUND, () => void scenes.tick()); },
  };
}
export type AutomationEngine = ReturnType<typeof createAutomation>;
