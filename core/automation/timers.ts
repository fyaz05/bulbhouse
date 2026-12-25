import { DAY, MIN, nextRun } from '../time.ts';
import type { Action, Place, Timer, When } from '../types.ts';
import { number, object, time, whole, words } from '../check.ts';
import { missing, Problem } from '../errors.ts';
import { idFor } from '../store.ts';
import type { Context } from './context.ts';
import type { Favourites } from './favourites.ts';

const MOST = 50, TOO_LATE = 10 * MIN, FURTHEST = 400 * DAY;

/** Things that happen by themselves: at a time, on chosen days, on a date, or with the sun. */
export function createTimers(c: Context, favourites: Favourites, run: (target: string, a: Action, start: number) => Promise<unknown>) {
  const all = () => c.store.data.timers, place = () => c.store.data.place;
  const get = (id: string) => { const t = all().find((x) => x.id === id); if (!t) throw missing('routine'); return t; };
  /** Changed fields replace the old ones; undefined takes a field away. */
  function change(id: string, patch: Partial<Timer>): Timer { const t = JSON.parse(JSON.stringify({ ...get(id), ...patch })) as Timer; c.store.put({ timers: all().map((x) => (x.id === id ? t : x)) }); return t; }
  const again = (t: Timer, from = c.now()) => (t.enabled ? nextRun(t, from, place()) : null);

  function checkAction(input: unknown): Action {
    const a = object(input), minutes = () => whole(a.minutes ?? 20, 'Minutes', 1, 120);
    switch (a.type) {
      case 'on': case 'off': return { type: a.type };
      case 'set': return { type: 'set', dimming: whole(a.dimming, 'Brightness', 0, 100), ...(a.ifOn === true ? { ifOn: true } : {}) };
      case 'sleep': return { type: 'sleep', minutes: minutes() };
      case 'wake': return { type: 'wake', minutes: minutes(), dimming: whole(a.dimming ?? 100, 'Brightness', 10, 100), temp: whole(a.temp ?? 4000, 'Warmth', 2200, 6500) };
      case 'favourite': return { type: 'favourite', favourite: favourites.get(String(a.favourite)).id };
      default: throw new Problem('Choose what should happen');
    }
  }
  function checkWhen(input: unknown): When {
    const w = object(input);
    if (w.type === 'once') {
      const at = Number(w.at); if (!Number.isFinite(at)) throw new Problem('Choose a date');
      if (at <= c.now()) throw new Problem('That time has passed. Choose a later one.'); if (at > c.now() + FURTHEST) throw new Problem('Choose a date within the next year');
      return { type: 'once', at };
    }
    if (w.type !== 'weekly') throw new Problem('Choose when it should happen');
    const days = [...new Set(Array.isArray(w.days) ? w.days : [])].filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6).sort(); if (!days.length) throw new Problem('Choose at least one day');
    if (!w.sun) return { type: 'weekly', time: time(w.time, 'Time'), days };
    if (w.sun !== 'sunrise' && w.sun !== 'sunset') throw new Problem('Choose sunrise or sunset'); if (!place()) throw new Problem('Set your location first, so sunrise and sunset can be worked out');
    return { type: 'weekly', sun: w.sun, offset: whole(w.offset ?? 0, 'Minutes before or after', -180, 180), days };
  }
  function check(input: unknown, id = idFor(input, all())): Timer {
    const b = object(input), target = String(b.target ?? 'all'), action = checkAction(b.action), when = checkWhen(b.when);
    if (!c.lights(target).length) throw new Problem('No light matches that choice');
    const t: Timer = { id, name: words(b.name), enabled: true, target, action, when, next: null }; return { ...t, next: again(t) };
  }
  return {
    all, check, place,
    add(input: unknown) { if (all().length >= MOST) throw new Problem('That is the most routines you can have. Delete one first.'); const t = check(input, idFor(input, all())); c.store.put({ timers: [...all(), t] }); return t; },
    /** Saving a routine also switches it on. */
    edit(id: string, input: unknown) { get(id); const t = check(input, id); c.store.put({ timers: all().map((x) => (x.id === id ? t : x)) }); return t; },
    remove(id: string) { c.store.put({ timers: all().filter((t) => t.id !== id) }); },
    enable(id: string, enabled: boolean) {
      const t = get(id); if (enabled && t.when.type === 'once' && t.when.at <= c.now()) throw new Problem('That time has passed. Choose a new one.');
      return change(id, { enabled, missed: undefined, skipped: undefined, next: again({ ...t, enabled }) });
    },
    clearMissed(id: string) { return change(id, { missed: undefined }); },
    /** Leave out the next run only, however often this is pressed, or bring it back. */
    skip(id: string, on: boolean) {
      const t = get(id); if (!t.next || t.when.type === 'once') throw new Problem('Only a repeating routine that is on can skip its next run');
      if (!on) return t.skipped ? change(id, { skipped: undefined, next: again(t) }) : t;
      if (t.skipped) return t; const next = again(t, t.next); if (!next) throw new Problem('There is no later run to skip to'); return change(id, { skipped: t.next, next });
    },
    /** Do it now, whatever the schedule says. Slow fades take a minute, so you can see where they go. */
    async tryNow(id: string) {
      const { target, action: a } = get(id);
      if (a.type === 'sleep' && !(await Promise.all(c.lights(target).map((d) => c.read(d).then((s) => s.on, () => false)))).some(Boolean)) throw new Problem('Turn the light on first, so there is something to dim');
      await run(target, 'minutes' in a ? { ...a, minutes: 1 } : a, c.now());
    },
    /** Where you are, to within about 10 km: enough for the sun, and kept only here. */
    setPlace(input: unknown): Place | null {
      const b = object(input), rough = (v: unknown, name: string, max: number) => Math.round(number(v, name, -max, max) * 10) / 10, p = b.lat == null ? null : { lat: rough(b.lat, 'Latitude', 90), lon: rough(b.lon, 'Longitude', 180) };
      if (!p && all().some((t) => t.when.type === 'weekly' && t.when.sun)) throw new Problem('A routine uses sunrise or sunset. Delete it first.');
      c.store.put({ place: p }); this.restart((t) => t.when.type === 'weekly' && !!t.when.sun); return p;
    },
    /** Work out the next run again, as if the routine had just been switched on. */
    restart(which: (t: Timer) => boolean) { c.store.put({ timers: all().map((t) => { if (!which(t) || t.when.type === 'once') return t; const { skipped: _, ...rest } = t; return { ...rest, next: again(t) }; }) }); },
    /** Run what is due. After a long sleep of the computer, what was missed is only noted; while you're away nothing runs. */
    async tick(away: boolean) {
      const now = c.now();
      for (const t of all()) if (t.enabled && t.when.type === 'weekly') {
        // near the poles the sun can stay up or down for weeks: look again until it sets once more. And a clock that
        // was ahead for a moment must not leave a routine waiting for a day that was never meant.
        const next = again(t); if (next !== null && (t.next === null || (t.next > next && !t.skipped))) change(t.id, { next });
      }
      for (const { id } of all().filter((x) => x.enabled && x.next !== null && x.next <= now)) {
        const t = all().find((x) => x.id === id); if (!t?.enabled || t.next === null || t.next > now) continue; // changed while an earlier one ran
        const late = now - t.next > TOO_LATE && !(t.action.type === 'wake' && now < t.next + t.action.minutes * MIN), runs = !late && !away;
        // first settle what comes next, then run: that can take a while, and whoever edits it meanwhile has the last word
        if (t.when.type === 'once' && runs) this.remove(id);
        else change(id, { skipped: undefined, missed: late && !away ? t.next : undefined, enabled: t.when.type !== 'once', next: t.when.type === 'once' ? null : again(t, now) });
        if (runs) await run(t.target, t.action, t.next).catch(() => {});
      }
    },
  };
}
export type Timers = ReturnType<typeof createTimers>;
