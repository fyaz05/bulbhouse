import { sha256 } from '@noble/hashes/sha2.js';
import { MIN, minuteOfDay, minutesBetween, minutesOf } from '../time.ts';
import type { Holiday } from '../types.ts';
import { object, time } from '../check.ts';
import { Problem } from '../errors.ts';
import type { Context } from './context.ts';

const GLOW = { dimming: 70, temp: 2700 };
/**
 * Is a light on, `t` minutes into an evening of `length` minutes? It looks random, but is the same all
 * evening for one night and one light, so after a restart it carries on where it was.
 */
export function awayLit(seed: string, t: number, length: number): boolean {
  let n = new DataView(sha256(new TextEncoder().encode(seed)).buffer).getUint32(0, true);
  const between = (min: number, max: number) => { n = (Math.imul(n, 1_664_525) + 1_013_904_223) >>> 0; return min + (n / 2 ** 32) * (max - min); };
  for (let at = between(0, 30); at < length;) { const off = Math.min(length, at + between(20, 70)); if (t < at) return false; if (t < off) return true; at = off + between(5, 25); }
  return false;
}

/** Vacation mode: in the evening, lights come and go as if someone were home. Routines wait meanwhile. */
export function createAway(c: Context, takeOver: (key: string) => void, cameHome: () => void) {
  let nextAt = 0;
  const saved = () => ({ on: false, from: '18:30', to: '23:00', lit: {} as Record<string, boolean>, ...c.store.data.holiday }), length = (h: Holiday) => minutesBetween(minutesOf(h.from), minutesOf(h.to));
  const get = (): Holiday => { const { lit: _, ...h } = saved(); return h; };
  return {
    get, on: () => saved().on,
    async set(input: unknown): Promise<Holiday> {
      const b = object(input), { lit, ...old } = saved(), h: Holiday = { on: typeof b.on === 'boolean' ? b.on : old.on, from: time(b.from ?? old.from, 'Start'), to: time(b.to ?? old.to, 'End') };
      if (length(h) < 60) throw new Problem('Leave at least an hour between start and end');
      nextAt = 0; c.store.put({ holiday: { ...h, lit: h.on === old.on ? lit : {} } });
      if (old.on && !h.on) { cameHome(); await Promise.all(c.lights('all').filter((d) => lit[d.key]).map((d) => c.send(d, { state: false }))); } // what only pretended goes off
      return h;
    },
    async tick() {
      const now = c.now(), h = saved(); if (!h.on || (now < nextAt && nextAt - now <= MIN)) return; nextAt = now + MIN;
      const t = minutesBetween(minutesOf(h.from), minuteOfDay(now)), end = length(h), night = new Date(now - t * MIN).toDateString();
      for (const d of c.lights('all')) {
        const want = t < end && awayLit(night + d.key, t, end), was = saved().lit[d.key]; if (want === !!was && (was !== undefined || t >= end)) continue;
        const l = c.limits(d); takeOver(d.key);
        await c.send(d, want ? { state: true, ...(l.dimmable ? { dimming: GLOW.dimming } : {}), ...(l.dimmable && l.tunableWhite ? { temp: GLOW.temp } : {}) } : { state: false });
        if (!saved().on) return; c.store.put({ holiday: { ...saved(), lit: { ...saved().lit, [d.key]: want } } });
      }
    },
  };
}
export type Away = ReturnType<typeof createAway>;
