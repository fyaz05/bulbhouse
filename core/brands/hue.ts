import type { Params } from '../types.ts';
import { within, words } from '../check.ts';
import { NoAnswer, Problem } from '../errors.ts';
import { isPrivate } from '../network.ts';
import type { HueBridge } from '../store.ts';
import type { System } from '../system.ts';
import { fromHueSat, NO_ANSWER, toHueSat, WHITES, type Brand, type FoundDevice, type Reading, type Saved } from './brand.ts';

/* Hue bulbs are reached through their own bridge, which speaks plain HTTP on the home network. */
type HueState = { on?: boolean; bri?: number; hue?: number; sat?: number; ct?: number; xy?: [number, number]; colormode?: string; reachable?: boolean };
type HueLight = { name?: string; type?: string; state?: HueState };
type HueError = { error?: { type?: number; description?: string } };
const LIMITS = { ...WHITES, minDimming: 1 }, NO_BUTTON = 101;

async function talk<T>(system: System, ip: string, path: string, method = 'GET', body?: object): Promise<T> {
  let text: string, j: T;
  try { text = await system.http(`http://${ip}/api${path}`, { method, body: body && JSON.stringify(body), timeout: 4000 }); } catch { throw new NoAnswer('The Hue Bridge isn’t answering'); }
  try { j = JSON.parse(text) as T; } catch { throw new Problem('That isn’t a Hue Bridge', 502); }
  const error = Array.isArray(j) ? (j as HueError[]).find((x) => x.error)?.error : undefined;
  if (error) throw new Problem(error.type === NO_BUTTON ? 'Press the round button on the Hue Bridge, then try again within 30 seconds.' : `The Hue Bridge says: ${error.description ?? 'no'}`, error.type === NO_BUTTON ? 409 : 502);
  return j;
}
const idOf = async (system: System, ip: string) => String((await talk<{ bridgeid?: string }>(system, ip, '/0/config')).bridgeid ?? ip).toLowerCase();

/** Bridges on this network. Philips' lookup service is only asked if none answers here. */
export async function findBridges(system: System, ms = 2500): Promise<string[]> {
  const near = new Set<string>(), s = await system.udp({ hear: (m, ip) => { if (/ipbridge|hue-bridgeid/i.test(new TextDecoder().decode(m))) near.add(ip); } }).catch(() => undefined);
  if (s) {
    s.send('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ssdp:all\r\n\r\n', 1900, '239.255.255.250').catch(() => {});
    await new Promise((r) => setTimeout(r, ms)); s.close();
  }
  if (near.size) return [...near];
  try { const list = JSON.parse(await system.http('https://discovery.meethue.com/', { timeout: 4000 })) as { internalipaddress?: string }[]; return list.map((b) => b.internalipaddress).filter((ip): ip is string => isPrivate(ip)); } catch { return []; }
}
/** Works for 30 seconds after someone presses the button on the bridge. */
export async function pair(system: System, ip: string): Promise<HueBridge> {
  if (!isPrivate(ip)) throw new Problem('A Hue Bridge has an address like 192.168.1.20');
  const [made] = await talk<{ success?: { username?: string } }[]>(system, ip, '', 'POST', { devicetype: 'bulbhouse#bridge' });
  if (!made?.success?.username) throw new Problem('The Hue Bridge didn’t agree', 502);
  return { ip, username: made.success.username, id: await idOf(system, ip) };
}

function fromXy(x: number, y: number): [number, number, number] {
  if (!(y > 0) || x < 0 || x > 1 || y > 1 || x + y > 1) return [255, 255, 255];
  const z = 1 - x - y, X = x / y, Y = 1, Z = z / y;
  let r = X * 1.656492 - Y * 0.354851 - Z * 0.255038;
  let g = -X * 0.707196 + Y * 1.655397 + Z * 0.036152;
  let b = X * 0.051713 - Y * 0.121364 + Z * 1.01153;
  const top = Math.max(1, r, g, b);
  r /= top; g /= top; b /= top;
  const gamma = (v: number) => (v <= 0 ? 0 : v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  return [r, g, b].map((v) => Math.min(255, Math.max(0, Math.round(gamma(v) * 255)))) as [number, number, number];
}
export function describe(l: HueLight, plug = false): Reading {
  const s = l.state ?? {}, on = s.on === true; if (plug) return { on, mode: 'plug' };
  const base = { on, brightness: Math.max(1, Math.round(((s.bri ?? 254) / 254) * 100)) };
  if (s.colormode === 'xy' && Array.isArray(s.xy) && s.xy.length === 2 && s.xy.every(Number.isFinite)) { const [r, g, b] = fromXy(s.xy[0]!, s.xy[1]!); return { ...base, mode: 'color', r, g, b }; }
  if (s.colormode === 'hs' || s.colormode === 'xy') { const [r, g, b] = fromHueSat(((s.hue ?? 0) / 65_535) * 360, (s.sat ?? 0) / 254); return { ...base, mode: 'color', r, g, b }; }
  return { ...base, mode: 'white', temp: s.ct ? Math.round(1e6 / s.ct) : 2700 };
}
export function toHue(p: Params): HueState {
  if (p.state === false) return { on: false };
  const out: HueState = { on: true }; if (p.dimming !== undefined) out.bri = Math.max(1, Math.round((p.dimming / 100) * 254));
  if (p.r !== undefined) { const [h, s] = toHueSat(p.r, p.g ?? 0, p.b ?? 0); out.hue = Math.round((h / 360) * 65_535); out.sat = Math.round(s * 254); }
  else if (p.temp !== undefined) out.ct = Math.min(500, Math.max(153, Math.round(1e6 / p.temp)));
  return out;
}
export async function lightsOf(system: System, b: HueBridge): Promise<FoundDevice[]> {
  return Object.entries(await talk<Record<string, HueLight>>(system, b.ip, `/${b.username}/lights`)).map(([lightId, l]) => {
    const s = l.state ?? {}, plug = /plug|socket|outlet/i.test(l.type ?? '');
    return { driver: 'hue', id: `${b.id}:${lightId}`, ip: b.ip, name: words(l.name), kind: plug ? 'plug' : 'bulb', caps: { color: 'hue' in s, tunableWhite: 'ct' in s, dimmable: 'bri' in s && !plug, effects: false }, hue: { ip: b.ip, username: b.username, lightId } };
  });
}

export function createHue(system: System): Brand {
  const at = (d: Saved) => { if (!d.hue) throw new Problem('Pair the Hue Bridge again'); return { ip: d.hue.ip, path: `/${d.hue.username}/lights/${d.hue.lightId}` }; };
  return {
    caps: (d) => ({ color: true, tunableWhite: true, dimmable: true, effects: false, ...d.caps }),
    limits: () => LIMITS,
    async read(d) { const { ip, path } = at(d), l = await talk<HueLight>(system, ip, path); if (l.state?.reachable === false) throw new NoAnswer(NO_ANSWER); return describe(l, d.kind === 'plug'); },
    async write(d, p) { const { ip, path } = at(d); await talk(system, ip, `${path}/state`, 'PUT', toHue(within(p, LIMITS))); },
    /** The bridge may have a new address; it keeps its id. */
    async find(d) {
      const id = d.id.split(':')[0];
      for (const ip of await findBridges(system)) if (d.hue && ip !== d.hue.ip && await idOf(system, ip).catch(() => '') === id) return { ip, hue: { ...d.hue, ip } };
      return undefined;
    },
    whyQuiet: () => 'Not answering. Check that it and the Hue Bridge have power.',
  };
}
