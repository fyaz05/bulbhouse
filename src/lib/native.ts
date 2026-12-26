import { object } from '@core/check';
import { createEngine, type Engine } from '@core/engine';
import type { Files, Subnet, System } from '@core/system';
import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import pkg from '../../package.json';
import { isPhone } from './connection';
import { complain, say } from './toast';

/* The engine runs right here, and Rust carries its messages to the lights. */
type Heard = { kind: 'data'; data: number[]; ip: string } | { kind: 'closed' };
const REFRESH = 5;
const text = new TextEncoder(), bytes = (d: string | Uint8Array) => Array.from(typeof d === 'string' ? text.encode(d) : d);
const channel = (hear: (h: Heard) => void) => { const c = new Channel<Heard>(); c.onmessage = hear; return c; };

/** Messages of one socket leave one after another: each is handed to Rust separately, and nothing else keeps them in order. */
const inOrder = () => { let last: Promise<unknown> = Promise.resolve(); return <T,>(send: () => Promise<T>) => { const p = last.then(send, send); last = p.catch(() => {}); return p; }; };
let networks: Subnet[] = [];
const losing = new Set<() => void>(); // how to give up each open UDP socket
const clocks = new Set<{ every: number; run: () => void; at: number }>();

const system: System = {
  async udp({ port = 0, shared = false, hear, lost }) {
    let open = true; const over = () => { open = false; losing.delete(lose); }, id = await invoke<number>('udp_open', { port, shared, heard: channel((h) => { if (!open) return; if (h.kind === 'data') hear(new Uint8Array(h.data), h.ip); else { over(); lost?.(); } }) });
    const close = () => { over(); void invoke('udp_close', { id }); }, lose = () => { close(); lost?.(); }; losing.add(lose);
    return { send: (data, to, ip) => invoke('udp_send', { id, data: bytes(data), port: to, ip }), close };
  },
  async tcp(ip, port, { hear, closed }) {
    let open = true; const id = await invoke<number>('tcp_open', { ip, port, heard: channel((h) => { if (h.kind === 'data') { if (open) hear(new Uint8Array(h.data)); } else { open = false; closed(); } }) });
    const next = inOrder(); return { send: (data) => void next(() => invoke('tcp_send', { id, data: bytes(data) })).catch(() => {}), close: () => { open = false; void invoke('tcp_close', { id }); } };
  },
  http: (url, { method = 'GET', body, timeout = 4000 } = {}) => invoke('http', { url, method, body: body ?? null, timeout }),
  networks: () => networks,
  every(ms, run) { const c = { every: ms, run, at: performance.now() + ms }; clocks.add(c); return () => { clocks.delete(c); }; },
};
/** Rust keeps the time: a minimised window's own timers are slowed down, and routines must not be. */
async function startClock(known: { wifi: string }) {
  let n = 0; const tick = new Channel<null>();
  tick.onmessage = () => {
    if (++n % REFRESH === 0) void invoke<Subnet[]>('networks').then((list) => { networks = list; });
    if (n % (REFRESH * 12) === 0) void invoke<string>('wifi_name').then((x) => { known.wifi = x; });
    const now = performance.now(); for (const c of clocks) if (now >= c.at - 50) { c.at = now + c.every; c.run(); }
  };
  await invoke('clock', { tick });
}

/** Android may end an app that is out of sight without a word, and a socket stays with the Wi-Fi it was opened on. */
function phoneLife(engine: Engine) {
  document.addEventListener('visibilitychange', () => { if (document.hidden) void engine.store.flush(); });
  addEventListener('bulbhouse:network', () => { [...losing].forEach((lose) => lose()); void invoke<Subnet[]>('networks').then((list) => { networks = list; }); });
}

export async function startNative(): Promise<Engine> {
  await invoke('begin');
  const [saved, wifi, autostart] = await Promise.all([invoke<{ name: string; text: string | null; previous: string | null; earlier: string | null }>('data_read'), invoke<string>('wifi_name'), invoke<boolean>('autostart', { on: null }).catch(() => null), invoke<Subnet[]>('networks').then((list) => { networks = list; })]);
  // decided before the engine starts, so that nothing can be written over a file that might still be rescued
  const fine = (t: string | null) => { try { return !!t && typeof JSON.parse(t) === 'object'; } catch { return false; } }; let text = saved.text;
  if (fine(text)) void invoke('data_good').catch(() => {});
  else if (text !== null) { const aside = await invoke<string>('data_set_aside'); text = fine(saved.previous) ? saved.previous : null; complain(text ? 'Your saved lights were damaged, so Bulbhouse went back to how they were when it last started.' : `Your saved lights could not be read. The file was moved to ${aside}.`); }
  const files: Files = { name: saved.name, read: () => text ?? undefined, write: (t) => invoke('data_write', { text: t }), setAside: () => 'nowhere' }; // never needed: see above
  const known = { wifi, autostart };
  const engine = createEngine({
    system, files, trouble: complain,
    about: () => ({ version: pkg.version, ...known }),
    extra: {
      'PUT /api/autostart': async (c) => { known.autostart = await invoke<boolean>('autostart', { on: object(c.body).on === true }); return engine.info(); },
    },
  });
  // the first start brings over lights from WiZ Control
  if (saved.earlier) {
    try { const n = engine.store.import(saved.earlier); if (n) setTimeout(() => say(`Imported ${n} ${n === 1 ? 'light' : 'lights'} from WiZ Control`), 400); }
    catch { complain('Could not read your earlier WiZ Control file; started fresh.'); }
  }
  await startClock(known); engine.start();
  if (isPhone) phoneLife(engine);
  await listen('leave', async () => { void invoke('leaving').catch(() => {}); await engine.close(); await invoke('quit'); }); // what couldn't be saved, Rust has noted
  return engine;
}
