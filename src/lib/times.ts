import { clock } from '@core/time';

/* Times the way this person writes them: 22:30 or 10:30 PM. What is saved is always 22:30. */
const style = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const opts = style.resolvedOptions();
export const twelveHour = opts.hour12 === true || /^h1[12]$/.test(opts.hourCycle ?? '');
export const timeText = (ms: number) => (twelveHour ? style.format(ms) : clock(ms));
/** A saved time of day, such as "22:30". */
export const timeOfDay = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return timeText(new Date(2027, 0, 4, h, m).getTime()); };
/** Short enough for the marks under the timeline. */
export const hourText = (ms: number) => (twelveHour ? new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric' }) : clock(ms));
/** Reads "22:30", "6:30", "0630", or "10:30 PM" into saved "HH:MM", or null if incomplete/invalid. */
export function parseTimeOfDay(text: string): string | null {
  const m = /^\s*(\d{1,2})(?::(\d{2})|(\d{2}))?\s*([ap]\.?m\.?)?\s*$/i.exec(text);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? m[3] ?? '0'), mer = m[4]?.toLowerCase().replace(/\./g, '');
  if (!m[2] && !m[3] && !mer) return null;
  if (min < 0 || min > 59) return null;
  if (mer) {
    if (h < 1 || h > 12) return null;
    h = mer === 'pm' ? (h === 12 ? 12 : h + 12) : (h === 12 ? 0 : h);
  } else if (h < 0 || h > 23) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}
