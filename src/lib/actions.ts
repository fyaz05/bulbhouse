import { clock, warmTemp } from '@core/time';
import { timeText } from './times';
import { Throttler } from '@tanstack/react-pacer/throttler';
import { call } from './connection';
import { toParams } from './colour';
import { refresh, setDevices } from './home';
import { live } from './live';
import { changesAfter, isPlan, isTonightPlan, type Draft } from './schedule';
import { beforeUndo, complain, currentToast, reword, say } from './toast';
import type { Device, Favourite, Params, Summary, Timer } from '@core/types';

/* Everything a person can do. Each one shows at once, tells the engine, and can be undone. */
const url = (key: string) => `/api/devices/${encodeURIComponent(key)}`;
const nameOf = (key: string) => live.devices.find((d) => d.key === key)?.name ?? 'The light';
const reachable = (d: Device) => d.online && !d.needsKey;
const because = (e: unknown) => complain(e instanceof Error ? e.message : 'That didn’t work');

async function send(key: string, p: Params) {
  try { await call('POST', url(key), p); } catch (e) { live.release(key); complain(`${nameOf(key)}: ${e instanceof Error ? e.message : 'no answer'}`); void refresh.devices(); }
}
/* A dragged slider would flood a bulb. Send about eight values a second, and always the last one. */
const senders = new Map<string, Throttler<(p: Params) => void>>();
function sendSoon(key: string, control: string, p: Params) {
  const id = `${key} ${control}`; let t = senders.get(id);
  if (!t) { t = new Throttler<(p: Params) => void>((x) => { void send(key, x); }, { wait: 120, leading: true, trailing: true }); senders.set(id, t); }
  t.maybeExecute(p);
}

/** Remember how some lights look, and return a function that brings it back. */
function remember(keys: string[], dimming = false) {
  settleAll(); // a slider let go a moment ago is a change of its own, and an older one
  const was = keys.map((k) => [k, live.summary(k), live.devices.find((d) => d.key === k)] as const);
  return () => { for (const [k, s, d] of was) void bringBack(k, s, d, dimming); };
}
async function bringBack(key: string, s: Summary | null, was: Device | undefined, dimming: boolean) {
  const p = toParams(s), play = was?.play;
  // a light that follows the day only has to be switched on again; told a brightness, it would think someone chose it
  if (s?.on && was?.auto && !was.auto.paused && !live.summary(key)?.on) { live.patch(key, p); await send(key, { state: true }); return; }
  if (p.sceneId !== undefined && p.speed === undefined && live.summary(key)?.speed) p.speed = 100;
  if (!play || !s?.on) { live.patch(key, p); await send(key, p); return; }
  // a scene of your own is played by the engine: sending it a colour would stop it
  const playing = dimming && live.summary(key)?.on; live.patch(key, p);
  if (!playing) try { await call('POST', `/api/my-scenes/${play.id}/play`, { key }); } catch (e) { because(e); }
  if (s.brightness) await send(key, { dimming: s.brightness }); void refresh.devices();
}

/* One drag is one change: it is said, and can be undone, when the finger lets go. Arrow keys and
   screen readers never let go, so for them it is when they pause or move on. */
type Grip = { keys: string[]; undo: () => void; text: () => string; timer?: ReturnType<typeof setTimeout>; room?: Mix };
const grips = new Map<string, Grip>(), held = new Set<string>(), PAUSE = 900;
function grip(id: string, keys: string[], text: () => string, dimming = true): Grip {
  let g = grips.get(id); if (!g) { g = { keys, undo: remember(keys, dimming), text }; grips.set(id, g); }
  g.text = text; clearTimeout(g.timer); if (!held.has(id)) g.timer = setTimeout(() => letGo(id), PAUSE); return g;
}
export const hold = (id: string) => { held.add(id); };
export function letGo(id: string) {
  held.delete(id); const g = grips.get(id); if (!g) return; clearTimeout(g.timer); grips.delete(id); say(g.text(), g.undo);
  if (live.devices.find((d) => g.keys.includes(d.key) && (d.play || d.fade))) setTimeout(() => void refresh.devices(), 400); // it may have stopped
}
function settleAll() { for (const id of [...grips.keys()]) if (!held.has(id)) letGo(id); }
beforeUndo.add(settleAll);

/** The nearest brightness this light can show. 0 is off. */
const possible = (key: string, b: number) => (b <= 0 ? 0 : Math.min(100, Math.max(live.devices.find((d) => d.key === key)?.limits?.minDimming ?? 1, Math.round(b))));
function warmPreview(key: string, b: number): Params {
  const d = live.devices.find((x) => x.key === key), s = live.summary(key);
  if (!d?.warmDim || d.tunableWhite === false || b <= 0 || s?.mode !== 'white') return {};
  return { temp: warmTemp(b, d.limits?.warmCurve, d.limits?.tempMin ?? 2200, d.limits?.tempMax ?? 6500) };
}

function level(key: string, b: number) {
  b = possible(key, b); const off = b <= 0, p: Params = off ? { state: false } : live.summary(key)?.on ? { dimming: b } : { state: true, dimming: b };
  live.patch(key, { ...p, ...warmPreview(key, b) }); sendSoon(key, 'dim', p);
}
export function dim(key: string, b: number) { grip(key, [key], () => { const l = live.get(key); return `${nameOf(key)} ${l.on ? `${l.b}%` : 'off'}`; }); level(key, b); }
/** Warmth, colour and speed while dragging. */
export const tinting = (key: string) => `${key} tint`;
export function tint(key: string, p: Params, text: () => string) { grip(tinting(key), [key], () => `${nameOf(key)}: ${text()}`, false); live.patch(key, p); sendSoon(key, 'tint', p); }

export function set(key: string, p: Params, text: string) {
  const undo = remember([key]), busy = live.devices.find((d) => d.key === key && (d.play || d.fade)); live.patch(key, p); say(text, undo);
  void send(key, p).then(() => { if (busy) void refresh.devices(); });
}
export const power = (d: Device, on: boolean) => set(d.key, { state: on }, `${d.name} ${on ? 'on' : 'off'}`);

async function many(list: Device[], p: Params, path: string, body: unknown, text: string) {
  const targets = list.filter(reachable); if (!targets.length) return;
  const undo = remember(targets.map((d) => d.key)); targets.forEach((d) => live.patch(d.key, p)); say(text, undo);
  try {
    const { failed } = await call<{ failed?: number }>('POST', path, body); if (!failed) return;
    complain(`${text}, but ${failed} ${failed === 1 ? 'light' : 'lights'} didn’t answer`);
  } catch (e) { because(e); }
  targets.forEach((d) => live.release(d.key)); void refresh.devices();
}
export const room = (name: string, on: boolean) => many(live.devices.filter((d) => (d.room ?? '') === name), { state: on }, '/api/rooms', { room: name, state: on }, `${name || 'Other lights'} ${on ? 'on' : 'off'}`);
export const house = (on: boolean) => many([...live.devices], { state: on }, '/api/all', { state: on }, `Whole house ${on ? 'on' : 'off'}`);

/* Dimming several lights together: each keeps its place in the mix, and lights that are off stay off. */
type Mix = { by: (delta: number) => void; to: (b: number) => void };
const dimmable = (name: string) => live.devices.filter((d) => (d.room ?? '') === name && reachable(d) && d.dimmable !== false).map((d) => d.key);
export function averageOf(keys: string[]) { const on = keys.map((k) => live.get(k)).filter((l) => l.on); return on.length ? Math.round(on.reduce((n, l) => n + l.b, 0) / on.length) : 0; }
function mixOf(keys: string[]): Mix {
  const from = keys.map((k) => [k, live.get(k)] as const), anyOn = from.some(([, l]) => l.on), active = from.filter(([, l]) => l.on || !anyOn), start = averageOf(keys);
  const by = (delta: number) => {
    const allOff = active.every(([, l]) => (l.on ? l.b : 0) + delta <= 0);
    for (const [k, l] of active) level(k, allOff ? 0 : Math.max(1, (l.on ? l.b : 0) + delta));
  };
  return { by, to: (b) => { if (b > 0) by(b - start); else for (const [k] of active) level(k, 0); } };
}
/** Dim a room by dragging its window. */
export function dimRoom(name: string) { const keys = dimmable(name), undo = remember(keys, true); return { by: mixOf(keys).by, done: () => say(`${name || 'Other lights'} dimmed`, undo) }; }
/** Dim a room with the slider beside its name. */
export function dimRoomTo(name: string, b: number) { const keys = dimmable(name), g = grip(`room:${name}`, keys, () => { const v = averageOf(keys); return `${name || 'Other lights'} ${v ? `${v}%` : 'off'}`; }); (g.room ??= mixOf(keys)).to(b); }

const inRoom = (name: string) => live.devices.filter((d) => (d.room ?? '') === name && reachable(d));
/** One white or colour for every light in a room that can show it. */
export async function tellRoom(name: string, p: Params, text: string) {
  const list = inRoom(name).filter((d) => d.kind !== 'plug' && (p.temp !== undefined ? d.tunableWhite !== false : d.color !== false)); if (!list.length) return;
  const undo = remember(list.map((d) => d.key)); list.forEach((d) => live.patch(d.key, p)); say(text, undo); await Promise.all(list.map((d) => send(d.key, p)));
}
/** Everything a light is doing, for the rest of its room as well. */
export async function likeThis(d: Device) {
  const p = toParams(live.summary(d.key)), others = inRoom(d.room ?? '').filter((x) => x.key !== d.key && x.kind !== 'plug'); if (!others.length) return;
  const undo = remember(others.map((x) => x.key)), fits = (x: Device): Params => { const { sceneId, speed, temp, r, g, b, c, w, ...rest } = p; return { ...rest, ...(sceneId && x.effects !== false ? { sceneId, speed } : {}), ...(temp && x.tunableWhite !== false ? { temp } : {}), ...(r !== undefined && x.color !== false ? { r, g, b, c, w } : {}) }; };
  others.forEach((x) => live.patch(x.key, fits(x))); say(`The ${(d.room || 'other lights').toLowerCase()} is like ${d.name} now`, undo); await Promise.all(others.map((x) => send(x.key, JSON.parse(JSON.stringify(fits(x))) as Params)));
}
export async function fadeRoom(name: string, minutes: number) {
  const list = inRoom(name).filter((d) => d.dimmable !== false && (minutes ? live.summary(d.key)?.on : d.fade)); if (!list.length) { complain('There is no light on to fade out'); return; }
  try { await Promise.all(list.map((d) => (minutes ? call('POST', '/api/fades', { key: d.key, minutes }) : call('DELETE', `/api/fades/${encodeURIComponent(d.key)}`)))); say(`${name || 'Other lights'} ${minutes ? `fades out over ${minutes} minutes` : 'stays on'}`); } catch (e) { because(e); }
  void refresh.devices();
}
/** Routines for the room move along with its name. */
export async function renameRoom(name: string, to: string) {
  const move = async (from: string, into: string, keys: string[]) => {
    const moved: string[] = [];
    try { for (const key of keys) { await call('PATCH', url(key), { room: into }); moved.push(key); } }
    catch (e) { for (const key of [...moved].reverse()) await call('PATCH', url(key), { room: from }).catch(() => {}); throw e; }
    let left = 0;
    for (const t of live.automation.timers.filter((x) => x.target === `room:${from}`)) {
      try {
        await call('PUT', `/api/timers/${t.id}`, { name: t.name, target: `room:${into}`, action: t.action, when: t.when });
        if (!t.enabled) await call('PATCH', `/api/timers/${t.id}`, { enabled: false });
        else if (t.skipped) await call('PATCH', `/api/timers/${t.id}`, { skip: true });
      } catch { left++; }
    }
    await Promise.all([refresh.devices(), refresh.automation()]);
    return left;
  };
  const keys = live.devices.filter((d) => (d.room ?? '') === name).map((d) => d.key);
  try {
    const left = await move(name, to, keys), undo = async () => {
      try {
        const backLeft = await move(to, name, keys);
        if (backLeft) complain(`${to} is back to ${name || 'Other lights'}, but ${backLeft} ${backLeft === 1 ? 'routine' : 'routines'} couldn’t be moved`);
      } catch (e) { because(e); }
    };
    if (left) complain(`${name || 'Other lights'} is now ${to}, but ${left} ${left === 1 ? 'routine' : 'routines'} couldn’t be moved`);
    else say(`${name || 'Other lights'} is now ${to}`, () => void undo());
  } catch (e) { because(e); }
}

export async function applyFavourite(f: Favourite) {
  const keys = Object.keys(f.states).filter((k) => live.devices.some((d) => d.key === k && reachable(d))), undo = remember(keys);
  keys.forEach((k) => live.patch(k, f.states[k]!)); say(`${f.name} is on`, undo);
  try {
    const { silent = [] } = await call<{ silent?: string[] }>('POST', `/api/favourites/${f.id}/apply`);
    const failed = silent.filter((k) => keys.includes(k)).length; // one already known to be off at the wall is no news
    if (!failed) return;
    complain(`${f.name} is on, but ${failed} ${failed === 1 ? 'light' : 'lights'} didn’t answer`);
  } catch (e) { because(e); }
  keys.forEach((k) => live.release(k)); void refresh.devices();
}
/** Saves how the lights look, for all rooms or only some. */
export async function saveFavourite(name: string, rooms: string[] = [], all = rooms.length): Promise<boolean> {
  const states = rooms.length < all ? Object.fromEntries(live.devices.filter((d) => reachable(d) && rooms.includes(d.room ?? '')).map((d) => [d.key, toParams(live.summary(d.key))])) : undefined;
  if (states && !Object.keys(states).length) { complain('No lights in those rooms are answering, so there is nothing to save'); return false; }
  try { const f = await call<Favourite>('POST', '/api/favourites', { name, states }); await refresh.automation(); say(`Saved as ${name}`, async () => { try { await call('DELETE', `/api/favourites/${f.id}`); } catch (e) { because(e); } await refresh.automation(); }); return true; } catch (e) { because(e); return false; }
}

export async function playScene(d: Device, id: string, name: string) { const undo = remember([d.key]); try { await call('POST', `/api/my-scenes/${id}/play`, { key: d.key }); say(`${d.name}: ${name}`, undo); void refresh.devices(); } catch (e) { because(e); } }
export async function sleepAfter(d: Device, minutes: number) {
  try { if (minutes) await call('POST', '/api/fades', { key: d.key, minutes }); else await call('DELETE', `/api/fades/${encodeURIComponent(d.key)}`); say(minutes ? `${d.name} fades out over ${minutes} minutes` : `${d.name} stays as it is now`, minutes ? () => void sleepAfter(d, 0) : undefined); void refresh.devices(); } catch (e) { because(e); }
}
/** Forget the brightness and speed someone kept for a scene, and show the scene as it was meant. */
export async function forgetScene(d: Device, sceneId: number, name: string, usual: Params) {
  const back = remember([d.key]), kept = d.sceneDefaults?.[sceneId], keep = async (s: { dimming: number | null; speed?: number }) => { try { await call('PATCH', url(d.key), { sceneDefault: { sceneId, ...s } }); await refresh.devices(); return true; } catch (e) { because(e); return false; } };
  if (!await keep({ dimming: null })) return;
  const p: Params = { sceneId, ...usual }; live.patch(d.key, p); say(`${name} is back to normal on ${d.name}`, () => { back(); if (kept) void keep(kept); }); await send(d.key, p);
}
export async function edit(d: Device, patch: { name?: string; room?: string; warmDim?: boolean; dayNight?: boolean }, confirm?: string) {
  try { await call('PATCH', url(d.key), patch); await refresh.devices(); if (confirm) say(confirm); return true; } catch (e) { because(e); return false; }
}

export async function lookAgain(d?: Device) {
  try {
    const list = await call<Device[]>('POST', '/api/discover'); setDevices(list);
    if (!d) { const n = list.filter((x) => x.online).length; say(n ? `${n} ${n === 1 ? 'light' : 'lights'} found` : 'No lights answered'); return; }
    const back = list.find((x) => x.key === d.key); if (back?.online) say(`${d.name} is back${back.summary?.on ? '' : '. It is switched off'}.`); else complain(`${d.name} still isn’t answering`);
  } catch (e) { because(e); }
}

/* ---------- planning: change a light at the time you're looking at, never now ---------- */
let nightly = false, planBatch: { id: number; undone: (() => Promise<unknown>)[] } | null = null;
export const isNightly = () => nightly;
export const resetNightly = () => { nightly = false; };
const EVERY = [0, 1, 2, 3, 4, 5, 6];
const whenOf = (d: Draft): Timer['when'] => (d.nightly ? { type: 'weekly', time: clock(d.at), days: EVERY } : { type: 'once', at: d.at });
/** A plan already saved for this light at this time, even if switched off. */
const samePlanTime = (t: Timer, at: number) => (t.next !== null ? Math.abs(t.next - at) < 60e3 : t.when.type === 'once' ? Math.abs(t.when.at - at) < 60e3 : !t.when.sun && t.when.days.length === 7 && t.when.time === clock(at));
const existing = (key: string, at: number) => live.automation.timers.find((t) => isPlan(t) && t.target === key && samePlanTime(t, at));

function planText(who: string, b: number, at: number, key: string) {
  const next = changesAfter(key, live.steps, at);
  return `Planned: ${who} ${b ? `${b}%` : 'off'} ${nightly ? 'every night' : 'tonight'}, ${timeText(at)} ${next ? `until ${timeText(next.at)}` : 'until you change it'}`;
}
/** Show a plan while it is being made. Nothing is saved until `keepPlan`. */
export function plan(keys: string[], b: number) {
  const at = live.at; if (at === null) return;
  live.draft([...live.drafts.filter((d) => !keys.includes(d.key)), ...keys.map((key) => ({ key, at, b: possible(key, b), nightly }))]);
}
export async function keepPlan(who: string) {
  const list = [...live.drafts]; if (!list.length) return; const first = list[0]!, text = planText(who, first.b, first.at, first.key), undone: (() => Promise<unknown>)[] = [];
  const again = !!planBatch && currentToast()?.id === planBatch.id && currentToast()!.text.startsWith(`Planned: ${who} `);
  try {
    for (const d of list) {
      const old = existing(d.key, d.at), body = { target: d.key, action: { type: 'set', dimming: d.b }, when: whenOf(d) };
      if (old) {
        await call('PUT', `/api/timers/${old.id}`, body);
        undone.push(async () => { await call('PUT', `/api/timers/${old.id}`, { name: old.name, target: old.target, action: old.action, when: old.when }); if (!old.enabled) await call('PATCH', `/api/timers/${old.id}`, { enabled: false }); else if (old.skipped) await call('PATCH', `/api/timers/${old.id}`, { skip: true }); });
      } else {
        const t = await call<Timer>('POST', '/api/timers', body);
        undone.push(() => call('DELETE', `/api/timers/${t.id}`));
      }
    }
    await refresh.automation();
  } catch (e) {
    // roll back anything saved in this batch before reporting the failure
    let lost = 0;
    for (const f of [...undone].reverse()) await f().catch(() => { lost++; });
    await refresh.automation();
    complain(`${e instanceof Error ? e.message : 'That didn’t work'}${lost ? ` (${lost} earlier ${lost === 1 ? 'change' : 'changes'} couldn’t be rolled back)` : ''}`);
    return;
  } finally { live.draft(live.drafts.filter((d) => !list.includes(d))); }
  if (again && planBatch && reword(planBatch.id, text)) {
    planBatch.undone.push(...undone);
  } else {
    const batch = { id: 0, undone: [...undone] };
    say(text, async () => { try { for (const f of [...batch.undone].reverse()) await f(); } catch (e) { because(e); } await refresh.automation(); });
    batch.id = currentToast()!.id;
    planBatch = batch;
  }
}
/** Tonight only, or every night: applies to what was just planned at this time, and to what comes next. */
export async function setNightly(v: boolean) {
  nightly = v; const at = live.at; if (at === null) return;
  const here = live.automation.timers.filter((t) => isPlan(t) && t.next !== null && Math.abs(t.next - at) < 60e3 && (t.when.type === 'weekly') !== v);
  if (!here.length) { const words = currentToast(); if (words && planBatch && words.id === planBatch.id) reword(planBatch.id, words.text.replace(v ? ' tonight, ' : ' every night, ', v ? ' every night, ' : ' tonight, ')); return; }
  const undone: (() => Promise<unknown>)[] = [];
  try {
    for (const t of here) {
      await call('PUT', `/api/timers/${t.id}`, { name: t.name, target: t.target, action: t.action, when: whenOf({ key: t.target, at, b: 0, nightly: v }) });
      undone.push(async () => { await call('PUT', `/api/timers/${t.id}`, { name: t.name, target: t.target, action: t.action, when: t.when }); if (t.skipped) await call('PATCH', `/api/timers/${t.id}`, { skip: true }); });
    }
    await refresh.automation();
  } catch (e) {
    let lost = 0;
    for (const f of [...undone].reverse()) await f().catch(() => { lost++; });
    await refresh.automation();
    complain(`${e instanceof Error ? e.message : 'That didn’t work'}${lost ? ` (${lost} earlier ${lost === 1 ? 'change' : 'changes'} couldn’t be rolled back)` : ''}`);
    return;
  }
  const words = currentToast();
  if (words && planBatch && words.id === planBatch.id && reword(planBatch.id, words.text.replace(v ? ' tonight, ' : ' every night, ', v ? ' every night, ' : ' tonight, '))) {
    planBatch.undone.push(...undone);
  } else {
    say(`Plans at ${timeText(at)} set to ${v ? 'every night' : 'tonight only'}`, async () => { try { for (const f of [...undone].reverse()) await f(); } catch (e) { because(e); } await refresh.automation(); });
  }
}
export async function deletePlan(t: Timer) {
  try {
    await call('DELETE', `/api/timers/${t.id}`); await refresh.automation();
    say('Plan removed', async () => {
      try { const back = await call<Timer>('POST', '/api/timers', { id: t.id, name: t.name, target: t.target, action: t.action, when: t.when }); if (!t.enabled) await call('PATCH', `/api/timers/${back.id}`, { enabled: false }); else if (t.skipped) await call('PATCH', `/api/timers/${back.id}`, { skip: true }); } catch (e) { because(e); }
      await refresh.automation();
    });
  } catch (e) { because(e); }
}
export async function togglePlanNightly(t: Timer) {
  const at = t.next ?? (t.when.type === 'once' ? t.when.at : Date.now()), v = t.when.type !== 'weekly';
  try {
    await call('PUT', `/api/timers/${t.id}`, { name: t.name, target: t.target, action: t.action, when: whenOf({ key: t.target, at, b: 0, nightly: v }) });
    await refresh.automation();
    say(v ? 'Repeats every night' : 'Set for tonight only', async () => {
      try { await call('PUT', `/api/timers/${t.id}`, { name: t.name, target: t.target, action: t.action, when: t.when }); if (t.skipped) await call('PATCH', `/api/timers/${t.id}`, { skip: true }); } catch (e) { because(e); }
      await refresh.automation();
    });
  } catch (e) { because(e); }
}
export async function clearNightPlans() {
  const list = live.automation.timers.filter((t) => isTonightPlan(t));
  if (!list.length) return;
  const removed: Timer[] = [];
  try {
    for (const t of list) { await call('DELETE', `/api/timers/${t.id}`); removed.push(t); }
    await refresh.automation();
    say(`Cleared ${list.length} ${list.length === 1 ? 'plan' : 'plans'} for tonight`, async () => {
      let passed = 0, other = 0;
      for (const t of removed) {
        try { const back = await call<Timer>('POST', '/api/timers', { id: t.id, name: t.name, target: t.target, action: t.action, when: t.when }); if (!t.enabled) await call('PATCH', `/api/timers/${back.id}`, { enabled: false }); }
        catch (e) { if (/passed/i.test(e instanceof Error ? e.message : '')) passed++; else other++; }
      }
      await refresh.automation();
      if (passed || other) complain([passed && `${passed} ${passed === 1 ? 'plan' : 'plans'} couldn’t be restored because ${passed === 1 ? 'its' : 'their'} time already passed`, other && `${other} ${other === 1 ? 'plan' : 'plans'} couldn’t be restored`].filter(Boolean).join('. '));
    });
  } catch (e) {
    let lost = 0;
    for (const t of [...removed].reverse()) await call('POST', '/api/timers', { id: t.id, name: t.name, target: t.target, action: t.action, when: t.when }).catch(() => { lost++; });
    await refresh.automation();
    complain(`${e instanceof Error ? e.message : 'That didn’t work'}${lost ? ` (${lost} ${lost === 1 ? 'plan' : 'plans'} couldn’t be restored)` : ''}`);
  }
}
