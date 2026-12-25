import { ecb as aesEcb, gcm } from '@noble/ciphers/aes.js';
import { concatBytes, equalBytes } from '@noble/ciphers/utils.js';
import { hmac as sign } from '@noble/hashes/hmac.js';
import { md5 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';

/*
 * How Tuya devices wrap their messages. Version 3.3 encrypts with the device's own key and adds a
 * checksum; 3.4 agrees on a new key for each visit and signs; 3.5 does the same with AES-GCM.
 */
export type Version = '3.3' | '3.4' | '3.5';
export const CMD = { START: 3, REPLY: 4, FINISH: 5, CONTROL: 7, STATUS: 8, QUERY: 10, CONTROL_NEW: 13, QUERY_NEW: 16 } as const;
const OLD = 0x000055aa, OLD_END = 0x0000aa55, NEW = 0x00006699, NEW_END = 0x00009966, NO_HEADER = new Set<number>([CMD.START, CMD.REPLY, CMD.FINISH, CMD.QUERY, CMD.QUERY_NEW]);
export const bytesOf = (s: string): Uint8Array => new TextEncoder().encode(s), textOf = (b: Uint8Array) => new TextDecoder().decode(b);
export const randomBytes = (n: number): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(n));
const DISCOVERY_KEY: Uint8Array = md5(bytesOf('yGAdlopoPVldABfn')); // the same for every device; it hides nothing

const u32 = (...n: number[]) => { const b = new Uint8Array(n.length * 4), view = new DataView(b.buffer); n.forEach((v, i) => view.setUint32(i * 4, v)); return b; };
const readU32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at);
function crc32(b: Uint8Array) { let c = -1; for (const v of b) { c ^= v; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c; }
export function ecb(data: Uint8Array, key: Uint8Array, pad = true) { return aesEcb(key, { disablePadding: !pad }).encrypt(data); }
function unEcb(data: Uint8Array, key: Uint8Array) { return aesEcb(key).decrypt(data); }
const hmac = (data: Uint8Array, key: Uint8Array) => sign(sha256, key, data);

/** Where the first whole message in a buffer ends, or 0 if more is still on its way. */
export function frameEnd(b: Uint8Array): number {
  if (b.length < 18) return 0;
  const start = readU32(b, 0); if (start !== OLD && start !== NEW) throw new Error('This doesn’t look like a Tuya device');
  const end = start === OLD ? 16 + readU32(b, 12) : 22 + readU32(b, 14);
  if (end > 65_536) throw new Error('The device sent something unreadable');
  return b.length >= end ? end : 0;
}
export function pack(version: Version, seq: number, cmd: number, body: Uint8Array, key: Uint8Array): Uint8Array {
  const plain = version !== '3.3' && !NO_HEADER.has(cmd) ? concatBytes(bytesOf(version), new Uint8Array(12), body) : body;
  if (version === '3.5') {
    const iv = randomBytes(12), head = concatBytes(new Uint8Array(2), u32(seq, cmd, plain.length + 28));
    return concatBytes(u32(NEW), head, iv, gcm(key, iv, head).encrypt(plain), u32(NEW_END)); // the tag comes last in what gcm makes
  }
  const sealed = ecb(plain, key), payload = version === '3.3' && cmd === CMD.CONTROL ? concatBytes(bytesOf('3.3'), new Uint8Array(12), sealed) : sealed;
  const front = concatBytes(u32(OLD, seq, cmd, payload.length + (version === '3.4' ? 36 : 8)), payload);
  return concatBytes(front, version === '3.4' ? hmac(front, key) : u32(crc32(front)), u32(OLD_END));
}
const withoutVersion = (b: Uint8Array) => (/^3\.\d$/.test(textOf(b.subarray(0, 3))) ? b.subarray(15) : b);
/** Opens a message. Fails if it was made with another key. */
export function unpack(version: Version, b: Uint8Array, key: Uint8Array): { cmd: number; body: Uint8Array } {
  if (readU32(b, 0) === NEW) {
    const end = 18 + readU32(b, 14), plain = gcm(key, b.subarray(18, 30), b.subarray(4, 18)).decrypt(b.subarray(30, end));
    return { cmd: readU32(b, 10), body: withoutVersion(plain.length >= 4 && readU32(plain, 0) < 256 ? plain.subarray(4) : plain) }; // devices put a result code first
  }
  const end = 16 + readU32(b, 12) - (version === '3.4' ? 36 : 8), start = end >= 20 && readU32(b, 16) < 256 ? 20 : 16;
  if (version === '3.4' && !equalBytes(hmac(b.subarray(0, end), key), b.subarray(end, end + 32))) throw new Error('The key doesn’t fit');
  const sealed = b.subarray(start, end); if (!sealed.length) return { cmd: readU32(b, 8), body: sealed };
  return { cmd: readU32(b, 8), body: withoutVersion(unEcb(version === '3.3' ? withoutVersion(sealed) : sealed, key)) };
}
/** The key for one visit, made from both sides' random numbers. */
export function sessionKey(version: Version, ours: Uint8Array, theirs: Uint8Array, key: Uint8Array) {
  const both = ours.map((v, i) => v ^ theirs[i]!); if (version === '3.4') return ecb(both, key, false);
  return gcm(key, ours.subarray(0, 12)).encrypt(both).subarray(0, 16); // without the tag
}
export const proof = hmac;

/** What a device shouts on the network every few seconds: who it is and which version it speaks. */
export function readShout(b: Uint8Array): { gwId?: string; ip?: string; version?: string } | undefined {
  const attempt = <T>(f: () => T) => { try { return f(); } catch { return undefined; } }, json = (x: Uint8Array) => JSON.parse(textOf(x)) as { gwId?: string };
  if (b.length < 28) return undefined;
  if (readU32(b, 0) === NEW) return attempt(() => json(unpack('3.5', b, DISCOVERY_KEY).body));
  const body = b.subarray(20, -8); return attempt(() => json(body)) ?? attempt(() => json(unEcb(body, DISCOVERY_KEY)));
}
