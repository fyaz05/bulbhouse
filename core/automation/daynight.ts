import { DAYLIGHT, daylightAt, MIN, minutesBetween, minutesOf, warmTemp } from '../time.ts';
import type { Daylight, Params, Summary } from '../types.ts';
import { list, object, time, whole } from '../check.ts';
import { Problem } from '../errors.ts';
import type { Saved } from '../store.ts';
import type { Context } from './context.ts';

type White = { dimming: number; temp: number };
const differs = (s: Summary, p: White) => s.mode !== 'white' || Math.abs((s.brightness ?? 0) - p.dimming) > 2 || Math.abs((s.temp ?? 0) - p.temp) > 100;

/** Lights that follow the day. Changing one by hand pauses it until it is next switched off and on. */
export function createDayNight(c: Context, busy: (key: string) => boolean) {
  const lastSet = new Map<string, White>(); let nextAt = 0;
  const config = (): Daylight => ({ ...DAYLIGHT, ...c.store.data.daylight }), paused = (key: string) => c.store.device(key)?.auto?.paused;
  function setPaused(key: string, to: boolean) { lastSet.delete(key); if (paused(key) === !to) c.store.update(key, { auto: { paused: to } }); }
  const soon = () => { nextAt = 0; };

  async function step(d: Saved) {
    const l = c.limits(d); if (!d.auto || busy(d.key) || !l.dimmable || !l.tunableWhite) return;
    const s = await c.read(d), last = lastSet.get(d.key);
    if (!s.on) { setPaused(d.key, false); return; }
    if (paused(d.key)) return;
    if (last && differs(s, last)) { setPaused(d.key, true); return; } // someone changed it in another app
    const want = daylightAt(config(), c.now()), p = { dimming: Math.max(l.minDimming, want.dimming), temp: Math.min(l.tempMax, Math.max(l.tempMin, Math.round(want.temp / 50) * 50)) };
    if (last?.dimming === p.dimming && last.temp === p.temp) return;
    lastSet.set(d.key, p); if (!(await c.apply(d, { state: true, ...p })).ok) lastSet.delete(d.key);
  }
  return {
    config, soon,
    pause: (key: string) => setPaused(key, true), resume: (key: string) => setPaused(key, false),
    async follow(key: string, on: boolean) { lastSet.delete(key); c.store.update(key, { auto: on ? { paused: false } : null }); const d = c.store.device(key); if (on && d) await step(d).catch(() => {}); },
    set(input: unknown): Daylight {
      const b = { ...config(), ...object(input) }, percent = (v: unknown, name: string) => whole(v, name, 1, 100), warmth = (v: unknown, name: string) => whole(v, name, 2200, 6500);
      const d: Daylight = {
        wake: time(b.wake, 'Wake time'), bed: time(b.bed, 'Bedtime'), custom: b.custom === true,
        dayDimming: percent(b.dayDimming, 'Day brightness'), dayTemp: warmth(b.dayTemp, 'Day warmth'), nightDimming: percent(b.nightDimming, 'Night brightness'), nightTemp: warmth(b.nightTemp, 'Night warmth'),
        steps: list(b.steps, 8).map((x) => { const s = object(x); return { time: time(s.time, 'Each step'), dimming: percent(s.dimming, 'Brightness'), temp: warmth(s.temp, 'Warmth') }; }).sort((x, y) => minutesOf(x.time) - minutesOf(y.time)),
      };
      if (new Set(d.steps.map((s) => s.time)).size < d.steps.length) throw new Problem('Two steps have the same time');
      if (d.custom && d.steps.length < 2) throw new Problem('Add at least 2 steps');
      if (minutesBetween(minutesOf(d.wake), minutesOf(d.bed)) < 240) throw new Problem('Bedtime must be at least 4 hours after the wake time');
      c.store.put({ daylight: d }); lastSet.clear(); soon(); return d;
    },
    async tick() { if (c.now() < nextAt && nextAt - c.now() <= MIN) return; nextAt = c.now() + MIN; await Promise.all(c.store.devices().filter((d) => d.auto).map((d) => step(d).catch(() => {}))); },
    /** Warm dimming: whites get warmer as they get dimmer, along the bulb's own curve if it has one. */
    warm(d: Saved, p: Params): Params {
      const keys = Object.keys(p);
      if (!d.warmDim || p.dimming === undefined || !keys.every((k) => k === 'dimming' || (k === 'state' && p.state === true)) || c.last(d.key)?.mode !== 'white') return {};
      const l = c.limits(d); if (!l.tunableWhite) return {}; return { temp: warmTemp(p.dimming, l.warmCurve, l.tempMin, l.tempMax) };
    },
  };
}
export type DayNight = ReturnType<typeof createDayNight>;
