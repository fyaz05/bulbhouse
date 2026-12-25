import type { Caps, Kind, Limits, Summary, SwitchLook } from '../types.ts';
import { within, words } from '../check.ts';
import { NoAnswer } from '../errors.ts';
import { placesToLook, subnetOf } from '../network.ts';
import { macOf } from '../store.ts';
import type { System } from '../system.ts';
import { WHITES, type Brand, type FoundDevice, type Reading, type Saved } from './brand.ts';
import { createLive } from './wiz-live.ts';
import { SCENES } from './wiz-scenes.ts';
import { createUdp, type Pilot } from './wiz-udp.ts';

/** What a model can do is written in its name, for example ESP25_SHRGB_01. */
export function model(name = ''): Caps & { kind: Kind } {
  const has = (part: string) => name.toUpperCase().includes(part), plug = has('SOCKET'), color = has('RGB');
  return { color, tunableWhite: color || has('TW'), dimmable: !plug, effects: color, kind: plug ? 'plug' : has('STRIP') ? 'strip' : 'bulb' };
}
const channel = (v: unknown) => Math.min(255, Math.max(0, Math.round(Number(v)) || 0));
export function describe(p: Pilot): Reading {
  const brightness = Number(p.dimming), base = { on: p.state === true, ...(brightness >= 0 ? { brightness: Math.min(100, Math.round(brightness)) } : {}), ...(Number.isFinite(p.rssi) ? { signal: p.rssi } : {}) };
  // anything on the network can claim to be a bulb, so only plain numbers count
  if (Number.isInteger(p.sceneId) && p.sceneId! > 0) return { ...base, mode: 'scene', sceneId: p.sceneId, scene: SCENES.get(p.sceneId!)?.name ?? `Scene ${p.sceneId}`, ...(Number(p.speed) > 0 ? { speed: Number(p.speed) } : {}) };
  if (p.r !== undefined || p.g !== undefined || p.b !== undefined) return { ...base, mode: 'color', r: channel(p.r), g: channel(p.g), b: channel(p.b), c: channel(p.c), w: channel(p.w) };
  return Number(p.temp) > 0 ? { ...base, mode: 'white', temp: Math.min(10_000, Math.max(1000, Math.round(Number(p.temp)))) } : { ...base, mode: 'unknown' };
}
/** The bulb's own limits. Older firmware doesn't know the question; then the safe defaults stay. */
function limitsFrom(config: Record<string, unknown>, user: Record<string, unknown>): Partial<Limits> {
  const out: Partial<Limits> = {}, percent = (v: unknown) => (typeof v === 'number' && v >= 1 && v <= 100 ? Math.round(v) : undefined);
  const range = Array.isArray(config.cctRange) ? config.cctRange.map(Number).filter((n) => n >= 1000 && n <= 10_000) : [], curve = user.dim2WarmPoints;
  const min = percent(config.minDimLevel), start = percent(user.dftDim); if (min) out.minDimming = min; if (start) out.defaultDimming = start;
  if (range.length) { out.tempMin = Math.min(...range); out.tempMax = Math.max(...range); }
  if (Array.isArray(curve) && curve.length > 1 && curve.every((p, i) => Array.isArray(p) && p[0] >= 1000 && p[0] <= 10_000 && p[1] >= 0 && p[1] <= 100 && (!i || p[1] >= curve[i - 1][1]))) out.warmCurve = curve.map((p) => [p[0], p[1]]);
  return out;
}

type Click = { mode?: number[]; opts?: { dim?: number } };
/** A setting of the wall switch, as the bulb keeps it: [scene, r, g, b, c, w, warmth]. It can only be read here. */
export function describeClick(w: Click | undefined): SwitchLook | null {
  const m = Array.isArray(w?.mode) ? w.mode : [], out: SwitchLook = w?.opts?.dim ? { brightness: w.opts.dim } : {};
  if (m[0]) return { ...out, scene: SCENES.get(m[0])?.name ?? `Scene ${m[0]}` };
  if (m[6]) return { ...out, temp: m[6] };
  return m.slice(1, 6).some(Boolean) ? { ...out, colour: true } : null;
}
export type Heard = (mac: string, ip: string, state?: Summary) => void;
export function createWiz({ system, port, livePort, key, known, heard }: { system: System; port?: number; livePort?: number; key?: () => string | undefined; known: (mac: string) => boolean; heard: Heard }) {
  const udp = createUdp({ system, port, key }), live = createLive(system, udp, known, (mac, ip, p) => heard(mac, ip, p && describe(p)), livePort);
  const at = (d: Saved) => { if (!d.ip) throw new NoAnswer('This light has no address yet'); return d.ip; };

  async function discover(knownIps: string[], ms?: number): Promise<FoundDevice[]> {
    return (await udp.scan(placesToLook(knownIps, system.networks()), ms)).map(({ ip, config, pilot }) => {
      const moduleName = words(config?.moduleName, 60);
      return { driver: 'wiz', id: macOf(config?.mac ?? pilot?.mac), ip, ...(moduleName ? { moduleName, fwVersion: words(config?.fwVersion, 30), kind: model(moduleName).kind } : {}) };
    });
  }
  const limits = (d: Saved): Limits => { const { fw: _, ...own } = d.limits ?? {}; return { ...WHITES, ...own }; };
  const brand: Brand & { discover: typeof discover; learn: NonNullable<Brand['learn']>; close: () => void } = {
    discover, limits,
    caps: (d) => { const { kind: _, ...caps } = model(d.moduleName); return caps; },
    /** The bulb's own updates while they keep arriving; otherwise ask. */
    async read(d) {
      const ip = at(d), pilot = live.latest(d.id, ip) ?? await udp.ask(ip, 'getPilot', {}, { timeout: 1000 }) as Pilot;
      live.follow(ip); return describe(pilot);
    },
    async write(d, p) { try { await udp.set(at(d), within(p, limits(d))); } finally { live.forget(d.id); } },
    async find(d) {
      if (!subnetOf(d.ip, system.networks())) return undefined; // not on the bulb's network, so there is nowhere to look
      const hit = (await discover([at(d)], 2000)).find((x) => x.id === d.id); return hit && { ip: hit.ip };
    },
    async learn(d) {
      const optional = (method: string) => udp.ask(at(d), method).catch((e: unknown) => { if (e instanceof NoAnswer) throw e; return {}; });
      return limitsFrom(await optional('getModelConfig'), await optional('getUserConfig'));
    },
    async wallSwitch(d) { const u = await udp.ask(at(d), 'getUserConfig') as { wizc1?: Click; wizc2?: Click; po?: boolean; fadeIn?: unknown; fadeOut?: unknown }, ms = (v: unknown) => (typeof v === 'number' && v >= 0 ? v : undefined); return { once: describeClick(u.wizc1), twice: describeClick(u.wizc2), lastLight: u.po === true, fadeIn: ms(u.fadeIn), fadeOut: ms(u.fadeOut) }; },
    whyQuiet: (d) => (subnetOf(d.ip, system.networks()) ? 'Not answering. Is it switched on at the wall?' : `This device isn’t on this light’s network${d.ip ? ` (${d.ip.replace(/\.\d+$/, '.x')})` : ''}. Turn on the Wi-Fi or hotspot it uses.`),
    close() { live.close(); udp.close(); },
  };
  return brand;
}
