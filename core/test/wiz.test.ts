import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, test } from 'node:test';
import type { Params, Summary } from '../types.ts';
import { createUdp, sign } from '../brands/wiz-udp.ts';
import { createWiz, describe, describeClick, model } from '../brands/wiz.ts';
import { system } from './node.ts';
import type { Saved } from '../store.ts';
import { bulb, freePort, sleep } from './pretend.ts';

const IP = '127.0.0.1', MAC = 'aabbccddeeff', KEY = '00112233445566778899aabbccddeeff', done: (() => void)[] = [];
after(() => done.forEach((f) => f()));

test('a drag ends on the last value, even when a packet is lost', async () => {
  let applied: Params[] = [], drop: ((p: Params) => boolean) | undefined;
  const b = await bulb(async (q) => { if (drop?.(q.params)) { drop = undefined; return undefined; } applied.push(q.params); await sleep(40); return { result: { success: true } }; }), udp = createUdp({ system, port: b.port }); done.push(b.close, udp.close);
  drop = (p) => p.dimming === 20; const lost = udp.set(IP, { dimming: 20 }); await sleep(80); await Promise.all([lost, udp.set(IP, { dimming: 80 })]);
  assert.deepEqual(applied, [{ dimming: 80 }], 'a lost value is not sent again on top of a newer one');
  applied = []; await Promise.all(Array.from({ length: 20 }, (_, i) => udp.set(IP, { dimming: 10 + i }))); assert.deepEqual(applied, [{ dimming: 10 }, { dimming: 29 }]);
  applied = []; await Promise.all([udp.set(IP, { dimming: 40 }), udp.set(IP, { temp: 3000, state: true }), udp.set(IP, { state: false })]); assert.deepEqual(applied, [{ dimming: 40 }, { temp: 3000, state: true }, { state: false }], 'different controls all arrive, in order');
  applied = []; drop = () => true; await udp.set(IP, { dimming: 55 }); assert.deepEqual(applied, [{ dimming: 55 }], 'with nothing newer waiting, it is sent again');
});

test('replies find their own question', async () => {
  const b = await bulb(async (q) => { await sleep(q.method === 'getPilot' ? 60 : 5); return { result: { said: q.method } }; }), udp = createUdp({ system, port: b.port }); done.push(b.close, udp.close);
  const [x, y] = await Promise.all([udp.ask(IP, 'getPilot'), udp.ask(IP, 'getUserConfig')]); assert.deepEqual([x.said, y.said], ['getPilot', 'getUserConfig']);
});

test('newer firmware gets signed changes', async () => {
  assert.equal(sign({ state: true }, KEY, 1790441723).hmac, 'vARMv4JpVsxYabcBovABd25ISBzYT8+71v0CUtpU1sg=', 'the known answer from pywizlight');
  let applied: Params | undefined, key: string | undefined; const right = (p: object) => createHmac('sha256', Buffer.from(KEY, 'hex')).update(JSON.stringify(p)).digest('base64');
  const b = await bulb((q) => { if (!q.hmac) return { env: 'pro', error: { code: -32602, message: 'Invalid params' } }; if (q.hmac !== right(q.params)) return { env: 'pro', error: { code: -32605, message: 'Security error' } }; applied = q.params; return { env: 'pro', result: { success: true } }; });
  const udp = createUdp({ system, port: b.port, key: () => key }); done.push(b.close, udp.close);
  await assert.rejects(udp.set(IP, { state: true }), /refusing local control.*Security/); key = 'ff'.repeat(16); await assert.rejects(udp.set(IP, { state: true }), /rejected the saved signing key/);
  key = KEY; await udp.set(IP, { r: 255, g: 0, b: 0 }); assert.equal(applied?.r, 255);
});

test('live updates are used while they arrive, and never show the past', async () => {
  let polls = 0, registered = 0, dimming = 40; const livePort = await freePort(), pilot = () => ({ mac: MAC, state: true, sceneId: 0, temp: 3000, dimming, rssi: -50 });
  const b = await bulb((q) => {
    if (q.method === 'getPilot') { polls++; return { result: pilot() }; } if (q.method === 'getModelConfig') return { result: { minDimLevel: 1, cctRange: [2200, 2700, 6500, 6500] } }; if (q.method === 'getUserConfig') return { result: { dftDim: 90 } };
    if (q.method === 'setPilot') dimming = q.params.dimming!; if (q.method === 'registration') { registered++; assert.equal(q.params.phoneIp, IP); setTimeout(push, 5); } return { result: { success: true } };
  });
  const push = () => b.push({ method: 'syncPilot', params: pilot() }, livePort), heard: (Summary | undefined)[] = [];
  const wiz = createWiz({ system, port: b.port, livePort, known: (mac) => mac === MAC, heard: (_mac, _ip, s) => heard.push(s) }); done.push(b.close, () => wiz.close());
  const d = { key: `wiz:${MAC}`, driver: 'wiz', id: MAC, name: 'x', room: '', kind: 'bulb', ip: IP, moduleName: 'ESP25_SHRGB_01' } as Saved;
  d.limits = await wiz.learn(d); assert.deepEqual(d.limits, { minDimming: 1, tempMin: 2200, tempMax: 6500, defaultDimming: 90 });
  await wiz.read(d); await sleep(60); await wiz.read(d); await sleep(60); assert.equal(registered, 1); assert.equal(heard[0]?.brightness, 40);
  const before = polls; dimming = 70; push(); await sleep(30); assert.equal((await wiz.read(d)).brightness, 70); assert.equal(polls, before, 'no need to ask');
  await wiz.write(d, { dimming: 3 }, null); assert.equal((await wiz.read(d)).brightness, 3, 'asks again after a change');
  push(); await sleep(30); const real = performance.now.bind(performance); performance.now = () => real() + 9000; const n = polls; try { await wiz.read(d); } finally { performance.now = real; } assert.equal(polls, n + 1, 'updates stopped: asks again');
});

test('finds bulbs, and one that is not a bulb is ignored', async () => {
  const b = await bulb((q) => ({ result: q.method === 'getSystemConfig' ? { mac: 'AABBCCDDEEFF', moduleName: 'ESP01_SHTW_03', fwVersion: '1.2.3' } : { mac: 'aabbccddeeff', state: false } })), wiz = createWiz({ system, port: b.port, known: () => false, heard: () => {} }); done.push(b.close, () => wiz.close());
  assert.deepEqual(await wiz.discover([IP], 150), [{ driver: 'wiz', id: MAC, ip: IP, moduleName: 'ESP01_SHTW_03', fwVersion: '1.2.3', kind: 'bulb' }]);
});

test('a bulb that misses the first questions is asked again', async () => {
  let deaf = 1; const asked: string[] = [], b = await bulb((q) => { asked.push(q.method); return deaf-- > 0 ? undefined : { result: { mac: MAC, ...(q.method === 'getSystemConfig' ? { moduleName: 'ESP25_SHRGB_01' } : { state: true }) } }; }), wiz = createWiz({ system, port: b.port, known: () => false, heard: () => {} }); done.push(b.close, () => wiz.close());
  assert.equal((await wiz.discover([IP], 3600))[0]?.moduleName, 'ESP25_SHRGB_01'); assert.deepEqual(asked, ['getSystemConfig', 'getPilot', 'getSystemConfig'], 'and no more once it has answered');
});
test('a search never holds up the lights', async () => {
  // like Android: a socket that has asked 150 addresses nobody has sends nothing more for a while
  const b = await bulb(() => ({ result: { mac: MAC, state: true } })), real = system.udp, held: number[] = [];
  const phone = { ...system, udp: async (o: Parameters<typeof real>[0]) => { const s = await real(o), n = held.push(0) - 1; return { ...s, send: (data: string | Uint8Array, port: number, ip: string) => (ip === IP ? (held[n]! >= 150 ? new Promise<void>(() => {}) : s.send(data, port, ip)) : (held[n]!++, Promise.resolve())) }; } };
  const wiz = createWiz({ system: { ...phone, networks: () => [{ ip: '10.9.8.7', netmask: '255.255.255.0' }] }, port: b.port, livePort: await freePort(), known: () => false, heard: () => {} }); done.push(b.close, () => wiz.close());
  const d = { key: `wiz:${MAC}`, driver: 'wiz', id: MAC, name: 'x', room: '', kind: 'bulb', ip: IP } as Saved, search = wiz.discover([], 3600);
  for (let i = 0; i < 6; i++) { await sleep(500); assert.equal((await wiz.read(d)).on, true); } await search; assert.ok(held.every((n) => n < 150), `${held}`);
});

test('says what the wall switch does', () => { assert.deepEqual(describeClick({ mode: [0, 0, 0, 0, 0, 0, 2700], opts: { dim: 60 } }), { brightness: 60, temp: 2700 }); assert.deepEqual(describeClick({ mode: [6, 0, 0, 0, 0, 0, 0] }), { scene: 'Cozy' }); assert.deepEqual(describeClick({ mode: [0, 255, 0, 0, 0, 0, 0] }), { colour: true }); assert.equal(describeClick(undefined), null); });
test('reads what bulbs say, whatever they say', () => {
  assert.deepEqual(describe({ state: true, sceneId: 11, dimming: 50 }), { on: true, brightness: 50, mode: 'scene', sceneId: 11, scene: 'Warm White' });
  assert.deepEqual(describe({ state: true, r: '"><img>' as never, g: 0, b: 300 }), { on: true, mode: 'color', r: 0, g: 0, b: 255, c: 0, w: 0 });
  assert.deepEqual(describe({ mac: MAC }), { on: false, mode: 'unknown' }); assert.equal(model('ESP10_SOCKET_06').kind, 'plug'); assert.deepEqual([model('ESP25_SHRGB_01').color, model('ESP01_SHDW_01').tunableWhite], [true, false]);
});
test('a device that talks nonsense spoils nothing', async () => {
  const b = await bulb((q) => ({ result: q.method === 'getSystemConfig' ? { mac: MAC, moduleName: 123, fwVersion: { a: 1 } } : { mac: MAC, state: true, sceneId: 'constructor', speed: {}, temp: 'x' } })), wiz = createWiz({ system, port: b.port, known: () => false, heard: () => {} }); done.push(b.close, () => wiz.close());
  assert.deepEqual(await wiz.discover([IP], 150), [{ driver: 'wiz', id: MAC, ip: IP }]); assert.equal(describe({ state: true, sceneId: 'constructor' as never }).mode, 'unknown');
});
