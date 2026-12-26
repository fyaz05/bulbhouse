import { HOUR, MIN } from '@core/time';
import { timeOfDay, timeText } from './times';
import type { Automation, Device, Place, Timer } from '@core/types';
import { isPhone } from './connection';
import { stepOf } from './schedule';

/* How routines read on screen. */
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Weeks start on Monday here. */
export const WEEK: [number, string, string][] = [[1, 'M', 'Monday'], [2, 'T', 'Tuesday'], [3, 'W', 'Wednesday'], [4, 'T', 'Thursday'], [5, 'F', 'Friday'], [6, 'S', 'Saturday'], [0, 'S', 'Sunday']];
export const sentence = (s: string) => { const t = s.replace(/^the /, ''); return t.charAt(0).toUpperCase() + t.slice(1); };
export const dayOf = (ms: number, now = Date.now()) => { const d = new Date(ms), days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / (24 * HOUR)); return days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday' : Math.abs(days) < 7 ? d.toLocaleDateString('en', { weekday: 'long' }) : d.toLocaleDateString('en', { day: 'numeric', month: 'long' }); };
export const lengthOf = (min: number) => { const h = Math.floor(min / 60), m = min % 60, many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`; return !h ? many(m, 'minute') : m ? `${h} h ${m} min` : many(h, 'hour'); };
/** What a routine does, whatever it is called. */
export const whatItDoes = (t: Pick<Timer, 'action' | 'target'>, devices: Device[], a: Automation) => sentence(stepOf(t as Timer, 0, devices, a).label);

/** A wake-up light is about the moment you want to be up, not when it starts. */
export const leadOf = (t: Pick<Timer, 'action'>) => (t.action.type === 'wake' ? t.action.minutes * MIN : 0);
export function timeOf(t: Timer): string {
  if (t.when.type === 'weekly' && t.when.time) return timeOfDay(t.when.time); const at = t.when.type === 'once' ? t.when.at : t.next; return at ? timeText(at + leadOf(t)) : t.when.type === 'weekly' && t.when.sun === 'sunrise' ? 'Sunrise' : 'Sunset';
}
export const momentOf = (t: Timer, at: number, now?: number) => `${dayOf(at + leadOf(t), now)} ${timeText(at + leadOf(t))}`;
function daysOf(t: Timer): string {
  const w = t.when; if (w.type === 'once') return 'Once';
  const has = (list: number[]) => w.days.length === list.length && list.every((d) => w.days.includes(d));
  const days = w.days.length === 7 ? 'Every day' : has([1, 2, 3, 4, 5]) ? 'Weekdays' : has([0, 6]) ? 'Weekends' : WEEK.filter(([d]) => w.days.includes(d)).map(([d]) => SHORT[d]).join(', '), o = w.offset ?? 0;
  return w.sun ? `${days}, ${o ? `${Math.abs(o)} min ${o < 0 ? 'before' : 'after'}` : 'at'} ${w.sun}` : days;
}
/** Which days, and when next: two pieces, so a narrow line breaks between them. */
export function whenItRuns(t: Timer, now: number, away: boolean, place: Place | null): string[] {
  const w = t.when, days = daysOf(t); if (w.type === 'once') return [`${days}, ${momentOf(t, w.at, now)}${t.enabled && away ? '.' : ''}`, ...(t.enabled && away ? ['Waits until you’re back'] : [])];
  if (!t.enabled) return [days]; if (away) return [`${days}.`, 'Waits until you’re back'];
  if (!t.next) return [`${days}.`, w.sun && !place ? 'Needs your location' : `No ${w.sun ?? 'time'} coming up there`];
  return [`${days}.`, ...(t.skipped ? [`Skips ${dayOf(t.skipped + leadOf(t), now)}, next`] : []), `${t.skipped ? '' : 'Next: '}${momentOf(t, t.next, now)}`];
}

const BRAND = { wiz: 'WiZ', tuya: 'Tuya', hue: 'Hue' };
const strength = (dbm?: number) => (dbm === undefined ? '' : `${dbm > -65 ? 'strong' : dbm > -78 ? 'fair' : 'weak'} signal ${String(dbm).replace('-', '−')}\u00a0dBm`);
export const brandOf = (d: Device) => BRAND[d.driver];
/** Its address, and how well it hears the Wi-Fi. */
export const whereabouts = (d: Device) => [d.ip, strength(d.signal)].filter(Boolean).join(' · ');

/** What has to be awake for things to happen by themselves, and so why something was missed. */
export function awakeWords(demo: boolean): { need: string; missed: string } {
  if (demo) return { need: 'In this demo, routines run only while it is open.', missed: 'the demo was asleep' };
  if (isPhone) return { need: 'Routines, plans, vacation mode and your own scenes run only while Bulbhouse is open on the screen. Android pauses them when you leave it or the phone locks.', missed: 'Bulbhouse wasn’t open on the screen' };
  return { need: 'Routines, vacation mode and your own scenes need this computer awake and Bulbhouse open. You can minimise it.', missed: 'Bulbhouse was closed, or the computer was asleep' };
}
