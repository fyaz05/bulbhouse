import { createSocket, type RemoteInfo } from 'node:dgram';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Caps, Limits, Params, Summary } from '../types.ts';
import { createAutomation } from '../automation/index.ts';
import type { Saved } from '../store.ts';
import { createStore } from '../store.ts';
import { fileAt } from './node.ts';

/* Pretend lights, clocks and bulbs. No test ever reaches a real network or a real light. */
export const MIN = 60_000, EVERY = [0, 1, 2, 3, 4, 5, 6];
/** 4 January 2027 is a Monday. */
export const at = (h: number, m = 0, day = 4) => new Date(2027, 0, day, h, m).getTime();
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function folder() { const dir = mkdtempSync(join(tmpdir(), 'bulbhouse-test-')); return { dir, file: join(dir, 'bulbs.json'), remove: () => rmSync(dir, { recursive: true, force: true }) }; }

export const A = 'wiz:a', B = 'wiz:b';
/** Two lights, `a` in the room Desk and `b` in none, with a clock that is moved by hand. */
export function home(start = at(6)) {
  const place = folder(), store = createStore(fileAt(place.file));
  store.add([{ driver: 'wiz', id: 'a', room: 'Desk' }, { driver: 'wiz', id: 'b' }]);
  const lights: Record<string, Summary> = { [A]: { on: true, brightness: 80, mode: 'scene', sceneId: 33, speed: 100 }, [B]: { on: true, brightness: 60, mode: 'white', temp: 3000 } };
  const w = {
    t: start, answering: true, log: [] as [string, Params][], lights, store, lowest: 1,
    async apply(d: Saved, p: Params) {
      if (!w.answering) return { ok: false as const, error: 'gone', quiet: true };
      w.log.push([d.key, p]); const l = lights[d.key]!;
      if (p.state !== undefined) l.on = p.state; if (p.dimming) l.brightness = p.dimming;
      if (p.temp) Object.assign(l, { mode: 'white', temp: p.temp }); if (p.sceneId) Object.assign(l, { mode: 'scene', sceneId: p.sceneId }); if (p.r !== undefined) Object.assign(l, { mode: 'color', r: p.r, g: p.g, b: p.b });
      return { ok: true as const };
    },
    make: () => createAutomation({ store, now: () => w.t, apply: w.apply, read: async (d) => ({ ...lights[d.key]! }), last: (key) => lights[key] ?? null, limits: (d): Caps & Limits => ({ color: true, tunableWhite: true, dimmable: true, effects: true, ...d.caps, minDimming: w.lowest, tempMin: 2200, tempMax: 6500 }) }),
    done: async () => { await store.flush(); place.remove(); },
  };
  return w;
}

type Question = { method: string; id?: number; env?: string; hmac?: string; params: Params & Record<string, unknown> };
/** A bulb that speaks the real protocol on this computer. `answer` returns undefined to stay silent. */
export async function bulb(answer: (q: Question, from: RemoteInfo) => object | undefined | Promise<object | undefined>) {
  const s = createSocket('udp4');
  s.on('message', async (m, from) => { const q = JSON.parse(m.toString()) as Question, r = await answer(q, from); if (r) s.send(JSON.stringify({ method: q.method, id: q.id, ...r }), from.port, from.address); });
  await new Promise<void>((r) => s.bind(0, '127.0.0.1', r));
  return { port: s.address().port, push: (message: object, port: number) => s.send(JSON.stringify(message), port, '127.0.0.1'), close: () => s.close() };
}
/** A port nobody is using. */
export async function freePort() { const s = createSocket('udp4'); await new Promise<void>((r) => s.bind(0, r)); const { port } = s.address(); await new Promise<void>((r) => s.close(() => r())); return port; }
