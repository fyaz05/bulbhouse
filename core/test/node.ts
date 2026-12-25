import { createSocket } from 'node:dgram';
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, resolve } from 'node:path';
import type { Files, System } from '../system.ts';

/* Node's version of what the engine needs, for tests. */
const VIRTUAL = /^(utun|tun|tap|ppp|wg|ipsec|zt|tailscale|docker|br-|veth|vEthernet|vmnet|vboxnet)/i;

export const system: System = {
  udp: ({ port = 0, shared = false, hear, lost }) => new Promise((yes, no) => {
    const s = createSocket({ type: 'udp4', reuseAddr: shared }); let open = false;
    s.on('message', (data, from) => hear(data, from.address));
    s.on('error', (e) => { try { s.close(); } catch { /* it never opened */ } if (open) lost?.(); else no(e); });
    s.bind(port, () => {
      open = true; s.setBroadcast(true); s.unref();
      yes({ send: (data, to, ip) => new Promise((sent, failed) => { s.send(data, to, ip, (e) => { if (e) failed(e); else sent(); }); }), close: () => { try { s.close(); } catch { /* closed already */ } } });
    });
  }),
  tcp: (host, port, { hear, closed }) => new Promise((yes, no) => {
    const s = connect({ host, port }); s.setTimeout(10_000, () => s.destroy());
    s.on('error', no); s.on('data', hear); s.on('close', closed);
    s.on('connect', () => yes({ send: (data) => { s.write(data); }, close: () => { s.destroy(); } }));
  }),
  async http(url, { method = 'GET', body, timeout = 4000 } = {}) { return (await fetch(url, { method, body, signal: AbortSignal.timeout(timeout), redirect: 'error' })).text(); },
  networks: () => Object.entries(networkInterfaces()).filter(([name]) => !VIRTUAL.test(name)).flatMap(([, list]) => list ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map(({ address, netmask }) => ({ ip: address, netmask })),
  every(ms, run) { const t = setInterval(run, ms); t.unref(); return () => clearInterval(t); },
};

export function fileAt(path: string): Files {
  const file = resolve(path);
  return {
    name: file,
    read: () => (existsSync(file) ? readFileSync(file, 'utf8') : undefined),
    async write(text) {
      const draft = `${file}.${process.pid}.tmp`; await mkdir(dirname(file), { recursive: true }); await writeFile(draft, text, { flush: true });
      for (let i = 0; ; i++) {
        try { await rename(draft, file); return; } catch (e) {
          // Windows refuses while another program is reading the file (a virus scanner, a backup)
          if (i === 20 || !['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '')) { await rm(draft, { force: true }); throw e; }
          await new Promise((r) => setTimeout(r, 10 + i * 10));
        }
      }
    },
    setAside() { const aside = `${file}.damaged-${Date.now()}`; renameSync(file, aside); return aside; },
  };
}
