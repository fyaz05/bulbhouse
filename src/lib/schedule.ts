import { after, colourOf, kelvin, mix, type RGB } from './colour';
import { DAY, HOUR } from '@core/time';
import type { Automation, Device, History, Summary, Timer } from '@core/types';

/** How a light looks: the only thing the house, the sliders and the timeline need to know. */
export type Look = { on: boolean; b: number; rgb: RGB };
/** Something that will change lights later: a timer, a plan of yours, or a fade that is running. */
export type Step = { at: number; ms: number; label: string; keys: string[]; to: (key: string, from: Look) => Look; plan?: { key: string; id?: string } };
/** A change planned on the timeline that the engine has not saved yet. */
export type Draft = { key: string; at: number; b: number; nightly: boolean };

export const lookOf = (s: Summary | null | undefined, dimmable = true): Look => ({ on: !!s?.on, b: s?.on ? (dimmable ? (s.brightness ?? 100) : 100) : 0, rgb: colourOf(s) });
const dark = (l: Look): Look => ({ on: false, b: 0, rgb: l.rgb });

const keysOf = (target: string, devices: Device[]) => devices.filter((d) => !d.needsKey && (target === 'all' || target === d.key || target === `room:${d.room ?? ''}`)).map((d) => d.key);
function targetName(target: string, devices: Device[]) {
  if (target === 'all') return 'whole house';
  if (target.startsWith('room:')) return `the ${target.slice(5).toLowerCase()}`;
  return devices.find((d) => d.key === target)?.name ?? 'a light';
}
/** Is this timer a simple single-light timeline plan (not a named, weekday-specific, sun, or if-on routine)? */
export const isPlan = (t: Timer) => t.action.type === 'set' && !t.action.ifOn && t.target !== 'all' && !t.target.startsWith('room:') && !t.name && (t.when.type === 'once' || (!t.when.sun && t.when.days.length === 7));
/** Is this an active one-off plan falling within tonight's timeline window? */
export const isTonightPlan = (t: Timer, now = Date.now()) => isPlan(t) && t.enabled && t.when.type === 'once' && t.when.at >= now && t.when.at <= windowAround(now).end;

export function stepOf(t: Timer, at: number, devices: Device[], a: Automation): Step {
  const keys = keysOf(t.target, devices), who = targetName(t.target, devices), act = t.action, base = { at, keys, ms: 0 };
  switch (act.type) {
    case 'on': return { ...base, label: `${who} on`, to: (_, l) => ({ ...l, on: true, b: l.b || 100 }) };
    case 'off': return { ...base, label: `${who} off`, to: (_, l) => dark(l) };
    case 'set': return { ...base, label: act.dimming ? `${who} ${act.ifOn ? 'dims' : 'goes'} to ${act.dimming}%` : `${who} off`, to: (_, l) => (act.ifOn && !l.on ? l : act.dimming ? { ...l, on: true, b: act.dimming } : dark(l)), ...(isPlan(t) ? { plan: { key: t.target, id: t.id } } : {}) };
    case 'wake': return { ...base, ms: act.minutes * 60e3, label: `${who} wakes`, to: () => ({ on: true, b: act.dimming ?? 100, rgb: kelvin(act.temp ?? 4000) }) };
    case 'sleep': return { ...base, ms: act.minutes * 60e3, label: `${who} fades out`, to: (_, l) => dark(l) };
    case 'favourite': {
      const f = a.favourites.find((x) => x.id === act.favourite);
      return { ...base, keys: keys.filter((k) => f?.states[k]), label: f?.name ?? 'a favourite', to: (k, l) => { const s = after(null, f!.states[k]!); return s.on ? { on: true, b: s.brightness ?? (l.b || 100), rgb: colourOf(s) } : dark(l); } };
    }
  }
}

/** Everything still to come between now and `until`, in order. */
export function stepsAhead(devices: Device[], a: Automation, now: number, until: number, drafts: Draft[] = []): Step[] {
  const out: Step[] = [];
  if (!a.holiday.on) for (const t of a.timers) {
    if (!t.enabled || !t.next) continue;
    // a repeating timer can come round again inside the window; a skipped run is already left out of `next`
    for (let at = t.next; at <= until; at += DAY) { if (at >= now - 60e3) out.push(stepOf(t, at, devices, a)); if (t.when.type === 'once' || t.when.days.length < 7) break; }
  }
  for (const d of devices) if (d.fade && d.fade.end > now) out.push({ at: now, ms: d.fade.end - now, keys: [d.key], label: d.fade.kind === 'sleep' ? `${d.name} fades out` : `${d.name} wakes`, to: (_, l) => (d.fade!.kind === 'sleep' ? dark(l) : { ...l, on: true, b: d.fade!.to }) });
  for (const p of drafts) {
    const i = out.findIndex((s) => s.plan?.key === p.key && Math.abs(s.at - p.at) < 60e3); if (i >= 0) out.splice(i, 1); // being changed
    out.push({ at: p.at, ms: 0, keys: [p.key], label: 'your plan', plan: { key: p.key }, to: (_, l) => (p.b ? { ...l, on: true, b: p.b } : dark(l)) });
  }
  return out.sort((x, y) => x.at - y.at || Number(!!x.plan) - Number(!!y.plan));
}

/** How a light will look at `t`, starting from how it looks now. */
export function lookAhead(key: string, from: Look, steps: Step[], t: number): Look {
  let look = from;
  for (const s of steps) {
    if (s.at > t) break;
    if (!s.keys.includes(key)) continue;
    const to = s.to(key, look), f = s.ms ? Math.min(1, (t - s.at) / s.ms) : 1;
    look = f >= 1 ? to : { on: true, b: Math.max(1, Math.round((look.on ? look.b : 0) + (to.b - (look.on ? look.b : 0)) * f)), rgb: look.on ? mix(look.rgb, to.on ? to.rgb : look.rgb, f) : to.rgb };
  }
  return look;
}

/** The next step that really changes something, given how the lights look now. */
export function nextChange(steps: Step[], looks: ReadonlyMap<string, Look>, now: number): Step | undefined {
  return steps.find((s) => s.at > now && s.keys.some((k) => { const l = looks.get(k); if (!l) return false; const a = lookAhead(k, l, steps, s.at - 1), b = lookAhead(k, l, steps, s.at + s.ms + 1); return a.on !== b.on || (b.on && Math.abs(a.b - b.b) > 1); }));
}
/** When this light changes next after `t`, or undefined if nothing is set. */
export const changesAfter = (key: string, steps: Step[], t: number) => steps.find((s) => s.at > t + 60e3 && s.keys.includes(key));

/** How a light looked earlier today; undefined if the engine wasn't watching yet. */
export function lookBack(key: string, history: History, t: number): Look | undefined {
  const list = history[key]; let hit: (Summary & { t: number }) | undefined;
  for (const e of list ?? []) { if (e.t > t) break; hit = e; }
  return hit && lookOf(hit);
}

/** The hours the timeline shows: a little of the past, and the evening or night ahead. */
export function windowAround(now: number) {
  const d = new Date(now - 3.4 * HOUR); d.setMinutes(0, 0, 0);
  return { start: d.getTime(), end: d.getTime() + 14 * HOUR };
}
/** Rows of the timeline: one per light in a small home, one per room in a big one, never taller than the ground allows. */
export type Row = { name: string; y: number; lights: Device[] };
export function timelineRows(rooms: string[], devices: Device[]) {
  const inRoom = (r: string) => devices.filter((d) => (d.room ?? '') === r), title = (r: string) => r || 'Other lights';
  if (devices.length <= 8 && rooms.length <= 4) {
    const rows: Row[] = [], names: { name: string; y: number }[] = []; let y = 0;
    for (const r of rooms) { const top = y; for (const d of inRoom(r)) { rows.push({ name: d.name, y: y + 5, lights: [d] }); y += 10; } names.push({ name: title(r), y: (top + y) / 2 }); y += 6; }
    return { rows, names, height: Math.max(20, y - 6), half: 4.2 };
  }
  const shown = rooms.length > 8 ? rooms.slice(0, 7) : rooms, rows = shown.map((r, i) => ({ name: title(r), y: i * 15 + 7.5, lights: inRoom(r) }));
  if (rooms.length > 8) rows.push({ name: `${rooms.length - 7} more rooms`, y: 7 * 15 + 7.5, lights: rooms.slice(7).flatMap(inRoom) });
  return { rows, names: rows.map(({ name, y }) => ({ name, y })), height: rows.length * 15, half: 4.6 };
}
