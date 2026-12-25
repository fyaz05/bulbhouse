import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { DAYLIGHT } from '@core/time';
import { after } from './colour';
import { lookAhead, lookOf, stepsAhead, windowAround, type Draft, type Look, type Step } from './schedule';
import type { Automation, Device, Params, Summary } from '@core/types';

/*
 * What the lights look like on screen, kept outside React.
 *
 * Dragging a slider or the timeline changes many things at once, many times a second. Components
 * listen here for one light and update their own element directly; React only renders when
 * something structural changes (a light goes on or off, or you start looking ahead).
 */
const HOLD_MS = 2500; // after a change by hand, ignore older news from the engine for this long
const EMPTY: Automation = { favourites: [], timers: [], daylight: DAYLIGHT, scenes: [], holiday: { on: false, from: '18:30', to: '23:00' }, place: null };

let devices: Device[] = [], automation = EMPTY, drafts: Draft[] = [], steps: Step[] = [], at: number | null = null;
const summaries = new Map<string, Summary | null>(), now = new Map<string, Look>(), shown = new Map<string, Look>(), held = new Map<string, number>();

type Fn = () => void;
const perLight = new Map<string, Set<Fn>>(), onTime = new Set<Fn>(), onShape = new Set<Fn>(), onPlan = new Set<Fn>();
const add = (set: Set<Fn>, fn: Fn) => { set.add(fn); return () => { set.delete(fn); }; };

export type Shape = { peek: boolean; lit: number; total: number; on: Readonly<Record<string, boolean>> };
let shape: Shape = { peek: false, lit: 0, total: 0, on: {} }, mark = '';

const same = (a: Look | undefined, b: Look) => !!a && a.on === b.on && a.b === b.b && a.rgb[0] === b.rgb[0] && a.rgb[1] === b.rgb[1] && a.rgb[2] === b.rgb[2];
function show() {
  for (const d of devices) {
    const base = now.get(d.key)!, look = at === null ? base : lookAhead(d.key, base, steps, at);
    if (same(shown.get(d.key), look)) continue;
    shown.set(d.key, look); perLight.get(d.key)?.forEach((f) => f());
  }
  const next = `${at !== null}|${devices.map((d) => (shown.get(d.key)!.on ? 1 : 0)).join('')}|${devices.map((d) => d.key).join()}`;
  if (next !== mark) {
    mark = next; const on = Object.fromEntries(devices.map((d) => [d.key, shown.get(d.key)!.on]));
    shape = { peek: at !== null, on, lit: Object.values(on).filter(Boolean).length, total: devices.length }; onShape.forEach((f) => f());
  }
}
/** The schedule at one moment, for components that draw it. Never changed, only replaced. */
export type Plan = { now: number; steps: Step[]; looks: ReadonlyMap<string, Look>; automation: Automation; drafts: Draft[] };
let again: ReturnType<typeof setTimeout> | undefined;
let plan: Plan = { now: Date.now(), steps, looks: now, automation, drafts }, soon: ReturnType<typeof setTimeout> | undefined;
const replan = () => { clearTimeout(soon); soon = undefined; const t = Date.now(); steps = stepsAhead(devices, automation, t, windowAround(t).end, drafts); plan = { now: t, steps, looks: new Map(now), automation, drafts }; onPlan.forEach((f) => f()); };
/** While a slider is being dragged the future changes too, but redrawing it a few times a second is plenty. */
const replanSoon = () => { soon ??= setTimeout(replan, 200); };
const base = (d: Device): Look => (d.online ? lookOf(summaries.get(d.key), d.dimmable !== false) : { on: false, b: 0, rgb: lookOf(summaries.get(d.key)).rgb });

export const live = {
  /** News from the engine. */
  sync(list: Device[]) {
    devices = list; const t = Date.now();
    // news ignored because of a change by hand is looked at again afterwards: the engine may have nothing newer to say
    clearTimeout(again); const wait = Math.max(0, ...list.map((d) => (held.get(d.key) ?? 0) - t)); if (wait) again = setTimeout(() => live.sync(devices), wait + 20);
    for (const d of list) { if ((held.get(d.key) ?? 0) < t || !summaries.has(d.key)) summaries.set(d.key, d.summary); now.set(d.key, base(d)); }
    for (const k of [...now.keys()]) if (!list.some((d) => d.key === k)) { now.delete(k); shown.delete(k); summaries.delete(k); }
    replan(); show();
  },
  schedule(a: Automation) { automation = a; replan(); show(); },
  /** A change made here: shown at once, before the light has answered. */
  patch(key: string, p: Params) {
    const d = devices.find((x) => x.key === key); if (!d) return;
    held.set(key, Date.now() + HOLD_MS); summaries.set(key, after(summaries.get(key) ?? null, p)); now.set(key, base(d)); show(); perLight.get(key)?.forEach((f) => f()); replanSoon();
  },
  /** The light refused: show again what it was last known to do. */
  release(key: string) { held.delete(key); live.sync(devices); },
  /** Look at a later time, or null for now. */
  look(t: number | null) { if (t === at) return; at = t; show(); onTime.forEach((f) => f()); },
  draft(list: Draft[]) { drafts = list; replan(); show(); },
  get at() { return at; }, get steps() { return steps; }, get drafts() { return drafts; }, get devices() { return devices; }, get automation() { return automation; },
  get: (key: string): Look => shown.get(key) ?? { on: false, b: 0, rgb: [255, 184, 116] },
  summary: (key: string) => summaries.get(key) ?? null,
  onLight: (key: string, fn: Fn) => { if (!perLight.has(key)) perLight.set(key, new Set()); return add(perLight.get(key)!, fn); },
  onTime: (fn: Fn) => add(onTime, fn), onPlan: (fn: Fn) => add(onPlan, fn), onShape: (fn: Fn) => add(onShape, fn),
};

/** Which lights are on, and whether we're looking ahead. Renders only when that changes. */
export const useShape = () => useSyncExternalStore(live.onShape, () => shape);

/** Keep one element in step with one light, without rendering. */
export function useLook<T extends Element>(key: string, paint: (el: T, look: Look) => void) {
  const ref = useRef<T>(null), fn = useRef(paint);
  useLayoutEffect(() => { fn.current = paint; if (ref.current) paint(ref.current, live.get(key)); });
  useEffect(() => live.onLight(key, () => { if (ref.current) fn.current(ref.current, live.get(key)); }), [key]);
  return ref;
}
/** Keep one element in step with the time being looked at, without rendering. */
export function useTime<T extends Element>(paint: (el: T, at: number | null) => void) {
  const ref = useRef<T>(null), fn = useRef(paint);
  useLayoutEffect(() => { fn.current = paint; if (ref.current) paint(ref.current, at); });
  useEffect(() => live.onTime(() => { if (ref.current) fn.current(ref.current, at); }), []);
  return ref;
}
/** Renders when the schedule changes. */
export const usePlan = () => useSyncExternalStore(live.onPlan, () => plan);
/** What a light is doing right now, including changes it hasn't answered yet. */
