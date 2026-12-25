import type { Subnet } from './system.ts';

/* Working out which addresses belong together, from the networks this device is on. */
const LOOPBACK: Subnet = { ip: '127.0.0.1', netmask: '255.0.0.0' };
const toNumber = (ip: string) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0), toIp = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
export const isIPv4 = (v: unknown): v is string => typeof v === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(v) && v.split('.').every((p) => Number(p) < 256);
/** Addresses that only exist inside a home or this computer. */
export const isPrivate = (ip: unknown) => isIPv4(ip) && /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);

/** Every address of a network, and the one that reaches all. Only home-sized networks are asked address by address. */
function reach({ ip, netmask }: Subnet): string[] {
  const mask = toNumber(netmask), first = (toNumber(ip) & mask) >>> 0, size = 2 ** 32 - mask;
  return [toIp((first + size - 1) >>> 0), ...(size <= 256 ? Array.from({ length: Math.max(0, size - 2) }, (_, i) => toIp(first + i + 1)) : [])];
}
/** The network an address is on, or undefined if this device isn't on it. */
export function subnetOf(ip: string | undefined, nets: Subnet[]): Subnet | undefined {
  if (!isIPv4(ip)) return undefined; if (ip.startsWith('127.')) return LOOPBACK;
  return nets.find((s) => { const mask = toNumber(s.netmask); return (toNumber(s.ip) & mask) === (toNumber(ip) & mask); });
}
/**
 * Where to look for bulbs. Once one is known and its network is connected, only that network is
 * searched, so devices on other networks this device has joined are left alone.
 */
export function placesToLook(known: string[], nets: Subnet[]): string[] {
  const near = known.filter((ip) => subnetOf(ip, nets)), own = nets.filter((n) => near.some((ip) => subnetOf(ip, nets) === n));
  if (near.length && !own.length) return [...new Set(near)]; // only this computer itself
  return [...new Set([...(own.length ? near : ['255.255.255.255', ...known]), ...(own.length ? own : nets).flatMap(reach)])];
}
