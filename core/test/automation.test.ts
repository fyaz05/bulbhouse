import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAYLIGHT, daylightAt, nextRun, sunTimes, warmTemp } from '../time.ts';
import type { Action, When } from '../types.ts';
import { awayLit } from '../automation/away.ts';
import { sceneColour } from '../automation/scenes.ts';
import { Problem } from '../errors.ts';
import { A, at, B, EVERY, home, MIN } from './pretend.ts';

const refuses = (f: () => unknown, words: RegExp) => assert.throws(f, (e) => e instanceof Problem && words.test(e.message));
const weekly = (time: string, days = EVERY): When => ({ type: 'weekly', time, days });

test('favourites bring every light back exactly', async () => {
  const w = home(), auto = w.make(), f = await auto.favourites.add({ name: '  Evening ' }); w.lights[A]!.on = false; Object.assign(w.lights[B]!, { brightness: 5, temp: 6500 });
  await auto.applyFavourite(f.id); assert.deepEqual(w.log, [[A, { state: true, dimming: 80, sceneId: 33, speed: 100 }], [B, { state: true, dimming: 60, temp: 3000 }]]);
  await assert.rejects(auto.favourites.add({ name: ' ' }), /name/); w.lights[B]!.brightness = 33;
  assert.equal((await auto.favourites.edit(f.id, { name: 'Late' })).states[B]!.dimming, 60); const e = await auto.favourites.edit(f.id, { current: true }); assert.deepEqual([e.name, e.states[B]!.dimming], ['Late', 33]);
  auto.timers.add({ target: 'all', action: { type: 'favourite', favourite: f.id }, when: weekly('07:00') }); refuses(() => auto.favourites.remove(f.id), /routine uses this look/); await w.done();
});
test('the next run: the right day, and a wake-up light starts early', () => {
  const on: Action = { type: 'on' }, next = (when: When, from: number, action: Action = on) => nextRun({ when, action }, from, null);
  assert.equal(next(weekly('07:00', [1]), at(6)), at(7)); assert.equal(next(weekly('07:00', [1]), at(7)), at(7, 0, 11)); assert.equal(next(weekly('00:10', [2]), at(12), { type: 'wake', minutes: 30 }), at(23, 40), 'even on the evening before');
});
test('refuses routines that make no sense', async () => {
  const w = home(), { timers } = w.make(), on = { type: 'on' }, soon = { type: 'once', at: at(7) };
  refuses(() => timers.add({ action: on, when: { type: 'weekly', time: '7:00', days: [1] } }), /time like/); refuses(() => timers.add({ action: on, when: weekly('07:00', []) }), /at least one day/); refuses(() => timers.add({ action: { type: 'boom' }, when: soon }), /what should/); refuses(() => timers.add({ action: on, when: soon, target: 'room:Nope' }), /No light/);
  refuses(() => timers.add({ action: on, when: { type: 'once', at: at(5) } }), /passed/); refuses(() => timers.add({}), /Choose/); for (const dimming of [undefined, '', 101, -1]) refuses(() => timers.add({ action: { type: 'set', dimming }, when: soon }), /Brightness/); await w.done();
});
test('once: runs once, keeps trying a light that is quiet, then is gone', async () => {
  const w = home(), auto = w.make(); auto.timers.add({ target: 'room:Desk', action: { type: 'off' }, when: { type: 'once', at: w.t + 5 * MIN } });
  w.t += 4 * MIN; await auto.tick(); assert.deepEqual(w.log, []); w.t += MIN; w.answering = false; await auto.tick(); w.answering = true; w.t += 5000; await auto.tick(); await auto.tick(); assert.deepEqual(w.log, [[A, { state: false }]]); assert.equal(auto.overview().timers.length, 0); await w.done();
});
test('repeating: survives a restart; a run slept through is noted, not caught up', async () => {
  const w = home(); let auto = w.make(); const { id } = auto.timers.add({ target: B, action: { type: 'on' }, when: weekly('07:00', [1, 2]) }), now = () => auto.overview().timers[0]!;
  auto = w.make(); w.t = at(9); await auto.tick(); assert.deepEqual(w.log, []); assert.deepEqual([now().missed, now().next], [at(7), at(7, 0, 5)]); w.t = at(7, 1, 5); await auto.tick(); assert.deepEqual(w.log, [[B, { state: true }]]); assert.deepEqual([now().missed, now().next], [undefined, at(7, 0, 11)]);
  const e = auto.timers.edit(id, { name: 'Later', target: A, action: { type: 'on' }, when: weekly('08:30', [3]) }); assert.deepEqual([e.id, e.name, e.next], [id, 'Later', at(8, 30, 6)]); refuses(() => auto.timers.edit(id, { action: { type: 'on' }, when: {} }), /when/); assert.equal(now().name, 'Later');
  assert.equal(auto.timers.enable(id, false).next, null); w.t = at(8, 31, 6); w.log = []; await auto.tick(); assert.deepEqual(w.log, []); await w.done();
});
test('skip leaves out one run only, and can be undone', async () => {
  const w = home(), auto = w.make(), { id } = auto.timers.add({ target: A, action: { type: 'on' }, when: weekly('07:00', [1, 2, 3]) }); let s = auto.timers.skip(id, true); assert.deepEqual([s.skipped, s.next], [at(7), at(7, 0, 5)]); assert.equal(auto.timers.skip(id, true).next, at(7, 0, 5), 'pressing twice skips one');
  s = auto.timers.skip(id, false); assert.deepEqual([s.skipped, s.next], [undefined, at(7)]); auto.timers.skip(id, true); w.t = at(7, 1); await auto.tick(); assert.deepEqual(w.log, []); w.t = at(7, 1, 5); await auto.tick(); assert.equal(w.log.length, 1); assert.equal(auto.overview().timers[0]!.skipped, undefined); await w.done();
});
test('a planned brightness: off at zero, never below what the light can do, and only lights that are on if asked', async () => {
  const w = home(), auto = w.make(), plan = (dimming: number, more = {}, target = A) => auto.timers.add({ target, action: { type: 'set', dimming, ...more }, when: { type: 'once', at: w.t + MIN } }), step = async () => { w.t += MIN; await auto.tick(); return w.log.splice(0); }; w.lowest = 10;
  plan(24); assert.deepEqual(await step(), [[A, { state: true, dimming: 24 }]]); plan(0); assert.deepEqual(await step(), [[A, { state: false }]]); plan(3); assert.deepEqual(await step(), [[A, { state: true, dimming: 10 }]]); w.lights[A]!.on = false; plan(30, { ifOn: true }, 'all'); assert.deepEqual(await step(), [[B, { state: true, dimming: 30 }]]); await w.done();
});
test('a wake-up light only gets brighter and is done on time', async () => {
  const w = home(at(6, 0, 12)), auto = w.make(); w.lights[B]!.on = false; auto.timers.add({ target: B, action: { type: 'wake', minutes: 20, dimming: 90, temp: 4000 }, when: weekly('07:00', [2]) }); for (w.t = at(6, 39, 12); w.t <= at(7, 1, 12); w.t += 5000) await auto.tick();
  const levels = w.log.map(([, p]) => p.dimming!); assert.deepEqual(w.log[0]![1], { state: true, dimming: 1, temp: 2200 }); assert.deepEqual(w.log.at(-1)![1], { state: true, dimming: 90, temp: 4000 }); assert.ok(levels.every((d, i) => !i || d >= levels[i - 1]!)); assert.equal(auto.extras(B).fade, null); await w.done();
});
test('a fade-out survives a restart, and the light comes back as bright as before', async () => {
  const w = home(); let auto = w.make(); await auto.fades.start(B, { kind: 'sleep', minutes: 10 }); w.t += 5 * MIN; await auto.tick(); assert.ok(w.lights[B]!.brightness! < 60); auto = w.make(); w.t += 5 * MIN; await auto.tick(); assert.deepEqual(w.log.at(-1)![1], { state: false });
  const b = () => w.store.device(B)!; assert.deepEqual(auto.byHand(b(), { state: true }), { state: true, dimming: 60 }); assert.deepEqual(auto.byHand(b(), { state: true }), { state: true }); await w.done();
});
test('a change by hand stops a fade, here or in another app; one that got lost does not', async () => {
  const w = home(), auto = w.make(), start = () => auto.fades.start(B, { kind: 'sleep', minutes: 10 }), fading = () => !!auto.extras(B).fade, say = (brightness: number) => auto.heard(B, { on: true, mode: 'white', brightness }, null); await start(); auto.byHand(w.store.device(B)!, { dimming: 50 }); assert.equal(fading(), false);
  await start(); w.t += 4000; say(60); assert.ok(fading()); say(20); assert.equal(fading(), false); w.lights[B]!.brightness = 60; await start(); w.answering = false; w.t += 3 * MIN; await auto.tick(); w.t += 4000; say(60); assert.ok(fading(), 'the light never got the change'); await w.done();
});
test('trying a routine runs it now and leaves its schedule alone', async () => {
  const w = home(), auto = w.make(), t = auto.timers.add({ target: B, action: { type: 'wake', minutes: 30, dimming: 50 }, when: weekly('07:00', [1]) }); await auto.timers.tryNow(t.id); const f = auto.extras(B).fade!; assert.equal(f.end - f.start, MIN); assert.equal(auto.overview().timers[0]!.next, t.next);
  const s = auto.timers.add({ target: B, action: { type: 'sleep' }, when: weekly('22:00') }); w.lights[B]!.on = false; await assert.rejects(auto.timers.tryNow(s.id), /light on first/); await w.done();
});
test('day and night: through the day, night shifts, and your own steps', () => {
  assert.deepEqual([12, 3].map((h) => daylightAt(DAYLIGHT, at(h))), [{ dimming: 100, temp: 5000 }, { dimming: 20, temp: 2200 }]); assert.deepEqual(daylightAt(DAYLIGHT, at(21, 30)), { dimming: 60, temp: 3600 }); assert.deepEqual(daylightAt({ ...DAYLIGHT, wake: '16:00', bed: '08:00' }, at(1)), { dimming: 100, temp: 5000 });
  const own = { ...DAYLIGHT, custom: true, steps: [{ time: '07:00', dimming: 100, temp: 5000 }, { time: '22:00', dimming: 10, temp: 2200 }] }; assert.deepEqual([daylightAt(own, at(3)), daylightAt(own, at(12)), daylightAt(own, at(22, 15))], [{ dimming: 10, temp: 2200 }, { dimming: 100, temp: 5000 }, { dimming: 55, temp: 3600 }]);
});
test('following the day pauses after a change by hand, and resumes after off and on', async () => {
  const w = home(at(12)), auto = w.make(), l = w.lights[B]!, wait = async () => { w.t += 2 * MIN; await auto.tick(); }; await auto.day.follow(B, true); assert.deepEqual(w.log, [[B, { state: true, dimming: 100, temp: 5000 }]]); await wait(); assert.equal(w.log.length, 1, 'nothing to change, nothing sent');
  l.brightness = 40; await wait(); w.t = at(23); await auto.tick(); assert.equal(w.log.length, 1, 'paused'); l.on = false; await wait(); l.on = true; await wait(); assert.deepEqual(w.log.at(-1), [B, { state: true, dimming: 20, temp: 2200 }]);
  refuses(() => auto.day.set({ wake: '07:00', bed: '08:00' }), /4 hours/); refuses(() => auto.day.set({ custom: true, steps: [] }), /at least 2/); const s = { time: '07:00', dimming: 50, temp: 3000 }; refuses(() => auto.day.set({ steps: [s, s] }), /same time/); await w.done();
});
test('warm dimming only touches plain whites', async () => {
  const w = home(), auto = w.make(), warm = (key: string, p: object) => auto.day.warm(w.store.device(key)!, p).temp; w.store.update(A, { warmDim: true }); w.store.update(B, { warmDim: true });
  assert.deepEqual([5, 30, 50, 100].map((d) => warm(B, { dimming: d })), [2200, 2250, 2700, 4200]);
  assert.equal(warm(B, { state: true, dimming: 50 }), 2700);
  assert.equal(warm(A, { dimming: 5 }), undefined, 'a scene keeps its colours');
  assert.equal(warmTemp(50, [], 2200, 6500), 2700, 'empty curve falls back safely');
  w.store.update(B, { caps: { color: true, tunableWhite: false, dimmable: true, effects: false } });
  assert.equal(warm(B, { dimming: 50 }), undefined, 'non-tunable bulbs never emit temp');
  await w.done();
});
test('the sun: against published times, and for routines', async () => {
  const day = new Date(2027, 5, 21), near = (ms: number | null, h: number, m: number) => assert.ok(Math.abs(ms! - Date.UTC(2027, 5, 21, h, m)) < 4 * MIN), london = sunTimes(day, { lat: 51.5, lon: -0.1 }); near(london.sunrise, 3, 43); near(london.sunset, 20, 21); assert.equal(sunTimes(day, { lat: 80, lon: 0 }).sunset, null);
  const w = home(), { timers } = w.make(), when = { type: 'weekly', sun: 'sunset', offset: -30, days: EVERY }; refuses(() => timers.add({ action: { type: 'on' }, when }), /location first/); assert.deepEqual(timers.setPlace({ lat: 28.6139, lon: 77.209 }), { lat: 28.6, lon: 77.2 }, 'rounded'); refuses(() => timers.setPlace({ lat: 95, lon: 0 }), /Latitude/);
  const t = timers.add({ action: { type: 'on' }, when }); assert.equal(t.next, [4, 5].map((d) => sunTimes(new Date(2027, 0, d), timers.place()!).sunset! - 30 * MIN).find((x) => x > w.t)); refuses(() => timers.setPlace({}), /uses sunrise/); await w.done();
});
test('a sunset routine wakes up again after the midnight sun', async () => {
  const w = home(new Date(2027, 5, 21, 12).getTime()), auto = w.make(); auto.timers.setPlace({ lat: 69.6, lon: 18.9 }); const t = auto.timers.add({ target: A, action: { type: 'on' }, when: { type: 'weekly', sun: 'sunset', days: EVERY } }); assert.equal(t.next, null);
  await auto.tick(); assert.equal(auto.overview().timers[0]!.next, null); w.t = new Date(2027, 7, 10, 12).getTime(); await auto.tick(); assert.ok(auto.overview().timers[0]!.next! > w.t); await w.done();
});
test('vacation mode: evenings only, routines wait, and coming home puts things right', async () => {
  let on = 0, changes = 0, was = false; for (let m = 0; m < 270; m++) { const x = awayLit(`day${A}`, m, 270); if (x) on++; if (x !== was) changes++; was = x; } assert.ok(on > 100 && on < 260 && changes >= 4, `${on} minutes, ${changes} changes`); assert.equal(awayLit(`day${A}`, 400, 270), false);
  const w = home(), auto = w.make(), { lights } = w; await assert.rejects(auto.away.set({ on: true, from: '20:00', to: '20:10' }), /hour/); auto.timers.add({ target: A, action: { type: 'on' }, when: weekly('07:00') }); lights[A]!.on = lights[B]!.on = false; w.t = at(6, 30, 5); await auto.away.set({ on: true, from: '18:30', to: '23:00' });
  for (; w.t < at(18, 29, 5); w.t += MIN) await auto.tick(); assert.deepEqual(w.log, [], 'the morning routine waited'); for (; w.t < at(6, 0, 6); w.t += MIN) await auto.tick(); assert.ok(w.log.length >= 6 && w.log.length < 60, `${w.log.length} switches`); assert.ok(!lights[A]!.on && !lights[B]!.on, 'dark after the evening'); assert.equal(auto.overview().timers[0]!.missed, undefined);
  for (w.t = at(18, 30, 6); !lights[A]!.on && !lights[B]!.on; w.t += MIN) await auto.tick(); await auto.away.set({ on: false }); assert.ok(!lights[A]!.on && !lights[B]!.on); assert.ok(auto.overview().timers[0]!.next! > w.t); await w.done();
});
test('scenes of your own: gentle, dimmable, and stopped by any other change', async () => {
  const w = home(), auto = w.make(); refuses(() => auto.scenes.save({ name: 'x', colours: ['#ff0000', '#00ff00'], seconds: 1 }), /between 5 and 600/); refuses(() => auto.scenes.save({ name: 'x', colours: ['red', '#00ff00'] }), /look like/);
  const s = auto.scenes.save({ name: 'Dusk', colours: ['#ff0000', '#0000ff'], seconds: 10 }); assert.deepEqual([0, 5000, 10_000].map((ms) => sceneColour(s, ms)), [{ r: 255, g: 0, b: 0 }, { r: 128, g: 0, b: 128 }, { r: 0, g: 0, b: 255 }]);
  await auto.playScene(A, s.id); for (let i = 0; i < 20; i++) { w.t += 1000; await auto.scenes.tick(); } assert.deepEqual(w.log[0]![1], { state: true, r: 255, g: 0, b: 0 }); assert.ok(w.log.length > 10 && w.log.slice(1).every(([, p]) => Object.keys(p).join('') === 'rgb')); const a = w.store.device(A)!, playing = () => auto.extras(A).play?.name;
  auto.byHand(a, { dimming: 30 }); assert.equal(playing(), 'Dusk'); auto.heard(A, { on: true, mode: 'scene', sceneId: 4 }, null); assert.equal(playing(), undefined); await auto.playScene(A, s.id); auto.byHand(a, { temp: 3000 }); assert.equal(playing(), undefined); w.answering = false; await assert.rejects(auto.playScene(A, s.id)); assert.equal(playing(), undefined); await w.done();
});
test('backup: complete, without secrets, and all or nothing', async () => {
  const w = home(), auto = w.make(); w.store.put({ wizKey: 'ab'.repeat(16), place: { lat: 28.6, lon: 77.2 } }); w.store.update(A, { ip: '10.9.8.7', name: 'Desk', sceneDefaults: { 18: { dimming: 40 } } }); const f = await auto.favourites.add({ name: 'Evening' }), s = auto.scenes.save({ name: 'Dusk', colours: ['#ff0000', '#0000ff'] }); auto.timers.add({ target: 'all', action: { type: 'favourite', favourite: f.id }, when: weekly('21:00') });
  const file = JSON.parse(JSON.stringify(auto.backup.make())); assert.ok(!/abab|10\.9|28\.6/.test(JSON.stringify(file)), 'no key, address or location'); auto.timers.remove(auto.overview().timers[0]!.id); auto.favourites.remove(f.id); auto.scenes.remove(s.id); w.store.update(A, { name: 'Other', sceneDefaults: {} });
  assert.deepEqual(await auto.backup.restore(file), { favourites: 1, scenes: 1, timers: 1, left: 0 }); assert.deepEqual([w.store.device(A)!.name, w.store.device(A)!.sceneDefaults![18]!.dimming, w.store.data.wizKey], ['Desk', 40, 'ab'.repeat(16)]);
  const now = JSON.stringify(w.store.data); for (const [bad, words] of [[{}, /not a Bulbhouse backup/], [{ ...file, scenes: [{ name: 'Strobe', colours: ['#ffffff', '#000000'], seconds: 0.1 }] }, /between 5/], [{ ...file, timers: 'x' }, /damaged/]] as const) await assert.rejects(auto.backup.restore(bad), words); assert.equal(JSON.stringify(w.store.data), now, 'a bad file changes nothing');
  // timer IDs survive backup/restore and duplicate IDs are deduplicated
  const origId = auto.overview().timers[0]!.id;
  assert.equal(file.timers[0].id, origId);
  await auto.backup.restore({ ...file, timers: [file.timers[0], { ...file.timers[0] }] });
  const ids = auto.overview().timers.map((t) => t.id);
  assert.equal(ids.length, 2); assert.equal(ids[0], origId); assert.notEqual(ids[0], ids[1]);
  // leftReasons counts each drop reason cleanly
  w.store.put({ place: null });
  const mixed = { ...file, timers: [
    { name: '', enabled: true, target: A, action: { type: 'on' }, when: { type: 'weekly', sun: 'sunset', days: EVERY } },
    { name: '', enabled: true, target: 'wiz:missing', action: { type: 'on' }, when: weekly('21:00') },
    { name: '', enabled: true, target: A, action: { type: 'on' }, when: { type: 'once', at: w.t - MIN } },
  ] };
  assert.deepEqual(await auto.backup.restore(mixed), { favourites: 1, scenes: 1, timers: 0, left: 3, leftReasons: { noPlace: 1, noLight: 1, passed: 1 } });
  // clearMissed removes missed flag without altering schedule
  const m = auto.timers.add({ target: B, action: { type: 'on' }, when: weekly('07:00', [1, 2]) });
  w.t = at(9); await auto.tick(); assert.equal(auto.overview().timers[0]!.missed, at(7));
  assert.equal(auto.timers.clearMissed(m.id).missed, undefined);
  await w.done();
});
test('a clock that was wrong for a moment does no lasting harm', async () => {
  const w = home(), auto = w.make(); auto.timers.add({ target: A, action: { type: 'on' }, when: weekly('08:00') }); const next = () => auto.overview().timers[0]!.next;
  w.t = new Date(2030, 0, 1).getTime(); await auto.tick(); assert.ok(next()! > w.t); w.t = at(6, 1); w.log = []; await auto.tick(); assert.equal(next(), at(8), 'back to the right day'); w.t = at(8); await auto.tick(); assert.deepEqual(w.log, [[A, { state: true }]]);
  auto.timers.skip(auto.overview().timers[0]!.id, true); await auto.tick(); assert.equal(next(), at(8, 0, 6), 'a skipped run stays skipped');
  // following the day goes on after the clock is set back an hour
  await auto.day.follow(B, true); w.lights[B]!.on = true; w.t = at(12); await auto.tick(); w.lights[B]!.on = false; w.t = at(11); await auto.tick(); w.lights[B]!.on = true; w.log = []; w.t = at(11, 2); await auto.tick(); assert.equal(w.log.length, 1); await w.done();
});
test('what a person does while a routine is still running wins', async () => {
  const w = home(), auto = w.make(), real = w.apply; let let_go = () => {}; const held = new Promise<void>((r) => { let_go = r; });
  w.apply = async (d, p) => { if (p.state === false) { await held; return { ok: false as const, error: 'gone', quiet: true }; } return real(d, p); }; const slow = w.make();
  const t = slow.timers.add({ target: A, action: { type: 'off' }, when: weekly('07:00') }); w.t = at(7); const running = slow.tick(); await new Promise((r) => setTimeout(r, 5)); slow.timers.enable(t.id, false); await slow.change(w.store.device(A)!, { state: true }); let_go(); await running;
  assert.equal(slow.overview().timers[0]!.enabled, false, 'switched off stays off'); w.apply = real; w.log = []; w.t += 5000; await slow.tick(); await new Promise((r) => setTimeout(r, 5)); assert.deepEqual(w.log, [], 'and the light stays as the person left it'); void auto; await w.done();
});
test('something brought back is the same thing', async () => { const w = home(), { timers } = w.make(), t = timers.add({ target: A, action: { type: 'on' }, when: weekly('07:00') }); timers.remove(t.id); assert.equal(timers.add({ ...t }).id, t.id); assert.notEqual(timers.add({ ...t }).id, t.id, 'but never twice'); await w.done(); });
