import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mock, test } from 'node:test';
import { createHistory } from '../history.ts';
import { placesToLook, subnetOf } from '../network.ts';
import { createStore } from '../store.ts';
import { fileAt } from './node.ts';
import { folder } from './pretend.ts';

test('many changes, one write; no change, no write', async () => {
  const f = folder(), s = createStore(fileAt(f.file)); s.add([{ driver: 'wiz', id: 'a', ip: '10.0.0.2' }]); s.update('wiz:a', { room: 'Desk' }); await s.flush();
  const saved = () => JSON.parse(readFileSync(f.file, 'utf8')); assert.equal(saved().devices['wiz:a'].room, 'Desk'); const { mtimeMs } = fs.statSync(f.file);
  s.add([{ driver: 'wiz', id: 'a', ip: '10.0.0.2' }]); s.update('wiz:a', { room: 'Desk' }); await s.flush(); assert.equal(fs.statSync(f.file).mtimeMs, mtimeMs);
  s.update('wiz:a', { name: 'Lamp' }); s.add([{ driver: 'wiz', id: 'a', ip: '10.0.0.9', name: 'Other' }]); assert.deepEqual([s.device('wiz:a')?.name, s.device('wiz:a')?.ip], ['Lamp', '10.0.0.9'], 'chosen names stay'); assert.equal(s.device('__proto__'), undefined);
  await s.flush(); assert.deepEqual(readdirSync(f.dir), ['bulbs.json']); assert.equal(createStore(fileAt(f.file)).device('wiz:a')?.name, 'Lamp'); f.remove();
});
test('a removed light comes back with everything, but not for ever', async (t) => {
  const f = folder(), s = createStore(fileAt(f.file)), tuya = { key: 'sixteencharacter', version: '3.4' }; s.add([{ driver: 'wiz', id: 'a' }, { driver: 'tuya', id: 'b', ip: '10.0.0.2', name: 'Desk', room: 'Study', tuya }, { driver: 'wiz', id: 'c' }]);
  t.mock.timers.enable({ apis: ['Date'] }); s.put({ fades: { 'tuya:b': { kind: 'sleep', start: 0, end: 60e3, from: 50, to: 1 } } }); const was = structuredClone(s.data); s.forget('tuya:b'); s.forget('nobody'); assert.equal(s.data.fades['tuya:b'], undefined); await s.flush(); assert.ok(!readFileSync(f.file, 'utf8').includes(tuya.key), 'only in memory');
  assert.equal(s.bringBack(['tuya:b'])[0]!.tuya!.key, tuya.key); assert.deepEqual(s.data, was); assert.deepEqual(Object.keys(s.data.devices), ['wiz:a', 'tuya:b', 'wiz:c']); assert.deepEqual(s.bringBack(['tuya:b']), [], 'only once');
  s.forget('tuya:b'); s.add([{ driver: 'tuya', id: 'b', ip: '10.0.0.9' }]); assert.deepEqual([s.bringBack(['tuya:b'])[0]!.ip, s.device('tuya:b')!.name], ['10.0.0.9', 'Desk'], 'found again meanwhile'); s.forget('tuya:b'); t.mock.timers.tick(3601e3); assert.deepEqual(s.bringBack(['tuya:b']), []); s.forget('wiz:a'); s.reset(); assert.deepEqual(s.bringBack(['wiz:a']), [], 'starting over forgets them too'); await s.flush(); f.remove();
});
test('waits while another program holds the file', async () => {
  const f = folder(), s = createStore(fileAt(f.file)), real = fs.promises.rename; let busy = 3;
  const m = mock.method(fs.promises, 'rename', async (a: string, b: string) => { if (busy-- > 0) throw Object.assign(new Error('busy'), { code: 'EPERM' }); return real(a, b); }); fs.promises.rename; (await import('node:module')).syncBuiltinESMExports();
  s.add([{ driver: 'wiz', id: 'a' }]); await s.flush(); m.mock.restore(); (await import('node:module')).syncBuiltinESMExports(); assert.ok(busy < 0); assert.ok(createStore(fileAt(f.file)).device('wiz:a')); assert.deepEqual(readdirSync(f.dir), ['bulbs.json']); f.remove();
});
test('a damaged file is put aside, not lost', () => { const f = folder(), quiet = mock.method(console, 'error', () => {}); writeFileSync(f.file, '{"devices": tru'); assert.equal(createStore(fileAt(f.file)).devices().length, 0); quiet.mock.restore(); assert.match(readdirSync(f.dir)[0]!, /damaged/); f.remove(); });
test('brings over data from WiZ Control, once, and leaves the old file alone', async () => {
  const f = folder(), old = join(f.dir, 'old.json'), text = JSON.stringify({ bulbs: { aabbccddeeff: { mac: 'aabbccddeeff', name: 'Desk', ip: '10.0.0.9' } }, devices: { 'wiz:11': { driver: 'wiz', id: '11', state: { on: true } } }, timers: [{ id: '1' }], profile: null }); writeFileSync(old, text);
  const s = createStore(fileAt(f.file)); assert.equal(s.import(readFileSync(old, 'utf8')), 2); assert.equal(s.device('wiz:aabbccddeeff')?.name, 'Desk'); assert.ok(s.device('wiz:11')?.name); assert.equal(s.data.timers.length, 1); assert.equal(readFileSync(old, 'utf8'), text); assert.throws(() => s.import(readFileSync(old, 'utf8')), /saved already/); await s.flush(); f.remove();
});
test('only searches the network the bulbs are on', () => {
  const nets = [{ ip: '192.168.137.1', netmask: '255.255.255.0' }, { ip: '10.0.0.5', netmask: '255.255.255.0' }];
  const near = placesToLook(['192.168.137.3'], nets); assert.ok(near.length === 255 && near.every((ip) => ip.startsWith('192.168.137.')) && near.includes('192.168.137.255') && !near.includes('192.168.137.0')); assert.ok(placesToLook([], nets).includes('10.0.0.1'), 'the first search covers every network'); assert.equal(subnetOf('192.168.1.9', nets), undefined); assert.equal(placesToLook([], [{ ip: '10.1.2.3', netmask: '255.255.0.0' }]).length, 2, 'a big network only gets a broadcast'); assert.deepEqual(placesToLook(['127.0.0.1'], nets), ['127.0.0.1']);
});
test('history keeps real changes from the last day', () => {
  let now = 0; const h = createHistory(() => now), on = (brightness: number) => ({ on: true, brightness, mode: 'white' as const });
  h.note('x', on(50)); now = 1; h.note('x', on(50)); now = 2; h.note('x', on(80)); assert.deepEqual(h.all().x!.map((e) => [e.t, e.brightness]), [[0, 50], [2, 80]]); now = 25 * 3600e3; h.note('x', on(10)); assert.deepEqual(h.all().x!.map((e) => e.t), [2, now]);
});
test('a failed save is tried again, and people hear about it', async () => {
  let left = 3, text = ''; const said: string[] = [], s = createStore({ name: 'x', read: () => undefined, write: async (t) => { if (left-- > 0) throw new Error('disk full'); text = t; }, setAside: () => '' }, (t) => said.push(t));
  s.add([{ driver: 'wiz', id: 'a' }]); for (let i = 0; i < 60 && !text; i++) await new Promise((r) => setTimeout(r, 100)); assert.match(text, /wiz:a/); assert.equal(said.length, 1); assert.match(said[0]!, /disk full/);
});
test('quitting waits until a save has really worked', async () => {
  let left = 2, text = ''; const make = (write: (t: string) => Promise<void>) => { const s = createStore({ name: 'x', read: () => undefined, write, setAside: () => '' }, () => {}); s.add([{ driver: 'wiz', id: 'a' }]); return s; };
  assert.equal(await make(async (t) => { if (left-- > 0) throw new Error('busy'); text = t; }).settle(5000), true); assert.match(text, /wiz:a/);
  let open = false; const stuck = make(async () => { if (!open) throw new Error('disk full'); }), t0 = Date.now(); assert.equal(await stuck.settle(500), false, 'but not for ever'); assert.ok(Date.now() - t0 < 2000); open = true; assert.equal(await stuck.settle(500), true);
});
