import type { Limits, Params } from './types.ts';
import { Problem } from './errors.ts';
import { SCENES } from './brands/wiz-scenes.ts';

/* Everything that arrives from outside passes through here before it is used. */
type Bag = Record<string, unknown>;
const isNumber = (v: unknown) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v));

/** A number within a range, or a sentence saying what was expected. */
export function number(v: unknown, name: string, min: number, max: number): number {
  const n = isNumber(v) ? Number(v) : NaN;
  if (!(n >= min && n <= max)) throw new Problem(`${name} must be a number between ${min} and ${max}`);
  return n;
}
export const whole = (v: unknown, name: string, min: number, max: number) => Math.round(number(v, name, min, max));
export const words = (v: unknown, max = 40) => (typeof v === 'string' ? v : '').trim().slice(0, max);
export function time(v: unknown, name: string): string {
  if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new Problem(`${name} must be a time like 07:30`);
  return v;
}
export const object = (v: unknown): Bag => (v && typeof v === 'object' && !Array.isArray(v) ? v as Bag : {});
export function list(v: unknown, max: number): unknown[] { if (!Array.isArray(v) || v.length > max) throw new Problem('The list is damaged or too long'); return v; }

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
/** Numbers a little outside the range are pulled in rather than refused: a slider may overshoot. */
const pulled = (v: unknown, name: string, min: number, max: number) => Math.round(clamp(number(v, name, -1e6, 1e6), min, max));

/** A change to a light, checked. Fields nobody knows are left out. */
export function params(input: unknown): Params {
  const b = object(input), p: Params = {};
  if (b.state !== undefined) { if (typeof b.state !== 'boolean') throw new Problem('state must be true or false'); p.state = b.state; }
  if (b.dimming !== undefined) p.dimming = pulled(b.dimming, 'dimming', 1, 100);
  if (b.r !== undefined || b.g !== undefined || b.b !== undefined) for (const k of ['r', 'g', 'b', 'c', 'w'] as const) p[k] = pulled(b[k] ?? 0, k, 0, 255);
  else if (b.temp !== undefined) p.temp = pulled(b.temp, 'temp', 1000, 10_000);
  else if (b.sceneId !== undefined) {
    const scene = SCENES.get(Number(b.sceneId)); if (!scene) throw new Problem('Unknown scene');
    p.sceneId = scene.id; if (b.speed !== undefined && scene.dynamic) p.speed = pulled(b.speed, 'speed', 10, 200);
  } else if (b.speed !== undefined) p.speed = pulled(b.speed, 'speed', 10, 200);
  if (!Object.keys(p).length) throw new Problem('Nothing to change: expected state, dimming, r/g/b, temp or sceneId');
  if (p.state === undefined && (p.r !== undefined || p.temp !== undefined || p.sceneId !== undefined)) p.state = true;
  return p;
}
/** The same change, within what one light can do. */
export function within(p: Params, l: Limits): Params {
  const out = { ...p };
  if (out.dimming !== undefined) out.dimming = clamp(out.dimming, l.minDimming, 100);
  if (out.temp !== undefined) out.temp = clamp(out.temp, l.tempMin, l.tempMax);
  return out;
}
