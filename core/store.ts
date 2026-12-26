import type { Caps, Daylight, Driver, Fade, Favourite, Holiday, Kind, Limits, OwnScene, Place, SceneDefault, Timer } from './types.ts';
import { messageOf, Problem } from './errors.ts';
import type { Files } from './system.ts';

/** A light as it is saved. What it is doing right now is not: that lives in memory. */
export type Saved = {
  key: string; driver: Driver; id: string; name: string; room: string; kind: Kind; ip?: string; moduleName?: string; fwVersion?: string;
  caps?: Partial<Caps>; limits?: Partial<Limits> & { fw?: string }; auto?: { paused: boolean } | null; warmDim?: boolean; sceneDefaults?: Record<string, SceneDefault>;
  /** Brightness to come back to after a fade-out: the bulb itself only remembers its dimmest level. */
  wakeTo?: number | null;
  tuya?: { key: string; version: string }; hue?: { ip: string; username: string; lightId: string };
};
export type FoundDevice = Pick<Saved, 'driver' | 'id'> & Partial<Saved>;
export type HueBridge = { id: string; ip: string; username: string };
export type SavedFade = Fade & { tempFrom?: number; tempTo?: number };
/** The data file. Field names match WiZ Control's, so its files can be read as they are. */
type Data = {
  devices: Record<string, Saved>; hueBridges: HueBridge[]; favourites: Favourite[]; timers: Timer[]; fades: Record<string, SavedFade>;
  daylight: Partial<Daylight>; customScenes: OwnScene[]; holiday: Partial<Holiday> & { lit?: Record<string, boolean> }; place: Place | null; /** The light the command line means when none is named. */
  homeName?: string; wizKey?: string;
};
/** A light that was removed, kept in memory for a while so it can come back with everything it had, its key included. */
type Removed = { light: Saved; fade?: SavedFade; order: string[]; at: number };
const KEEP_REMOVED = 3600e3;
const empty = (): Data => ({ devices: {}, hueBridges: [], favourites: [], timers: [], fades: {}, daylight: {}, customScenes: [], holiday: {}, place: null });

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export const randomHex = (bytes: number) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
export const newId = () => randomHex(5);
/** Something deleted and brought back keeps its id, so older undo steps and routines still find it. */
export const idFor = (input: unknown, taken: { id: string }[]) => { const id = (input as { id?: unknown } | null)?.id; return typeof id === 'string' && /^[0-9a-f]{10}$/.test(id) && !taken.some((x) => x.id === id) ? id : newId(); };
export const macOf = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^0-9a-f]/g, '');

/** Turns any older file into today's shape. Very old ones kept WiZ bulbs in a list of their own. */
function modern(raw: unknown): Data {
  if (!raw || typeof raw !== 'object') throw new Error('it is not a Bulbhouse data file');
  const { bulbs, profile, ...known } = raw as Partial<Data> & { bulbs?: Record<string, Partial<Saved> & { mac?: string }>; profile?: { homeName?: string } | null }, d: Data = { ...empty(), ...(profile?.homeName ? { homeName: profile.homeName } : {}), ...known };
  for (const [mac, b] of Object.entries(bulbs ?? {})) { const driver = b.driver ?? 'wiz', id = b.id ?? macOf(b.mac ?? mac); d.devices[`${driver}:${id}`] ??= { room: '', kind: 'bulb', name: '', ...b, driver, id, key: `${driver}:${id}` }; }
  for (const [key, x] of Object.entries(d.devices)) { x.key = key; x.name ||= nameFor(x); x.room ??= ''; x.kind ??= 'bulb'; delete (x as { state?: unknown }).state; }
  return d;
}
const nameFor = (d: Pick<Saved, 'driver' | 'id'> & { kind?: Kind }) => `${d.kind === 'plug' ? 'Plug' : d.kind === 'strip' ? 'Light strip' : 'Bulb'} ${d.id.slice(-4)}`;

/**
 * Everything worth keeping, held in memory and written to one file. Changes made together are written
 * together, shortly after; the file is replaced in one step, so it is never half-written.
 */
export function createStore(file: Files, trouble: (text: string) => void = console.error) {
  let fails = 0, data = read(), timer: ReturnType<typeof setTimeout> | undefined, writing = Promise.resolve(), written = JSON.stringify(data);
  const removed = new Map<string, Removed>(), tidy = () => { for (const [key, r] of removed) if (Date.now() - r.at > KEEP_REMOVED) removed.delete(key); };

  function read(): Data {
    const text = file.read(); if (text === undefined) return empty();
    try { return modern(JSON.parse(text)); } catch (e) { trouble(`The data file could not be read (${messageOf(e)}). It was moved to ${file.setAside()}.`); return empty(); }
  }
  async function write() { const text = JSON.stringify(data); if (text === written) return; await file.write(JSON.stringify(data, null, 2)); written = text; }
  /** Write now, and wait until it is done. */
  function flush() { clearTimeout(timer); timer = undefined; return (writing = writing.then(write).then(() => { fails = 0; }, (e) => {
    if (++fails === 3) trouble(`Your changes can’t be saved to ${file.name} right now: ${messageOf(e)}`);
    timer ??= setTimeout(flush, Math.min(30_000, 250 * 2 ** fails)); // the disk may be busy or full: keep trying
  })); }
  /** Before quitting: keep trying until everything is in the file, or give up after a while. Says whether it is. */
  async function settle(ms: number) {
    for (const end = Date.now() + ms; ;) { await flush(); if (JSON.stringify(data) === written) return true; if (Date.now() >= end) return false; await new Promise((r) => setTimeout(r, 200)); }
  }
  const save = () => { timer ??= setTimeout(flush, 100); };

  return {
    file: file.name, flush, settle, save,
    get data(): Readonly<Data> { return data; },
    put(patch: Partial<Data>) { Object.assign(data, patch); save(); },
    /** A copy to go back to if a bigger change fails halfway. */
    snapshot: (): Data => structuredClone(data),
    replace(d: Data) { data = d; save(); },
    devices: () => Object.values(data.devices),
    device: (key: string): Saved | undefined => (Object.hasOwn(data.devices, key) ? data.devices[key] : undefined),
    update(key: string, patch: Partial<Saved>) {
      const d = this.device(key); if (!d) return;
      if (Object.entries(patch).some(([k, v]) => JSON.stringify(d[k as keyof Saved]) !== JSON.stringify(v))) { Object.assign(d, patch); save(); }
    },
    /** Save lights that were found or added. Names and rooms people chose are kept. */
    add(found: FoundDevice[]) {
      return found.map((f) => {
        const key = `${f.driver}:${f.id}`, old = this.device(key), kind = f.kind ?? old?.kind ?? 'bulb';
        const d = data.devices[key] = { ...old, ...f, key, kind, name: old?.name || f.name || nameFor({ ...f, kind }), room: old?.room ?? f.room ?? '' };
        save(); return d;
      });
    },
    forget(key: string) {
      tidy(); const light = this.device(key); if (!light) return;
      removed.set(key, { light, fade: data.fades[key], order: Object.keys(data.devices), at: Date.now() }); delete data.devices[key]; delete data.fades[key]; save();
    },
    /** Lights that were removed a moment ago, back as they were and where they were in the list. One that was found again meanwhile keeps its newer address. */
    bringBack(keys: string[]) {
      tidy(); const back = keys.flatMap((key) => { const r = removed.get(key); return r ? [r] : []; }); if (!back.length) return [];
      for (const { light, fade } of back) {
        const now = this.device(light.key); removed.delete(light.key); data.devices[light.key] = { ...light, ...(now?.ip ? { ip: now.ip } : {}), ...(now?.hue ? { hue: now.hue } : {}) };
        if (fade && fade.end > Date.now()) data.fades[light.key] = fade;
      }
      const { order } = back.reduce((a, b) => (b.order.length > a.order.length ? b : a)), place = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
      data.devices = Object.fromEntries(Object.entries(data.devices).sort(([a], [b]) => place(a) - place(b))); save(); return back.map((r) => data.devices[r.light.key]!);
    },
    reset() { data = empty(); removed.clear(); save(); },
    /** Bring everything over from another file. It is only read, and never replaces saved lights. */
    import(text: string) {
      if (Object.keys(data.devices).length) throw new Problem(`There are lights saved already in ${file.name}.`);
      data = modern(JSON.parse(text)); save(); return Object.keys(data.devices).length;
    },
  };
}
export type Store = ReturnType<typeof createStore>;
