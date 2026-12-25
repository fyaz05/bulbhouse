import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { connect, createServer, type AddressInfo } from 'node:net';
import { test } from 'node:test';
import { CMD, ecb, frameEnd, pack, proof, readShout, sessionKey, textOf, unpack, type Version } from '../brands/tuya-frames.ts';
import { createTuya, fromPoints, listen, toPoints } from '../brands/tuya.ts';
import type { Saved } from '../store.ts';
import type { Heard, System } from '../system.ts';

const KEY = '0123456789abcdef', device = (version: Version, key = KEY) => ({ key: 'tuya:dev', driver: 'tuya', id: 'dev', name: 'x', room: '', kind: 'bulb', ip: '127.0.0.1', tuya: { key, version } }) as Saved;

const no = () => { throw new Error('not in this test'); };
/** Real connections, to this computer only. */
const system: System = {
  udp: no, http: no, networks: () => [], every: no,
  tcp: (host, port, { hear, closed }) => new Promise((yes, fail) => {
    const s = connect({ host, port }); s.on('error', fail); s.on('data', hear); s.on('close', closed);
    s.on('connect', () => yes({ send: (data) => { s.write(data); }, close: () => { s.destroy(); } }));
  }),
};
/** A Tuya light on this computer, for one version of the protocol. */
async function light(version: Version) {
  const real = Buffer.from(KEY), points: Record<string, unknown> = { 20: true, 21: 'white', 22: 505, 23: 500 }, bodies: Record<string, unknown>[] = [];
  const server = createServer((s) => {
    let rest: Buffer = Buffer.alloc(0), session: Uint8Array = real, theirs: Uint8Array; const ours = randomBytes(16);
    s.on('error', () => {});
    s.on('data', (chunk: Buffer) => {
      rest = Buffer.concat([rest, chunk]);
      for (let end = rest.length ? frameEnd(rest) : 0; end; end = rest.length ? frameEnd(rest) : 0) {
        const frame = rest.subarray(0, end); rest = rest.subarray(end); let m; try { m = unpack(version, frame, session); } catch { s.destroy(); return; }
        if (m.cmd === CMD.START) { theirs = m.body; s.write(pack(version, 1, CMD.REPLY, Buffer.concat([ours, proof(theirs, real)]), real)); continue; }
        if (m.cmd === CMD.FINISH) { assert.deepEqual(m.body, proof(ours, real)); session = sessionKey(version, theirs, ours, real); continue; }
        const b = JSON.parse(textOf(m.body)) as { dps?: object; data?: { dps?: object } }; bodies.push(b as never); Object.assign(points, b.dps ?? b.data?.dps);
        const reply = pack(version, 2, m.cmd, Buffer.from(JSON.stringify({ dps: points })), session); s.write(reply.subarray(0, 21)); setTimeout(() => s.write(reply.subarray(21)), 5); // in two pieces, as networks do
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); return { points, bodies, port: (server.address() as AddressInfo).port, close: () => server.close() };
}
for (const version of ['3.3', '3.4', '3.5'] as const) test(`version ${version}: reads, changes and notices a wrong key`, async () => {
  const l = await light(version), tuya = createTuya({ system, port: l.port });
  try {
    assert.deepEqual(await tuya.read(device(version)), { on: true, mode: 'white', brightness: 51, temp: 4350 });
    await tuya.write(device(version), { state: false }, null); assert.equal(l.points[20], false); assert.equal(version === '3.3' ? 'dps' in l.bodies[1]! : l.bodies[1]!.protocol, version === '3.3' ? true : 5);
    await assert.rejects(tuya.read(device(version, 'ffffffffffffffff')), /accept its key|hung up/);
  } finally { l.close(); }
});
test('messages are byte for byte what they always were', () => {
  const key = Buffer.from(KEY), body = Buffer.from('{"dps":{"20":true}}'), ours = Uint8Array.from({ length: 16 }, (_, i) => i), theirs = Uint8Array.from({ length: 16 }, (_, i) => 200 + i * 3), hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
  assert.equal(hex(pack('3.3', 7, CMD.CONTROL, body, key)), '000055aa000000070000000700000037332e330000000000000000000000006c43740537c46421392c83bfa222a5ee31836d84bd28cb4b20619eb84882ca2a9cdfef870000aa55');
  assert.equal(hex(pack('3.3', 7, CMD.QUERY, body, key)), '000055aa000000070000000a000000286c43740537c46421392c83bfa222a5ee31836d84bd28cb4b20619eb84882ca2a2af5c3360000aa55');
  assert.equal(hex(pack('3.4', 7, CMD.CONTROL_NEW, body, key)), '000055aa000000070000000d000000544490b05d74be9368c24a038cbaeded8e7dafb7b4370dab264878a7dbed69289164215f365b0dad6b2ac8fab15b1d40bdb09e8c4db15e2c437608fe616eebc87eaa90e019cdaefe768a38b8831e9312e80000aa55');
  assert.equal(hex(sessionKey('3.4', ours, theirs, key)), 'ecd1d61705d576316f47949654fa27bf'); assert.equal(hex(sessionKey('3.5', ours, theirs, key)), '35f508cfcea6e7ec00ccebf820794cd7');
  const old = Buffer.from('000066990000000000070000000d0000003e6079e36b05d01f540f52abf80aa21468abb6af3269f76a12e753f8045822df8bf26c4188ff63ccde74e958ef192f8d43dd3e50b6073eebb1b708af1054ae00009966', 'hex'), m = unpack('3.5', old, key);
  assert.deepEqual([m.cmd, textOf(m.body)], [CMD.CONTROL_NEW, body.toString()]);
  old[40]! ^= 1; assert.throws(() => unpack('3.5', old, key));
});
test('tells a light that is off from one that hangs up or stays silent', async (t) => {
  const l = await light('3.3'); l.close(); await assert.rejects(createTuya({ system, port: l.port }).read(device('3.3')), { message: '127.0.0.1 can’t be reached', status: 504 });
  const rude: System = { ...system, tcp: async (_ip, _port, { closed }) => { setTimeout(closed, 5); return { send() {}, close() {} }; } };
  await assert.rejects(createTuya({ system: rude }).read(device('3.3')), { message: 'The light hung up', status: 502 }); await assert.rejects(createTuya({ system: rude }).read(device('3.4')), { message: /accept its key/, status: 502 });
  t.mock.timers.enable({ apis: ['setTimeout'] }); let closed = 0, connected = () => {};
  const silent: System = { ...system, tcp: () => new Promise((yes) => { connected = () => yes({ send() {}, close: () => { closed++; } }); }) }, asked = assert.rejects(createTuya({ system: silent }).read(device('3.3')), { message: 'No answer from 127.0.0.1', status: 504 });
  t.mock.timers.tick(4000); await asked; connected(); await Promise.resolve(); await Promise.resolve(); assert.equal(closed, 1, 'a connection that comes too late is closed');
});
test('listens on both ports, and does without one that is taken', async () => {
  let closed = 0; const shout = pack('3.5', 1, 19, Buffer.from(JSON.stringify({ gwId: 'abc', version: '3.4' })), createHash('md5').update('yGAdlopoPVldABfn').digest());
  const udp = async ({ port, shared, hear }: { port?: number; shared?: boolean; hear: Heard }) => { assert.equal(shared, true); if (port === 6666) throw new Error('taken'); assert.equal(port, 6667); setTimeout(() => { hear(randomBytes(60), '10.0.0.8'); hear(shout, '10.0.0.9'); }, 1); return { send: async () => {}, close: () => { closed++; } }; };
  assert.deepEqual(await listen({ ...system, udp }, 40), [{ id: 'abc', ip: '10.0.0.9', version: '3.4' }]); await Promise.resolve(); assert.equal(closed, 1);
});
test('colours: whole numbers, and dimming a colour keeps it', () => {
  const bulb = { kind: 'bulb' } as const, orange = toPoints(bulb, { state: true, r: 255, g: 107, b: 23 }, null); assert.match(orange[24] as string, /^[0-9a-f]{12}$/); assert.equal(orange[21], 'colour');
  const now = fromPoints(bulb, orange); assert.equal(now.mode, 'color'); assert.ok(Math.abs(now.r! - 255) < 3 && Math.abs(now.g! - 107) < 3 && Math.abs(now.b! - 23) < 3, JSON.stringify(now));
  const dimmed = fromPoints(bulb, toPoints(bulb, { dimming: 40 }, now)); assert.deepEqual([dimmed.mode, dimmed.brightness], ['color', 40]);
  for (const b of [1, 37, 100]) assert.equal(fromPoints(bulb, toPoints(bulb, { dimming: b, temp: 3000 }, now)).brightness, b); assert.deepEqual(toPoints({ kind: 'plug' }, { state: false }, null), { 1: false });
});
test('hears devices announce themselves, and shrugs at noise', () => {
  const shout = JSON.stringify({ gwId: 'abc', version: '3.3' }), key = createHash('md5').update('yGAdlopoPVldABfn').digest(), wrap = (b: Uint8Array) => Buffer.concat([Buffer.from('000055aa', 'hex'), Buffer.alloc(16), b, Buffer.alloc(8)]);
  assert.equal(readShout(wrap(Buffer.from(shout)))?.gwId, 'abc'); assert.equal(readShout(wrap(ecb(Buffer.from(shout), key)))?.gwId, 'abc'); assert.equal(readShout(pack('3.5', 1, 19, Buffer.from(shout), key))?.gwId, 'abc'); assert.equal(readShout(randomBytes(60)), undefined); assert.equal(readShout(Buffer.alloc(3)), undefined);
});
