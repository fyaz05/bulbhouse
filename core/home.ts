import type { Device, Driver, Params, Summary } from './types.ts';
import type { Brand, Reading, Saved } from './brands/brand.ts';
import { messageOf, NoAnswer, Problem } from './errors.ts';
import type { FoundDevice, Store } from './store.ts';

export type Result = { ok: true } | { ok: false; error: string; quiet: boolean };
type Watcher = (d: Saved, state: Summary, before: Summary | null) => void;
type Seen = { state: Summary; signal?: number; at: number };
// how long ago something was is measured with performance.now(): the time of day can be set back, and then old news would look fresh
const SLOW = 2500, STILL_TRUE = 500, FIRST_SEARCH = 30_000, LONGEST_WAIT = 300_000;

/** All the lights: what each is doing, and how to change it, whatever its brand. */
export function createHome({ store, brands, discover }: { store: Store; brands: Record<Driver, Brand>; discover: () => Promise<FoundDevice[]> }) {
  const seen = new Map<string, Seen>(), reading = new Map<string, Promise<Summary>>(), newest = new Map<string, object>(), searches = new Map<string, { next: number; wait: number }>(), learned = new Set<string>();
  const watchers = new Set<Watcher>();
  /** What the automation adds to a light: its fade and the scene it plays. */
  let extras = (_key: string): Pick<Device, 'fade' | 'play'> => ({});
  let discovering: Promise<void> | undefined;

  const brandOf = (d: Saved) => brands[d.driver], needsKey = (d: Saved) => d.driver === 'tuya' && !d.tuya;
  function note(d: Saved, { signal, ...state }: Reading) { const before = seen.get(d.key)?.state ?? null; seen.set(d.key, { state, signal, at: performance.now() }); watchers.forEach((f) => f(d, state, before)); return state; }

  /** What a light is doing. Many may ask at once: the light is asked once. */
  function read(d: Saved): Promise<Summary> {
    const last = seen.get(d.key); if (last && performance.now() - last.at < STILL_TRUE) return Promise.resolve(last.state);
    let p = reading.get(d.key);
    if (!p) {
      const mark = newest.get(d.key); let slow: NodeJS.Timeout;
      p = Promise.race([brandOf(d).read(d), new Promise<never>((_, no) => { slow = setTimeout(() => no(new NoAnswer(brandOf(d).whyQuiet(d))), SLOW); })])
        // an answer from before a change that was made meanwhile is old news
        .then((r) => { searches.delete(d.key); learn(d); if (newest.get(d.key) === mark) return note(d, r); const { signal: _, ...state } = r; return state; })
        .finally(() => { clearTimeout(slow); reading.delete(d.key); });
      reading.set(d.key, p);
    }
    return p;
  }
  function learn(d: Saved) {
    const ask = brandOf(d).learn, id = `${d.key} ${d.fwVersion}`; if (!ask || learned.has(id) || (d.limits?.fw && d.limits.fw === d.fwVersion)) return;
    learned.add(id); ask(d).then((l) => store.update(d.key, { limits: { ...l, fw: d.fwVersion } }), () => learned.delete(id));
  }
  async function find(d: Saved) { const patch = await brandOf(d).find?.(d); if (patch) { store.update(d.key, patch); searches.delete(d.key); } return !!patch; }
  /** A quiet light may have a new address. Look for it now and then, less often each time: it may just be off. */
  function findLater(d: Saved) {
    const s = searches.get(d.key) ?? { next: 0, wait: FIRST_SEARCH }; if (performance.now() < s.next) return;
    searches.set(d.key, { next: performance.now() + s.wait, wait: Math.min(s.wait * 2, LONGEST_WAIT) }); find(d).catch(() => {});
  }

  function view(d: Saved, online: boolean, offline?: string): Device {
    const s = seen.get(d.key), brand = brandOf(d); // named one by one, so keys and passwords can never slip out
    return {
      key: d.key, name: d.name, room: d.room, driver: d.driver, kind: d.kind, ip: d.ip, model: d.moduleName, firmware: d.fwVersion, signal: online ? s?.signal : undefined,
      ...brand.caps(d), limits: brand.limits(d), online, offline, needsKey: needsKey(d) || undefined, summary: s?.state ?? null,
      auto: d.auto ?? null, warmDim: d.warmDim ?? false, sceneDefaults: d.sceneDefaults ?? {}, ...extras(d.key),
    };
  }
  async function look(d: Saved): Promise<Device> {
    if (needsKey(d)) return view(d, false, 'This light needs its key first');
    try { await read(d); return view(d, true); } catch (e) {
      if (e instanceof NoAnswer) { findLater(d); return view(d, false, brandOf(d).whyQuiet(d)); }
      return view(d, false, messageOf(e));
    }
  }

  /** Change a light. If it doesn't answer, look for it at a new address and try once more. */
  async function apply(d: Saved, p: Params): Promise<Result> {
    if (needsKey(d)) return { ok: false, error: 'This light needs its key first', quiet: false };
    const mark = {}, control = `${d.key} ${Object.keys(p).sort().join()}`, brand = brandOf(d), before = seen.get(d.key)?.state ?? null;
    newest.set(d.key, mark); newest.set(control, mark); const s = seen.get(d.key); if (s) s.at = -Infinity;
    try { await brand.write(d, p, before); return { ok: true }; } catch (e) {
      if (!(e instanceof NoAnswer)) return { ok: false, error: messageOf(e), quiet: false };
      // a retry that comes back late must not undo a newer change
      try { if (await find(d)) { if (newest.get(control) === mark) await brand.write(store.device(d.key) ?? d, p, before); return { ok: true }; } } catch { /* still not there */ }
      return { ok: false, error: brand.whyQuiet(d), quiet: true };
    }
  }

  return {
    read, apply, view, look,
    all: () => Promise.all(store.devices().map(look)),
    /** What a light was last seen doing, without asking it. */
    last: (key: string) => seen.get(key)?.state ?? null,
    limits: (d: Saved) => ({ ...brandOf(d).caps(d), ...brandOf(d).limits(d) }),
    /** Search for new lights. Asking twice at once searches once. */
    discover: () => (discovering ??= discover().then((found) => { store.add(found); }).finally(() => { discovering = undefined; })),
    /** A light told us something by itself. */
    heard(key: string, state?: Reading, ip?: string) { const d = store.device(key); if (!d) return; if (ip && ip !== d.ip) store.update(key, { ip }); if (state) note(d, state); },
    async wallSwitch(d: Saved) { const ask = brandOf(d).wallSwitch; if (!ask) throw new Problem('This light doesn’t say what its wall switch does', 404); return ask(d); },
    onNews: (f: Watcher) => { watchers.add(f); },
    extend: (f: typeof extras) => { extras = f; },
    forget(key: string) { store.forget(key); seen.delete(key); },
    /** One gentle blink, to see which light is which. */
    async blink(d: Saved) {
      const s = await read(d), flip = await apply(d, { state: !s.on }); if (!flip.ok) throw new Problem(flip.error, 504);
      await new Promise((r) => setTimeout(r, 900)); await apply(d, { state: s.on });
    },
  };
}
export type Home = ReturnType<typeof createHome>;
