import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromHueSat, toHueSat } from '../brands/brand.ts';
import { createHue, describe, findBridges, lightsOf, pair, toHue } from '../brands/hue.ts';
import type { Saved } from '../store.ts';
import type { System } from '../system.ts';

const LAMP = { name: 'Desk', type: 'Extended color light', state: { on: true, bri: 127, ct: 370, hue: 0, sat: 0, colormode: 'ct', reachable: true } }, LOOKUP = 'https://discovery.meethue.com/';
/** A home with Hue Bridges in it: what each web address answers, and who answers a search. */
function home(answers: Record<string, unknown>, near: string[] = []) {
  const asked: { url: string; method: string; body?: unknown }[] = [], sent: string[] = [], no = () => { throw new Error('not in this test'); };
  const system: System = {
    tcp: no, networks: () => [], every: no,
    udp: async ({ port, hear }) => { assert.equal(port, undefined); return { close() {}, async send(data, to, ip) { sent.push(`${ip}:${to}`); assert.match(String(data), /^M-SEARCH/); hear(new TextEncoder().encode('HTTP/1.1 200 OK\r\nSERVER: a TV'), '10.0.0.7'); for (const n of near) hear(new TextEncoder().encode('HTTP/1.1 200 OK\r\nhue-bridgeid: 1'), n); } }; },
    async http(url, { method = 'GET', body } = {}) { asked.push({ url, method, ...(body ? { body: JSON.parse(body) } : {}) }); if (!(url in answers)) throw new Error('silent'); const a = answers[url]; return typeof a === 'string' ? a : JSON.stringify(a); },
  };
  return { system, asked, sent };
}
const saved = { key: 'hue:aa:1', driver: 'hue', id: 'aa:1', name: 'Desk', room: '', kind: 'bulb', ip: '10.0.0.2', hue: { ip: '10.0.0.2', username: 'me', lightId: '1' } } as Saved;

test('changes and states survive the trip to Hue and back', () => {
  const s = describe({ state: { ...toHue({ state: true, dimming: 40, r: 255, g: 107, b: 23 }), colormode: 'hs' } }); assert.deepEqual([s.on, s.mode, s.brightness], [true, 'color', 40]); assert.ok(Math.abs(s.g! - 107) < 3 && Math.abs(s.b! - 23) < 3);
  assert.deepEqual(toHue({ state: false, dimming: 30 }), { on: false }); assert.deepEqual(toHue({ temp: 2700 }), { on: true, ct: 370 }); assert.equal(describe({ state: { on: true, bri: 254, ct: 370, colormode: 'ct' } }).temp, 2703); assert.deepEqual(describe({ state: { on: true } }, true), { on: true, mode: 'plug' });
  for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]] as [number, number, number][]) assert.deepEqual(fromHueSat(...toHueSat(...c)), c);
  const xyRed = describe({ state: { on: true, bri: 200, xy: [0.6915, 0.3083], colormode: 'xy' } }); assert.equal(xyRed.mode, 'color'); assert.ok(xyRed.r! > 220 && xyRed.g! < 60 && xyRed.b! < 60, JSON.stringify(xyRed));
  const xyBlue = describe({ state: { on: true, bri: 200, xy: [0.1532, 0.0475], colormode: 'xy' } }); assert.ok(xyBlue.b! > 220 && xyBlue.r! < 80, JSON.stringify(xyBlue));
  // malformed or out-of-range xy falls back cleanly
  const xyZeroY = describe({ state: { on: true, bri: 200, xy: [0.3, 0], colormode: 'xy' } }); assert.deepEqual([xyZeroY.r, xyZeroY.g, xyZeroY.b], [255, 255, 255]);
  const xyBadSum = describe({ state: { on: true, bri: 200, xy: [0.8, 0.5], colormode: 'xy' } }); assert.deepEqual([xyBadSum.r, xyBadSum.g, xyBadSum.b], [255, 255, 255]);
  const xyNaN = describe({ state: { on: true, bri: 200, xy: [Number.NaN, 0.3], hue: 0, sat: 254, colormode: 'xy' } }); assert.deepEqual([xyNaN.mode, xyNaN.r, xyNaN.g, xyNaN.b], ['color', 255, 0, 0]);
});
test('only pairs with something at home', () => assert.rejects(pair(home({}).system, '8.8.8.8'), /address like/));
test('pairs once the button is pressed, and says what went wrong', async () => {
  const at = 'http://10.0.0.2/api', h = home({ [at]: [{ success: { username: 'me' } }], [`${at}/0/config`]: { bridgeid: 'AA' } });
  assert.deepEqual(await pair(h.system, '10.0.0.2'), { ip: '10.0.0.2', username: 'me', id: 'aa' }); assert.deepEqual(h.asked[0], { url: at, method: 'POST', body: { devicetype: 'bulbhouse#bridge' } });
  const fails = (answers: Record<string, unknown>, message: RegExp, status: number) => assert.rejects(pair(home(answers).system, '10.0.0.2'), { message, status });
  await fails({ [at]: [{ error: { type: 101, description: 'link button not pressed' } }] }, /Press the round button/, 409); await fails({ [at]: [{ error: { type: 7, description: 'bad value' } }] }, /says: bad value/, 502);
  await fails({ [at]: '<html>' }, /isn’t a Hue Bridge/, 502); await fails({ [at]: [] }, /didn’t agree/, 502); await fails({}, /isn’t answering/, 504);
});
test('lists, reads and changes lights', async () => {
  const at = 'http://10.0.0.2/api/me/lights', h = home({ [at]: { 1: LAMP, 2: { name: 'Fan', type: 'On/Off plug-in unit', state: { on: false } } }, [`${at}/1`]: LAMP, [`${at}/1/state`]: [{ success: {} }], [`${at}/2`]: { state: { on: true, reachable: false } } }), hue = createHue(h.system);
  const [lamp, plug] = await lightsOf(h.system, { id: 'aa', ip: '10.0.0.2', username: 'me' });
  assert.deepEqual(lamp, { driver: 'hue', id: 'aa:1', ip: '10.0.0.2', name: 'Desk', kind: 'bulb', caps: { color: true, tunableWhite: true, dimmable: true, effects: false }, hue: saved.hue }); assert.deepEqual([plug!.kind, plug!.caps!.dimmable], ['plug', false]);
  assert.deepEqual(await hue.read(saved), { on: true, brightness: 50, mode: 'white', temp: 2703 });
  await hue.write(saved, { state: true, dimming: 100 }, null); assert.deepEqual(h.asked.at(-1), { url: `${at}/1/state`, method: 'PUT', body: { on: true, bri: 254 } });
  await assert.rejects(hue.read({ ...saved, hue: { ...saved.hue!, lightId: '2' } }), /Not answering/); await assert.rejects(hue.read({ ...saved, hue: undefined }), /Pair the Hue Bridge again/);
});
test('asks Philips only when no bridge answers here', async () => {
  const near = home({ [LOOKUP]: [{ internalipaddress: '10.0.0.4' }] }, ['10.0.0.3']); assert.deepEqual(await findBridges(near.system, 5), ['10.0.0.3']); assert.deepEqual(near.asked, []); assert.deepEqual(near.sent, ['239.255.255.250:1900']);
  const far = home({ [LOOKUP]: [{ internalipaddress: '10.0.0.4' }, { internalipaddress: '8.8.8.8' }, {}] }); assert.deepEqual(await findBridges(far.system, 5), ['10.0.0.4']);
  assert.deepEqual(await findBridges(home({}).system, 5), []); assert.deepEqual(await findBridges({ ...far.system, udp: () => Promise.reject(new Error('no network')) }, 5), ['10.0.0.4']);
});
test('finds a bridge that moved by its id', async () => {
  const h = home({ 'http://10.0.0.3/api/0/config': { bridgeid: 'BB' }, 'http://10.0.0.4/api/0/config': { bridgeid: 'AA' } }, ['10.0.0.2', '10.0.0.3', '10.0.0.4']);
  assert.deepEqual(await createHue(h.system).find!(saved), { ip: '10.0.0.4', hue: { ...saved.hue, ip: '10.0.0.4' } }); assert.equal(await createHue(h.system).find!({ ...saved, id: 'cc:1' }), undefined);
});
