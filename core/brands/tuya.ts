import type { Caps, Params, Summary } from '../types.ts';
import { within } from '../check.ts';
import { NoAnswer, Problem } from '../errors.ts';
import type { System, TcpSocket } from '../system.ts';
import { fromHueSat, NO_ANSWER, toHueSat, WHITES, type Brand, type Reading, type Saved } from './brand.ts';
import { bytesOf, CMD, frameEnd, pack, proof, randomBytes, readShout, sessionKey, textOf, unpack, type Version } from './tuya-frames.ts';

type Points = Record<string, unknown>;
const TIMEOUT = 4000, LIMITS = { ...WHITES, minDimming: 1 }, FULL: Caps = { color: true, tunableWhite: true, dimmable: true, effects: false };
const WRONG_KEY = 'The light didn’t accept its key. Keys change when a light is added again in the brand’s app.';
const versionOf = (d: Saved): Version => { const v = d.tuya?.version; return v === '3.4' || v === '3.5' ? v : '3.3'; };

/** One visit to a device: say hello if its version needs that, ask one thing, and leave. */
function visit(system: System, d: Saved, points?: Points, port = 6668): Promise<Points> {
  const version = versionOf(d), key = bytesOf(d.tuya?.key ?? ''); if (key.length !== 16) return Promise.reject(new Problem('This light needs its key first'));
  return new Promise((resolve, reject) => {
    const nonce = randomBytes(16); let socket: TcpSocket | undefined, done = false, gone = false, seq = 0, session = version === '3.3' ? key : undefined, rest = new Uint8Array(0);
    const finish = (r: Points | Error) => { if (done) return; done = true; clearTimeout(timer); socket?.close(); if (r instanceof Error) reject(r); else resolve(r); };
    const timer = setTimeout(() => finish(new NoAnswer(`No answer from ${d.ip}`)), TIMEOUT);
    const send = (cmd: number, body: Uint8Array, k: Uint8Array) => socket?.send(pack(version, ++seq, cmd, body, k));
    const askNow = (k: Uint8Array) => {
      const t = Math.floor(Date.now() / 1000), old = version === '3.3', id = { gwId: d.id, devId: d.id, uid: d.id, t: String(t) };
      if (points) send(old ? CMD.CONTROL : CMD.CONTROL_NEW, bytesOf(JSON.stringify(old ? { ...id, dps: points } : { protocol: 5, t, data: { dps: points } })), k);
      else send(old ? CMD.QUERY : CMD.QUERY_NEW, bytesOf(JSON.stringify(old ? id : {})), k);
    };
    function receive(frame: Uint8Array) {
      if (!session) {
        const theirs = unpack(version, frame, key).body.subarray(0, 16);
        send(CMD.FINISH, proof(theirs, key), key); session = sessionKey(version, nonce, theirs, key); askNow(session); return;
      }
      const { body } = unpack(version, frame, session); if (!body.length) { if (points) finish({}); return; } // an empty reply says "done"
      const reply = JSON.parse(textOf(body)) as { dps?: Points; data?: { dps?: Points } }; finish(reply.dps ?? reply.data?.dps ?? {});
    }
    const hungUp = () => finish(new Problem(session ? 'The light hung up' : WRONG_KEY, 502));
    const hear = (chunk: Uint8Array) => {
      if (done) return; const all = new Uint8Array(rest.length + chunk.length); all.set(rest); all.set(chunk, rest.length); rest = all;
      try { for (let end = frameEnd(rest); end; end = rest.length ? frameEnd(rest) : 0) { const frame = rest.subarray(0, end); rest = rest.subarray(end); receive(frame); } } catch { finish(new Problem(WRONG_KEY, 502)); }
    };
    // a failed connection may also say "closed", so that only counts as hanging up once connected
    system.tcp(d.ip ?? '', port, { hear, closed: () => { gone = true; if (socket) hungUp(); } }).then((s) => {
      if (done) { s.close(); return; } // too late, the visit was given up
      socket = s; if (gone) hungUp(); else if (session) askNow(session); else send(CMD.START, nonce, key);
    }, () => finish(new NoAnswer(`${d.ip} can’t be reached`)));
  });
}

/* Tuya numbers its controls: 20 power, 21 mode, 22 brightness (10–1000), 23 warmth (0–1000), 24 colour. Plugs use 1. */
const hex4 = (n: number) => Math.round(n).toString(16).padStart(4, '0');
const toLevel = (percent: number) => Math.round(10 + ((percent - 1) / 99) * 990), fromLevel = (v: unknown) => Math.min(100, Math.max(1, Math.round(1 + ((Number(v) - 10) / 990) * 99)));
export function toPoints(d: Pick<Saved, 'kind'>, p: Params, now: Summary | null): Points {
  if (d.kind === 'plug') return { 1: p.state !== false };
  if (p.state === false) return { 20: false };
  const out: Points = { 20: true }, colour = p.r !== undefined ? p : now?.mode === 'color' && p.temp === undefined && p.dimming !== undefined ? now : undefined;
  if (colour) { // the brightness of a colour is part of the colour
    const [h, s] = toHueSat(colour.r ?? 0, colour.g ?? 0, colour.b ?? 0);
    return { ...out, 21: 'colour', 24: hex4(h) + hex4(s * 1000) + hex4((p.dimming ?? now?.brightness ?? 100) * 10) };
  }
  if (p.temp !== undefined || p.dimming !== undefined) out[21] = 'white';
  if (p.dimming !== undefined) out[22] = toLevel(p.dimming);
  if (p.temp !== undefined) out[23] = Math.round(((p.temp - LIMITS.tempMin) / (LIMITS.tempMax - LIMITS.tempMin)) * 1000);
  return out;
}
export function fromPoints(d: Pick<Saved, 'kind'>, v: Points): Reading {
  if (d.kind === 'plug') return { on: !!(v[1] ?? v[20]), mode: 'plug' };
  const on = v[20] === true, colour = String(v[24] ?? '');
  if (v[21] === 'colour' && /^[0-9a-f]{12}$/i.test(colour)) { const [h, s, b] = [0, 4, 8].map((i) => parseInt(colour.slice(i, i + 4), 16)) as [number, number, number], [r, g, bl] = fromHueSat(h, s / 1000); return { on, mode: 'color', r, g, b: bl, brightness: Math.max(1, Math.round(b / 10)) }; }
  return { on, mode: 'white', brightness: v[22] === undefined ? 100 : fromLevel(v[22]), temp: Math.round(LIMITS.tempMin + (Number(v[23] ?? 0) / 1000) * (LIMITS.tempMax - LIMITS.tempMin)) };
}

type TuyaFound = { id: string; ip: string; version: Version };
/** Listen for devices announcing themselves. They do so every few seconds. */
export function listen(system: System, ms = 6000): Promise<TuyaFound[]> {
  return new Promise((resolve) => {
    const found = new Map<string, TuyaFound>(), sockets = [6666, 6667].map((port) => system.udp({ port, shared: true, hear: (m, ip) => {
      const d = readShout(m); if (typeof d?.gwId === 'string') found.set(d.gwId, { id: d.gwId, ip, version: versionOf({ tuya: { key: '', version: String(d.version) } } as Saved) });
    } }).catch(() => undefined)); // the port was taken
    setTimeout(() => { for (const s of sockets) void s.then((open) => open?.close()); resolve([...found.values()]); }, ms);
  });
}

export function createTuya({ system, port, search = listen }: { system: System; port?: number; search?: typeof listen }): Brand {
  return {
    caps: (d) => (d.kind === 'plug' ? { color: false, tunableWhite: false, dimmable: false, effects: false } : { ...FULL, ...d.caps }),
    limits: () => LIMITS,
    read: async (d) => fromPoints(d, await visit(system, d, undefined, port)),
    write: async (d, p, now) => { await visit(system, d, toPoints(d, within(p, LIMITS), now), port); },
    async find(d) { const hit = (await search(system)).find((x) => x.id === d.id); return hit && { ip: hit.ip }; },
    whyQuiet: () => NO_ANSWER,
  };
}
