import { blend, MIN } from '../time.ts';
import type { Params, Summary } from '../types.ts';
import { missing, Problem } from '../errors.ts';
import type { SavedFade } from '../store.ts';
import type { Context } from './context.ts';
import type { DayNight } from './daynight.ts';
import type { Scenes } from './scenes.ts';

const TOO_LATE = 10 * MIN, SETTLE = 3000;
type FadeWish = { kind: 'sleep' | 'wake'; minutes: number; dimming?: number; temp?: number; start?: number };

/** Slow changes: a light that fades out, or wakes you up. They carry on after a restart. */
export function createFades(c: Context, scenes: Scenes, day: DayNight) {
  const sent = new Map<string, { text: string; dimming?: number; at: number }>();
  const of = (key: string): SavedFade | undefined => c.store.data.fades[key];
  function stop(key: string) { sent.delete(key); if (!of(key)) return; const { [key]: _, ...fades } = c.store.data.fades; c.store.put({ fades }); }

  async function start(key: string, { kind, minutes, dimming = 100, temp = 4000, start = c.now() }: FadeWish) {
    const d = c.store.device(key); if (!d) throw missing('light');
    const l = c.limits(d), base = { kind, start, end: start + minutes * MIN }; let f: SavedFade;
    if (kind === 'sleep') { const s = await c.read(d); if (!s.on) throw new Problem('The light is already off'); f = { ...base, from: s.brightness ?? 100, to: l.minDimming }; } // a playing scene goes on while it dims
    else { scenes.stop(key); f = { ...base, from: l.minDimming, to: dimming, tempFrom: l.tempMin, tempTo: Math.min(l.tempMax, Math.max(l.tempMin, temp)) }; }
    sent.delete(key); c.store.put({ fades: { ...c.store.data.fades, [key]: f } }); await step(key, f); return f;
  }
  async function step(key: string, f: SavedFade) {
    const d = c.store.device(key); if (!d || c.now() - f.end > TOO_LATE) { stop(key); return; }
    const l = c.limits(d), done = Math.min(1, Math.max(0, (c.now() - f.start) / (f.end - f.start))); let p: Params | undefined;
    if (f.kind === 'sleep' && done === 1) p = { state: false };
    else if (!l.dimmable) p = f.kind === 'wake' ? { state: true } : undefined;
    // small steps where the eye notices them most: at the dark end
    else if (f.kind === 'sleep') p = { dimming: blend(f.from, f.to, 1 - (1 - done) ** 2) };
    else p = { state: true, dimming: blend(f.from, f.to, done ** 2), ...(l.tunableWhite ? { temp: Math.round(blend(f.tempFrom ?? 2200, f.tempTo ?? 4000, done) / 50) * 50 } : {}) };
    const text = JSON.stringify(p);
    if (p && sent.get(key)?.text !== text) { sent.set(key, { text, dimming: p.dimming, at: c.now() }); if (!(await c.send(d, p)).ok) sent.delete(key); }
    if (done < 1 || of(key) !== f) return; // not there yet, or stopped by hand meanwhile
    stop(key); if (f.kind === 'wake') day.pause(key); else { scenes.stop(key); day.resume(key); c.store.update(key, { wakeTo: f.from }); }
  }
  return {
    of, start, stop,
    tick: () => Promise.all(Object.entries(c.store.data.fades).map(([key, f]) => step(key, f).catch(() => {}))),
    /** The light says it is somewhere else than the fade left it: someone wants it that way. */
    heard(key: string, s: Summary) { const last = sent.get(key); if (of(key) && last && c.now() - last.at > SETTLE && (!s.on || (last.dimming !== undefined && Math.abs((s.brightness ?? 0) - last.dimming) > 2))) { stop(key); return true; } return false; },
  };
}
export type Fades = ReturnType<typeof createFades>;
