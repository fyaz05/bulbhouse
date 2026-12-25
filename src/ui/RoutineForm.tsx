import { useForm, useStore } from '@tanstack/react-form';
import { clock, HOUR, MIN, nextRun, sunTimes } from '@core/time';
import type { Action, Automation, Device, Place, Timer, When } from '@core/types';
import { useEffect, useRef, useState } from 'react';
import { timeText } from '~/lib/times';
import { nameOfWhite, WARMTH } from '~/lib/colour';
import { canLocate, findPlace, placeOf, saveRoutine, setPlace, type Wish } from '~/lib/manage';
import { dayOf, leadOf, lengthOf, WEEK, whatItDoes } from '~/lib/words';
import { Segments, Unfold } from './bits';
import { roomsOf } from './House';
import { Bar, Field, TimeInput } from './Page';

type Does = Action['type'];
type Values = { name: string; does: Does; target: string; dimming: number; temp: number; minutes: number; favourite: string; ifOn: boolean; by: 'days' | 'sunrise' | 'sunset' | 'date' | 'soon'; wait: number; time: string; offset: number; days: number[]; date: string };
const DOES: [Does, string][] = [['off', 'Turn off'], ['on', 'Turn on'], ['set', 'Dim to a level'], ['wake', 'Wake up slowly'], ['sleep', 'Fade out slowly'], ['favourite', 'Bring back a look']];
const isoDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function valuesOf(t: Wish | undefined, a: Automation): Values {
  const base: Values = { name: '', does: 'off', target: 'all', dimming: 40, temp: 4000, minutes: 20, favourite: a.favourites[0]?.id ?? '', ifOn: false, by: 'days', time: '22:30', offset: 0, wait: 30, days: [0, 1, 2, 3, 4, 5, 6], date: isoDay(Date.now() + 24 * HOUR) };
  if (!t) return base; const { type: does, ...rest } = t.action, w = t.when, lead = leadOf(t);
  return { ...base, name: t.name ?? '', target: t.target, does, ...(does === 'wake' ? { dimming: 100 } : {}), ...rest, ...(w.type === 'once' ? { by: 'date', time: clock(w.at + lead), date: isoDay(w.at + lead) } : { by: w.sun ?? 'days', time: w.time ?? base.time, offset: w.offset ?? 0, days: w.days }) };
}
function actionOf(v: Values): Action {
  switch (v.does) {
    case 'on': case 'off': return { type: v.does };
    case 'set': return { type: 'set', dimming: v.dimming, ...(v.ifOn ? { ifOn: true } : {}) };
    case 'wake': return { type: 'wake', minutes: v.minutes, dimming: Math.max(10, v.dimming), temp: v.temp };
    case 'sleep': return { type: 'sleep', minutes: v.minutes };
    case 'favourite': return { type: 'favourite', favourite: v.favourite };
  }
}
const whenOf = (v: Values, now: number): When => (v.by === 'soon' ? { type: 'once', at: now + v.wait * MIN } : v.by === 'date' ? { type: 'once', at: new Date(`${v.date}T${v.time}`).getTime() - (v.does === 'wake' ? v.minutes * MIN : 0) } : v.by === 'days' ? { type: 'weekly', time: v.time, days: v.days } : { type: 'weekly', sun: v.by, offset: v.offset, days: v.days });

/** The time, for words like "today" that must stay true on a page left open. */
export function useNow(every = 20_000) { const [now, set] = useState(Date.now); useEffect(() => { const t = setInterval(() => set(Date.now()), every); return () => clearInterval(t); }, [every]); return now; }

const steps = (...parts: [to: number, by: number][]) => { const out: number[] = []; let n = 0; for (const [to, by] of parts) while (n < to) out.push(n += by); return out; };
const FADE = steps([10, 1], [60, 5], [120, 15]), WAIT = steps([10, 1], [60, 5], [180, 15], [360, 30], [1440, 60]);
/** A bar for a length of time: every minute at first, bigger steps further along. */
function Length({ label, value, list, onChange }: { label: string; value: number; list: number[]; onChange: (n: number) => void }) {
  const [stops] = useState(() => (list.includes(value) ? list : [...list, value].sort((a, b) => a - b)));
  return <Bar label={label} value={Math.max(0, stops.indexOf(value))} min={0} max={stops.length - 1} unit={(i) => lengthOf(stops[i]!)} onChange={(i) => onChange(stops[i]!)} />;
}

/** When the sun rises or sets today, and where that is worked out for. Not a form of its own: it sits inside one. */
function Sun({ sun, place, now }: { sun: 'sunrise' | 'sunset'; place: Place | null; now: number }) {
  const [changing, setChanging] = useState(false), [lat, setLat] = useState(''), [lon, setLon] = useState(''), [busy, setBusy] = useState(false), change = useRef<HTMLButtonElement>(null);
  const norm = (s: string) => s.trim().replace(',', '.'), at = place && sunTimes(new Date(now), place)[sun], parsed = placeOf(`${norm(lat)}, ${norm(lon)}`), fits = !!parsed;
  const save = async (work: () => Promise<unknown>) => { setBusy(true); const ok = await work(); setBusy(false); if (ok) { setChanging(false); setLat(''); setLon(''); requestAnimationFrame(() => change.current?.focus()); } };
  const typed = () => { if (parsed && !busy) void save(() => setPlace(parsed)); };
  const box = (label: string, value: string, set: (s: string) => void, example: string) => <Field label={label}><input className="field" autoComplete="off" value={value} placeholder={example} onChange={(e) => set(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); typed(); } }} onPaste={(e) => { const both = /^\s*(-?\d+(?:\.\d+)?\s*°?\s*[NS]?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?\s*°?\s*[EW]?)\s*$/i.exec(e.clipboardData.getData('text')); if (both) { e.preventDefault(); setLat(both[1]!.trim()); setLon(both[2]!.trim()); } }} /></Field>;
  if (place && !changing) return <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><p>{at ? `Today’s ${sun} is at ${timeText(at)}.` : `There is no ${sun} at your location today.`}</p><button ref={change} type="button" className="underline-grow" onClick={() => setChanging(true)}>Change location</button></div>;
  return (
    <div role="group" aria-label="Your location" className="flex flex-col gap-3">
      <p className="max-w-[36em] text-pretty text-muted">Where is home, roughly? It’s only used to work out the sun, and rounded to about 10 km.{canLocate() && ' You are asked first, and it may be looked up online.'}</p>
      {canLocate() && <button type="button" className="fill self-start" disabled={busy} onClick={() => void save(findPlace)}>Use my location</button>}
      <div className="grid grid-cols-2 gap-3">{box('Latitude', lat, setLat, '28.6')}{box('Longitude', lon, setLon, '77.2')}</div>
      <p className="max-w-[36em] text-pretty text-sm text-muted">A maps app shows both numbers when you press and hold on your home. You can paste them together. South and west start with a minus.</p>
      <div className="flex gap-2"><button type="button" className="fill" disabled={!fits || busy} onClick={typed}>Use these numbers</button>{place && <button type="button" className="fill" onClick={() => setChanging(false)}>Keep the old one</button>}</div>
    </div>
  );
}

/** One routine, asked the way you would say it: what, where, when. `start` fills in a new one. */
export function RoutineForm({ timer, start, devices, automation, done }: { timer?: Timer; start?: Wish; devices: Device[]; automation: Automation; done: () => void }) {
  const from = timer ?? start, { place } = automation, now = useNow(5000);
  const form = useForm({ defaultValues: valuesOf(from, automation), onSubmit: async ({ value }) => { if (await saveRoutine({ name: value.name.trim(), target: value.target, action: actionOf(value), when: whenOf(value, Date.now()) }, timer)) done(); } });
  const v = useStore(form.store, (s) => s.values), busy = useStore(form.store, (s) => s.isSubmitting), put = <K extends keyof Values>(k: K, x: Values[K]) => form.setFieldValue(k, x as never), sun = v.by === 'sunrise' || v.by === 'sunset' ? v.by : null, weekly = !!sun || v.by === 'days', rooms = roomsOf(devices).filter(Boolean);
  const action = actionOf(v), when = whenOf(v, now), next = nextRun({ action, when }, now, place), known = v.target === 'all' || devices.some((d) => d.key === v.target) || rooms.some((r) => v.target === `room:${r}`), look = automation.favourites.some((f) => f.id === v.favourite);
  const problem = !known ? 'Choose where: that light or room is gone' : v.does === 'favourite' && !look ? (automation.favourites.length ? 'Choose a look' : 'Save a look on the Lights page first') : weekly && !v.days.length ? 'Choose at least one day' : sun && !place ? 'Sunrise and sunset need your location' : when.type === 'once' && when.at <= now ? 'That is too soon. Choose a later time' : null;
  const at = (ms: number) => `${dayOf(ms, now)} at ${timeText(ms)}`, end = next ? next + (action.type === 'wake' || action.type === 'sleep' ? action.minutes * MIN : 0) : 0;
  const first = !next ? '' : v.does === 'wake' ? `Starts ${at(next)}, fully bright at ${timeText(end)}` : v.does === 'sleep' ? `Starts ${at(next)}, dark at ${timeText(end)}` : `${weekly ? 'Next:' : 'Runs'} ${at(next)}`;
  return (
    <form className="flex flex-col gap-5 pb-2 pt-3" onSubmit={(e) => { e.preventDefault(); void form.handleSubmit(); }}>
      <div className="grid gap-3 wide:grid-cols-2">
        <Field label="What"><select className="field" value={v.does} onChange={(e) => { const does = e.target.value as Does; put('does', does); if (does !== 'wake') return; if (!from) put('time', '07:00'); if (from?.action.type !== 'set' && from?.action.type !== 'wake') put('dimming', 100); }}>{DOES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Where"><select className="field" value={v.target} onChange={(e) => put('target', e.target.value)}>{!known && <option value={v.target}>Choose</option>}<option value="all">Whole house</option>{rooms.length > 0 && <optgroup label="Rooms">{rooms.map((r) => <option key={r} value={`room:${r}`}>{r}</option>)}</optgroup>}<optgroup label="Lights">{devices.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</optgroup></select></Field>
      </div>
      <Unfold open={v.does !== 'on' && v.does !== 'off'}>
        <div className="grid gap-3 wide:grid-cols-2">
          {v.does === 'favourite' && <Field label="Look"><select className="field" value={v.favourite} onChange={(e) => put('favourite', e.target.value)}>{!look && <option value={v.favourite}>Choose</option>}{automation.favourites.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>}
          {(v.does === 'set' || v.does === 'wake') && <Bar label="Brightness" value={v.dimming} min={v.does === 'wake' ? 10 : 0} max={100} unit={(n) => (n ? `${n}%` : 'Off')} onChange={(n) => put('dimming', n)} />}
          {v.does === 'wake' && <Bar label="Warmth" value={v.temp} min={2200} max={6500} step={100} unit={nameOfWhite} picture={WARMTH} onChange={(n) => put('temp', n)} />}
          {(v.does === 'wake' || v.does === 'sleep') && <Length label="Over" value={v.minutes} list={FADE} onChange={(n) => put('minutes', n)} />}
          {v.does === 'set' && <label className="flex min-h-11 items-center gap-3 self-end"><input type="checkbox" className="size-5 accent-lamp" checked={v.ifOn} onChange={(e) => put('ifOn', e.target.checked)} />Only lights that are on</label>}
        </div>
      </Unfold>
      <div className="flex flex-col gap-3">
        <Segments label="When" value={v.by} options={[{ value: 'days', label: 'Time' }, { value: 'sunset', label: 'Sunset' }, { value: 'sunrise', label: 'Sunrise' }, { value: 'date', label: 'Once' }, { value: 'soon', label: 'Soon' }]} onChange={(by) => put('by', by)} />
        {sun && <Sun sun={sun} place={place} now={now} />}
        <div className="grid gap-3 wide:grid-cols-2">
          {v.by === 'soon' ? <div className="wide:col-span-2"><Length label={v.does === 'wake' || v.does === 'sleep' ? 'Starts in' : 'In'} value={v.wait} list={WAIT} onChange={(n) => put('wait', n)} /></div> : sun ? <div className="wide:col-span-2"><Bar label={v.does === 'wake' ? `Fully bright around ${sun}` : `Around ${sun}`} value={v.offset} min={-180} max={180} step={5} unit={(n) => (n ? `${lengthOf(Math.abs(n))} ${n < 0 ? 'before' : 'after'} ${sun}` : `At ${sun}`)} onChange={(n) => put('offset', n)} /></div> : <Field label={v.does === 'wake' ? 'Fully bright at' : 'Time'}><TimeInput live required value={v.time} onChange={(t) => put('time', t)} /></Field>}
          {v.by === 'date' && <Field label="Date"><input type="date" required className="field" min={isoDay(now)} max={isoDay(now + 365 * 24 * HOUR)} value={v.date} onChange={(e) => put('date', e.target.value)} /></Field>}
        </div>
        {weekly && <div role="group" aria-label="Days" className="flex gap-1.5">{WEEK.map(([d, letter, name]) => <button key={d} type="button" className="day" aria-label={name} aria-pressed={v.days.includes(d)} onClick={() => put('days', v.days.includes(d) ? v.days.filter((x) => x !== d) : [...v.days, d].sort())}>{letter}</button>)}</div>}
      </div>
      <Field label="Name, if you like"><input className="field" maxLength={40} autoComplete="off" value={v.name} placeholder={known ? whatItDoes({ target: v.target, action }, devices, automation) : ''} onChange={(e) => put('name', e.target.value)} /></Field>
      <div className="flex flex-wrap items-center justify-end gap-2"><p className="mr-auto text-muted">{problem ?? first}</p><span className="ml-auto flex gap-2"><button type="button" className="fill" onClick={done}>Cancel</button><button type="submit" className="fill solid" disabled={!!problem || busy}>{timer ? (timer.enabled ? 'Save' : 'Save & switch on') : 'Add routine'}</button></span></div>
    </form>
  );
}
