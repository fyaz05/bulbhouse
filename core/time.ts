import type { Daylight, Place, Timer } from './types.ts';

/* Rules about time that the engine follows and the screens draw. One copy, so the timeline can't lie. */
export const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const DAY_MINUTES = 1440, RISE = 60, WIND_DOWN = 120, EASE = 30;

export const DAYLIGHT: Daylight = { wake: '07:00', bed: '22:30', dayTemp: 5000, dayDimming: 100, nightTemp: 2200, nightDimming: 20, custom: false, steps: [] };

const two = (n: number) => String(n).padStart(2, '0');
export const clock = (ms: number) => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const minutesOf = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h! * 60 + m!; };
export const minuteOfDay = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
/** Minutes from one time of day to the next time it is `to`. */
export const minutesBetween = (from: number, to: number) => (to - from + DAY_MINUTES) % DAY_MINUTES;
export const blend = (a: number, b: number, f: number) => Math.round(a + (b - a) * f);
/** Warm dimming for bulbs without a curve of their own: [warmth, brightness]. */
export const WARM_CURVE: [number, number][] = [[1800, 1], [1800, 10], [2700, 50], [4200, 90], [4200, 100]];
export function warmTemp(dimming: number, curve: [number, number][] | undefined, min: number, max: number) {
  const c = curve?.length ? curve : WARM_CURVE, i = c.findIndex(([, at]) => at >= dimming), [t1, b1] = c[i < 0 ? c.length - 1 : i]!, [t0, b0] = c[Math.max(0, i - 1)]!;
  const temp = i <= 0 || b1 === b0 ? t1 : blend(t0, t1, (dimming - b0) / (b1 - b0));
  return Math.min(max, Math.max(min, temp));
}

/** Brightness and warmth for a moment of the day: an hour's rise, full daylight, a slow wind-down, then night. */
export function daylightAt(c: Daylight, ms: number): { dimming: number; temp: number } {
  const now = minuteOfDay(ms);
  if (c.custom && c.steps.length > 1) { // your own steps, each easing in from the one before
    const s = c.steps, i = (s.findLastIndex((x) => minutesOf(x.time) <= now) + s.length) % s.length, was = s[(i + s.length - 1) % s.length]!, is = s[i]!;
    const f = Math.min(1, minutesBetween(minutesOf(is.time), now) / EASE);
    return { dimming: blend(was.dimming, is.dimming, f), temp: blend(was.temp, is.temp, f) };
  }
  const wake = minutesOf(c.wake), t = minutesBetween(wake, now), awake = minutesBetween(wake, minutesOf(c.bed));
  const f = t < RISE ? t / RISE : t < awake - WIND_DOWN ? 1 : t < awake ? (awake - t) / WIND_DOWN : 0;
  return { dimming: blend(c.nightDimming, c.dayDimming, f), temp: blend(c.nightTemp, c.dayTemp, f) };
}

/** When a timer next runs after `from`. A wake-up light starts early, so it is done on time. */
export function nextRun(t: Pick<Timer, 'when' | 'action'>, from: number, place: Place | null): number | null {
  const w = t.when;
  if (w.type === 'once') return w.at;
  const lead = t.action.type === 'wake' ? t.action.minutes * MIN : 0;
  for (let i = 0; i <= 8; i++) {
    const day = new Date(from); day.setDate(day.getDate() + i);
    if (!w.days.includes(day.getDay())) continue;
    const at = w.sun ? sunOffset(day, place, w.sun, w.offset ?? 0) : day.setHours(...(w.time ?? '00:00').split(':').map(Number) as [number, number], 0, 0);
    if (at !== null && at - lead > from) return at - lead;
  }
  return null;
}
function sunOffset(day: Date, place: Place | null, sun: 'sunrise' | 'sunset', offset: number) {
  const at = place && sunTimes(day, place)[sun];
  return at ? at + offset * MIN : null;
}

/**
 * Sunrise and sunset on a date's local calendar day, from the standard "sunrise equation": good to a
 * couple of minutes. Null where the sun doesn't rise or set.
 */
export function sunTimes(date: Date, { lat, lon }: Place): { sunrise: number | null; sunset: number | null } {
  const RAD = Math.PI / 180, sin = (d: number) => Math.sin(d * RAD), cos = (d: number) => Math.cos(d * RAD), J2000 = 2451545, UNIX = 2440587.5;
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY + UNIX + 0.5 - J2000, j = day - lon / 360 + 0.0009;
  const m = (357.5291 + 0.98560028 * j) % 360, l = (m + 1.9148 * sin(m) + 0.02 * sin(2 * m) + 0.0003 * sin(3 * m) + 282.9372) % 360;
  const noon = J2000 + j + 0.0053 * sin(m) - 0.0069 * sin(2 * l), sinDec = sin(l) * sin(23.4397);
  const c = (sin(-0.833) - sin(lat) * sinDec) / (cos(lat) * Math.sqrt(1 - sinDec * sinDec));
  if (!(Math.abs(c) <= 1)) return { sunrise: null, sunset: null };
  const half = Math.acos(c) / RAD / 360, ms = (julian: number) => Math.round((julian - UNIX) * DAY);
  return { sunrise: ms(noon - half), sunset: ms(noon + half) };
}
