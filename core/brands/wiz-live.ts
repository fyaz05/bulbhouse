import { subnetOf } from '../network.ts';
import { macOf, randomHex } from '../store.ts';
import type { System, UdpSocket } from '../system.ts';
import type { Pilot, Udp } from './wiz-udp.ts';

const RENEW = 15_000; // updates have been seen to stop as early as 21 seconds after registering
const FRESH = 8_000;  // one missed heartbeat: go back to asking until updates resume
const REOPEN = 60_000;

/**
 * Live updates. A registered bulb sends its state to port 38900 on every change and about every five
 * seconds. If the port is taken or the updates stop, `latest` is undefined and callers ask instead.
 */
export function createLive(system: System, udp: Udp, known: (mac: string) => boolean, heard: (mac: string, ip: string, pilot?: Pilot) => void, port = 38900) {
  const seen = new Map<string, { ip: string; pilot: Pilot; at: number }>(), asked = new Map<string, number>(), us = `02${randomHex(5)}`; // a made-up address: it only has to stay the same
  let socket: UdpSocket | undefined, opening = false, reopenAt = -Infinity;

  const giveUp = () => { close(); reopenAt = performance.now() + REOPEN; };
  function open() {
    if (socket || opening || performance.now() < reopenAt) return; opening = true;
    system.udp({ port, hear, lost: giveUp }).then((s) => { socket = s; }, giveUp).finally(() => { opening = false; });
  }
  function hear(message: Uint8Array, ip: string) {
    let m: { method?: string; params?: Pilot }; try { m = JSON.parse(new TextDecoder().decode(message)) as typeof m; } catch { return; }
    const mac = macOf(m?.params?.mac); if (!known(mac) || !subnetOf(ip, system.networks())) return;
    if (m.method === 'syncPilot' && typeof m.params?.state === 'boolean') { seen.set(mac, { ip, pilot: m.params, at: performance.now() }); heard(mac, ip, m.params); }
    else if (m.method === 'firstBeat') heard(mac, ip); // it has just been given power
  }
  function close() { socket?.close(); socket = undefined; asked.clear(); seen.clear(); }
  return {
    close,
    latest(mac: string, ip: string) { const e = seen.get(mac); return e && e.ip === ip && performance.now() - e.at < FRESH ? e.pilot : undefined; },
    /** What was heard before a change may be out of date. */
    forget: (mac: string) => { seen.delete(mac); },
    /** Ask a bulb to keep us posted, unless it was asked a moment ago. */
    follow(ip: string) {
      open(); const net = socket ? subnetOf(ip, system.networks()) : undefined;
      if (!net || performance.now() - (asked.get(ip) ?? -Infinity) < RENEW) return;
      asked.set(ip, performance.now());
      udp.ask(ip, 'registration', { phoneIp: net.ip, register: true, phoneMac: us }, { sign: false }).catch(() => asked.delete(ip));
    },
  };
}
