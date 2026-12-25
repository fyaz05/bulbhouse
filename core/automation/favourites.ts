import type { Favourite, Params, Summary } from '../types.ts';
import { object, params, words } from '../check.ts';
import { missing, Problem } from '../errors.ts';
import { idFor, type Saved } from '../store.ts';
import type { Context } from './context.ts';

const MOST = 50;
/** The change that brings a light back to a state it was in. */
export function toParams(s: Summary): Params {
  if (!s.on) return { state: false };
  const p: Params = { state: true }; if (s.brightness) p.dimming = s.brightness;
  if (s.mode === 'scene') { p.sceneId = s.sceneId; if (s.speed) p.speed = s.speed; }
  else if (s.mode === 'color') Object.assign(p, { r: s.r ?? 0, g: s.g ?? 0, b: s.b ?? 0, c: s.c ?? 0, w: s.w ?? 0 });
  else if (s.temp) p.temp = s.temp;
  return p;
}
export function checkName(v: unknown) { const name = words(v); if (!name) throw new Problem('Give it a name'); return name; }

/** Looks for the whole house, saved from how the lights are and brought back with one tap. */
export function createFavourites(c: Context) {
  const all = () => c.store.data.favourites, get = (id: string) => { const f = all().find((x) => x.id === id); if (!f) throw missing('look'); return f; };
  async function lightsNow() {
    const states = Object.fromEntries((await Promise.all(c.lights('all').map(async (d) => { try { return [[d.key, toParams(await c.read(d))] as const]; } catch { return []; } }))).flat());
    if (!Object.keys(states).length) throw new Problem('No lights are answering, so there is nothing to save'); return states;
  }
  return {
    all, get,
    async add(input: unknown): Promise<Favourite> {
      const name = checkName(object(input).name); if (all().length >= MOST) throw new Problem('That is the most looks you can save. Delete one first.');
      const given = Object.entries(object(object(input).states)).slice(0, 200).map(([key, p]) => [key, params(p)] as const);
      const f = { id: idFor(input, all()), name, states: given.length ? Object.fromEntries(given) : await lightsNow() }; c.store.put({ favourites: [...all(), f] }); return f;
    },
    /** Rename it, or save the lights as they are now over it. Lights that don't answer keep what was saved. */
    async edit(id: string, input: unknown): Promise<Favourite> {
      const old = get(id), b = object(input), name = b.name === undefined ? old.name : checkName(b.name), f = { id, name, states: { ...old.states, ...(b.current === true ? await lightsNow() : {}) } };
      c.store.put({ favourites: all().map((x) => (x.id === id ? f : x)) }); return f;
    },
    remove(id: string) {
      if (c.store.data.timers.some((t) => t.action.type === 'favourite' && t.action.favourite === id)) throw new Problem('A routine uses this look. Delete the routine first.');
      c.store.put({ favourites: all().filter((x) => x.id !== id) });
    },
    /** The lights a favourite changes, and how. */
    changes(id: string, target = 'all'): [Saved, Params][] { const { states } = get(id); return c.lights(target).flatMap((d): [Saved, Params][] => (states[d.key] ? [[d, states[d.key]!]] : [])); },
  };
}
export type Favourites = ReturnType<typeof createFavourites>;
