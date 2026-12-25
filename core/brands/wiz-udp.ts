import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hexToBytes } from '@noble/hashes/utils.js';
import type { Params } from '../types.ts';
import type { System, UdpSocket } from '../system.ts';
import { NoAnswer, Problem } from '../errors.ts';

export type Pilot = Params & { mac?: string; rssi?: number };
type Reply = { id?: number; method?: string; env?: string; result?: Record<string, unknown>; error?: { code?: number; message?: string } };
type Waiting = { ip: string; method: string; signed: boolean; done: (r: Reply | Error) => void };
type Job = { params: Params; control: string; resolve: () => void; reject: (e: unknown) => void };
type Options = { timeout?: number; tries?: number; sign?: boolean };

const BLOCKED = 'In the WiZ app, open Settings → Security and turn on Allow local communication, for all controls — or add your home’s signing key in Bulbhouse Settings.';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Newer firmware (1.38+) refuses changes that aren't signed with the home's key. */
export function sign(params: object, key: string, at = Math.floor(Date.now() / 1000)) {
  const signed = { ...params, sigTs: at };
  return { env: 'pro', params: signed, hmac: btoa(String.fromCharCode(...hmac(sha256, hexToBytes(key), new TextEncoder().encode(JSON.stringify(signed))))) };
}

/** WiZ bulbs speak JSON over UDP. One socket talks to all of them; replies are matched by id. */
export function createUdp({ system, port = 38899, key = () => undefined }: { system: System; port?: number; key?: () => string | undefined }) {
  const waiting = new Map<number, Waiting>(), jobs = new Map<string, Job[]>(), wantsSigning = new Set<string>(), listeners = new Set<(r: Reply, ip: string) => void>();
  let socket: Promise<UdpSocket> | undefined, lastId = Math.floor(Math.random() * 1e6);

  const open = () => (socket ??= system.udp({ hear: receive, lost: () => { socket = undefined; } }).catch((e: unknown) => { socket = undefined; throw e; }));
  function receive(message: Uint8Array, ip: string) {
    let r: Reply; try { r = JSON.parse(new TextDecoder().decode(message)) as Reply; } catch { return; }
    if (!r || typeof r !== 'object') return;
    if (r.env === 'pro') wantsSigning.add(ip);
    listeners.forEach((f) => f(r, ip));
    // older firmware may leave the id out: then the oldest question of that kind is the one answered
    const id = r.id ?? [...waiting].find(([, w]) => w.ip === ip && w.method === r.method)?.[0], w = id === undefined ? undefined : waiting.get(id);
    if (w && w.ip === ip) w.done(r);
  }
  function once(ip: string, method: string, params: object, timeout: number, maySign: boolean) {
    const id = ++lastId, secret = maySign && wantsSigning.has(ip) ? key() : undefined, text = JSON.stringify({ method, id, ...(secret ? sign(params, secret) : { params }) });
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const done = (r: Reply | Error) => {
        clearTimeout(timer); waiting.delete(id);
        if (r instanceof Error) reject(r); else if (!r.error) resolve(r.result ?? {});
        else if (r.env === 'pro' && r.error.code === -32605) reject(new Problem(`The bulb rejected the saved signing key. ${BLOCKED}`, 502));
        else if (r.env === 'pro' && r.error.code === -32602 && !secret) reject(new Refused(`The bulb is refusing local control. ${BLOCKED}`, 502));
        else reject(new Problem(`The bulb refused: ${r.error.message ?? 'no reason given'}`, 502));
      };
      const timer = setTimeout(() => done(new NoAnswer(`No answer from ${ip}`)), timeout);
      waiting.set(id, { ip, method, signed: !!secret, done });
      open().then((s) => s.send(text, port, ip).catch(() => done(new NoAnswer(`${ip} can’t be reached`))), () => done(new NoAnswer('There is no network right now')));
    });
  }
  /** Ask, and ask again: Wi-Fi drops a packet now and then. */
  async function ask(ip: string, method: string, params: object = {}, { timeout = 1500, tries = 2, sign: maySign = true }: Options = {}) {
    for (let i = 1; ; i++) {
      try { return await once(ip, method, params, timeout, maySign); }
      // a first refusal is how we learn that this bulb wants signatures; the next try has one
      catch (e) { if (i >= tries || !(e instanceof NoAnswer || (e instanceof Refused && key()))) throw e; }
    }
  }

  /**
   * Change a bulb. Changes go to each bulb one at a time, and while one is on its way a newer value for
   * the same control replaces the one that waits, so a dragged slider always ends where it was let go.
   */
  function set(ip: string, params: Params) {
    return new Promise<void>((resolve, reject) => {
      const job = { params, control: Object.keys(params).sort().join(), resolve, reject }, queue = jobs.get(ip);
      if (!queue) { const mine = [job]; jobs.set(ip, mine); void work(ip, mine); return; }
      if (queue.at(-1)?.control === job.control) queue.pop()!.resolve(); // only the last: different controls keep their order
      queue.push(job);
    });
  }
  async function work(ip: string, queue: Job[]) {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const replaced = () => queue.some((j) => j.control === job!.control);
      for (let i = 1; ; i++) {
        try { await ask(ip, 'setPilot', job.params, { tries: 1 }); job.resolve(); break; }
        catch (e) { if (replaced()) { job.resolve(); break; } if (i === 2) { job.reject(e); break; } }
      }
    }
    jobs.delete(ip);
  }

  /** Ask every address at once who is there. Broadcasts alone miss most bulbs on Wi-Fi. */
  async function scan(ips: string[], ms = 3000) {
    const found = new Map<string, { ip: string; config?: Record<string, unknown>; pilot?: Pilot }>();
    const hear = (r: Reply, ip: string) => {
      if (!r.result?.mac) return; const d = found.get(ip) ?? { ip }; found.set(ip, d);
      if (r.method === 'getSystemConfig') d.config = r.result; if (r.method === 'getPilot') d.pilot = r.result as Pilot;
    };
    const s = await open().catch(() => undefined); if (!s) return [];
    listeners.add(hear);
    const questions = ['getSystemConfig', 'getPilot'].map((method) => JSON.stringify({ method, params: {} })), until = Date.now() + ms;
    for (let i = 0; i < ips.length; i += 32) { for (const ip of ips.slice(i, i + 32)) for (const q of questions) void s.send(q, port, ip).catch(() => {}); await sleep(15); } // gently: this is someone's Wi-Fi
    await sleep(until - Date.now()); listeners.delete(hear);
    return [...found.values()];
  }
  const close = () => { void socket?.then((s) => s.close()).catch(() => {}); socket = undefined; };
  return { ask, set, scan, close };
}
class Refused extends Problem {}
export type Udp = ReturnType<typeof createUdp>;
