import { blend } from '../time.ts';
import type { OwnScene, Summary } from '../types.ts';
import { object, whole, words } from '../check.ts';
import { missing, Problem } from '../errors.ts';
import { idFor } from '../store.ts';
import type { Context } from './context.ts';

type Playing = { scene: OwnScene; start: number; sent?: string; first: boolean; busy: boolean; fails: number; retryAt: number };
const MOST = 30, RETRY = 10_000, GIVE_UP = 6, SETTLE = 3000;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** The colour of a scene after `ms`: each colour melts into the next. */
export function sceneColour(s: OwnScene, ms: number) {
  const at = ms / (s.seconds * 1000), i = Math.floor(at) % s.colours.length, f = at % 1, soft = f * f * (3 - 2 * f);
  const a = rgb(s.colours[i]!), b = rgb(s.colours[(i + 1) % s.colours.length]!), [r, g, bl] = a.map((v, k) => blend(v, b[k]!, soft)) as [number, number, number];
  return { r, g, b: bl };
}
export function checkScene(input: unknown): Omit<OwnScene, 'id'> {
  const b = object(input), name = words(b.name), colours = (Array.isArray(b.colours) ? b.colours : []).map((x) => String(x).toLowerCase());
  if (!name) throw new Problem('Give the scene a name');
  if (colours.length < 2 || colours.length > 8) throw new Problem('Use between 2 and 8 colours');
  if (!colours.every((x) => /^#[0-9a-f]{6}$/.test(x))) throw new Problem('Colours look like #ff8800');
  return { name, colours, seconds: whole(b.seconds ?? 20, 'Seconds per colour', 5, 600) }; // never fast enough to flash
}

/** Scenes you made yourself. The bulb doesn't know them, so the engine plays them, colour by colour. */
export function createScenes(c: Context) {
  const playing = new Map<string, Playing>(), all = () => c.store.data.customScenes, stop = (key: string) => { playing.delete(key); };
  async function step(key: string, p: Playing) {
    const d = c.store.device(key); if (!d) { stop(key); return; } if (p.busy || c.now() < p.retryAt) return;
    const colour = sceneColour(p.scene, c.now() - p.start), text = JSON.stringify(colour); if (text === p.sent) return;
    p.busy = true; const r = await c.apply(d, { ...(p.first ? { state: true } : {}), ...colour }); p.busy = false;
    if (r.ok) { p.sent = text; p.first = false; p.fails = 0; return; }
    p.retryAt = c.now() + RETRY; if (p.first) { stop(key); throw new Problem(r.error, 504); }
    if (++p.fails === GIVE_UP && playing.get(key) === p) stop(key);
  }
  return {
    stop, all,
    playing: (key: string) => { const s = playing.get(key)?.scene; return s ? { id: s.id, name: s.name } : null; },
    save(input: unknown, id?: string): OwnScene {
      if (id && !all().some((s) => s.id === id)) throw missing('scene'); if (!id && all().length >= MOST) throw new Problem('That is the most scenes you can make. Delete one first.');
      const s = { id: id ?? idFor(input, all()), ...checkScene(input) }; c.store.put({ customScenes: id ? all().map((x) => (x.id === id ? s : x)) : [...all(), s] });
      for (const p of playing.values()) if (p.scene.id === s.id) p.scene = s; return s;
    },
    remove(id: string) { for (const [key, p] of playing) if (p.scene.id === id) stop(key); c.store.put({ customScenes: all().filter((s) => s.id !== id) }); },
    async play(key: string, id: string) {
      const d = c.store.device(key), scene = all().find((s) => s.id === id); if (!d || !scene) throw missing('light or scene');
      if (!c.limits(d).color) throw new Problem('This light can’t show colours');
      const p: Playing = { scene, start: c.now(), first: true, busy: false, fails: 0, retryAt: 0 }; playing.set(key, p); await step(key, p);
    },
    tick: () => Promise.all([...playing].map(([key, p]) => step(key, p).catch(() => {}))),
    heard(key: string, s: Summary) { const p = playing.get(key); if (p && c.now() - p.start > SETTLE && (!s.on || s.mode !== 'color')) stop(key); },
  };
}
export type Scenes = ReturnType<typeof createScenes>;
