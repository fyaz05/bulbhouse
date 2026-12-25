import { DAY, daylightAt, HOUR, minutesBetween, minutesOf } from '@core/time';
import type { Action, Automation, Daylight, Device, Timer, When } from '@core/types';
import { Link } from '@tanstack/react-router';
import { ChevronDown, Plus, X } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useEffect, useRef, useState } from 'react';
import { clearNightPlans, edit } from '~/lib/actions';
import { useConnection } from '~/lib/connection';
import { css, kelvin, nameOfWhite, WARMTH } from '~/lib/colour';
import { useHome } from '~/lib/home';
import { clearMissedRoutine, deleteRoutine, saveDaylight, setAway, skipNext, switchRoutine, tryRoutine, type Wish } from '~/lib/manage';
import { isPlan, isTonightPlan } from '~/lib/schedule';
import { hourText, timeOfDay, twelveHour } from '~/lib/times';
import { awakeWords, dayOf, leadOf, momentOf, timeOf, whatItDoes, whenItRuns } from '~/lib/words';
import { Segments, Toggle, Unfold } from '~/ui/bits';
import { Bar, Field, Page, Section, TimeInput } from '~/ui/Page';
import { RoutineForm, useNow } from '~/ui/RoutineForm';

type Around = { devices: Device[]; automation: Automation; now: number; why: string; onCopy: (w: Wish) => void };
function Row({ t, open, onOpen, devices, automation, now, why, onCopy }: Around & { t: Timer; open: boolean; onOpen: () => void }) {
  const does = whatItDoes(t, devices, automation), what = t.name || does, away = automation.holiday.on, time = timeOf(t), head = useRef<HTMLButtonElement>(null);
  return (
    <m.li layout="position" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -24, transition: { duration: 0.16 } }} className={`rounded-2xl transition-colors duration-200 ${open ? '-mx-2.5 bg-panel px-2.5 py-1.5' : ''}`}>
      <div className="flex items-center gap-1.5 wide:gap-2.5">
        <button ref={head} type="button" onClick={onOpen} aria-expanded={open} className="group flex min-h-[68px] min-w-0 flex-1 items-center gap-4 rounded-xl py-1.5 text-left wide:gap-6">
          <span className={`min-w-[78px] flex-none tabular-nums tracking-tight transition-colors ${/\d/.test(time) ? 'whitespace-nowrap text-[26px]' : 'text-xl'} ${t.enabled ? '' : 'text-muted'}`}>{time}</span>
          <span className={`min-w-0 flex-1 text-[17px] leading-tight ${t.enabled ? '' : 'text-muted'}`}><span className="line-clamp-2">{what}</span>{what.toLowerCase() !== does.toLowerCase() && <small className="mt-0.5 block text-sm leading-snug">{does}</small>}<small className="mt-0.5 block text-pretty text-sm leading-snug text-muted">{isPlan(t) && <span className="mr-1.5 rounded bg-track px-1.5 py-px text-xs text-ink">Plan</span>}{whenItRuns(t, now, away, automation.place).map((x) => <span key={x}><span className="inline-block">{x}</span> </span>)}</small>{t.missed && <small className="mt-0.5 block text-pretty text-sm leading-snug text-danger">Missed {momentOf(t, t.missed, now)}: {why}</small>}</span>
          <ChevronDown size={20} aria-hidden="true" className={`flex-none text-muted transition group-hover:text-ink ${open ? 'rotate-180' : ''}`} />
        </button>
        <Toggle on={t.enabled} label={`${what}, ${time}`} onChange={(on) => void switchRoutine(t, on)} />
      </div>
      {t.missed && !open && <div className="mb-1 flex flex-wrap gap-2 pl-[94px] wide:pl-[102px]"><button type="button" className="fill min-h-10! px-3! text-sm" onClick={async () => { if (await tryRoutine(t)) await clearMissedRoutine(t); }}>Run now</button><button type="button" className="fill quiet mr-0! min-h-10! px-2.5! text-sm" onClick={() => void clearMissedRoutine(t)}>Dismiss</button></div>}
      <Unfold open={open}>
        <div className="px-1">
          <div className="flex flex-wrap gap-2 pt-1"><button type="button" className="fill" onClick={() => void tryRoutine(t)}>Try it now</button>{t.enabled && !away && t.next && t.when.type === 'weekly' && <button type="button" className="fill" onClick={() => void skipNext(t, !t.skipped)}>{t.skipped ? 'Don’t skip' : `Skip ${dayOf(t.next + leadOf(t), now)}`}</button>}<button type="button" className="fill" onClick={() => onCopy({ target: t.target, action: t.action, when: t.when })}>Duplicate</button><button type="button" className="fill" onClick={() => void deleteRoutine(t)}>Delete</button></div>
          <RoutineForm key={JSON.stringify([t.name, t.action, t.when, t.target])} timer={t} devices={devices} automation={automation} done={() => { onOpen(); head.current?.focus({ preventScroll: true }); }} />
        </div>
      </Unfold>
    </m.li>
  );
}

const EVERY = [0, 1, 2, 3, 4, 5, 6];
/** Good first routines, until there are a few. Each opens the form, filled in. */
function ideas(timers: Timer[], devices: Device[]): [string, Wish][] {
  const bedroom = devices.find((d) => /bed/i.test(d.room ?? ''))?.room, light = devices.find((d) => /bed/i.test(d.name)) ?? devices.find((d) => d.dimmable) ?? devices[0], daily = (time: string, days = EVERY): When => ({ type: 'weekly', time, days });
  const all: [string, string, Action, When][] = [
    [`Everything off at ${timeOfDay('23:00')}`, 'all', { type: 'off' }, daily('23:00')], [`Wake me at ${timeOfDay('07:00')}`, bedroom ? `room:${bedroom}` : (light?.key ?? 'all'), { type: 'wake', minutes: 20, dimming: 100, temp: 4000 }, daily('07:00', [1, 2, 3, 4, 5])],
    ['Lights on at sunset', 'all', { type: 'on' }, { type: 'weekly', sun: 'sunset', offset: 0, days: EVERY }], [`Dim the lights at ${timeOfDay('21:30')}`, 'all', { type: 'set', dimming: 40, ifOn: true }, daily('21:30')],
  ];
  return timers.length > 4 ? [] : all.filter(([, , action]) => !timers.some((t) => t.action.type === action.type)).map(([label, target, action, when]) => [label, { target, action, when }]);
}

/** Brightness over a whole day, in the colour the lights will have. */
function DayCurve({ d }: { d: Daylight }) {
  const midnight = new Date().setHours(0, 0, 0, 0), at = (h: number) => daylightAt(d, midnight + h * HOUR), hours = Array.from({ length: 97 }, (_, i) => i / 4), now = ((Date.now() - midnight) / DAY) * 96;
  return (
    <div aria-hidden="true">
      <svg viewBox="0 0 96 26" preserveAspectRatio="none" className="h-28 w-full rounded-xl bg-earth"><defs><linearGradient id="day">{hours.filter((h) => h % 1 === 0).map((h) => <stop key={h} offset={h / 24} stopColor={css(kelvin(at(h).temp))} />)}</linearGradient></defs><path fill="url(#day)" d={`M0 26${hours.map((h) => `L${h * 4} ${26 - at(h).dimming * 0.23}`).join('')}V26z`} /><path d={`M${now} 0V26`} className="stroke-ink" strokeDasharray="none" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>
      <div className="mt-1.5 flex justify-between text-sm tabular-nums text-muted">{[0, 6, 12, 18, 24].map((h) => <span key={h}>{h === 24 && !twelveHour ? '24:00' : hourText(midnight + h * HOUR)}</span>)}</div>
    </div>
  );
}
function DayAndNight({ saved, devices }: { saved: Daylight; devices: Device[] }) {
  const [d, setD] = useState(saved), latest = useRef(saved), able = devices.filter((x) => x.tunableWhite && x.dimmable && !x.needsKey), key = JSON.stringify(saved);
  const nextId = useRef(saved.steps.length), [rowIds, setRowIds] = useState(() => saved.steps.map((_, i) => i));
  latest.current = d;
  useEffect(() => { const next = JSON.parse(key) as Daylight; latest.current = next; setD(next); setRowIds((cur) => (cur.length === next.steps.length ? cur : next.steps.map(() => nextId.current++))); }, [key]);
  const badSpan = !d.custom && minutesBetween(minutesOf(d.wake), minutesOf(d.bed)) < 240;
  const keep = async (next: Daylight, ids?: number[]): Promise<boolean> => {
    latest.current = next; setD(next); if (ids) setRowIds(ids);
    if (!next.custom && minutesBetween(minutesOf(next.wake), minutesOf(next.bed)) < 240) return true;
    const ok = await saveDaylight(next, saved);
    if (!ok) { setD(saved); setRowIds(saved.steps.map(() => nextId.current++)); return false; }
    return true;
  };
  const step = (base: Daylight, i: number, p: Partial<Daylight['steps'][number]>) => ({ ...base, steps: base.steps.map((s, k) => (k === i ? { ...s, ...p } : s)) });
  const own = () => { const cur = latest.current, steps = cur.steps.length > 1 ? cur.steps : [{ time: cur.wake, dimming: cur.dayDimming, temp: cur.dayTemp }, { time: cur.bed, dimming: cur.nightDimming, temp: cur.nightTemp }]; return keep({ ...cur, custom: true, steps }, steps.map(() => nextId.current++)); };
  const more = () => {
    const cur = latest.current, gaps = cur.steps.map((s, i) => { const a = minutesOf(s.time), len = (minutesOf(cur.steps[(i + 1) % cur.steps.length]!.time) - a + 1440) % 1440; return { at: (a + Math.round(len / 2)) % 1440, len }; }).sort((x, y) => y.len - x.len), { at } = gaps[0]!;
    const added = { time: `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`, dimming: 60, temp: 3000 };
    const paired = [...cur.steps.map((s, k) => ({ s, id: rowIds[k] ?? nextId.current++ })), { s: added, id: nextId.current++ }].sort((x, y) => minutesOf(x.s.time) - minutesOf(y.s.time));
    void keep({ ...cur, steps: paired.map((x) => x.s) }, paired.map((x) => x.id));
  };
  return (
    <Section title="Follow the day" text="Bright and cool by day, dim and warm by night. Change a light by hand and it waits until you next switch it on.">
      <DayCurve d={d} />
      <h3 className="mb-2 mt-5 text-sm text-muted">Lights that follow the day</h3><div className="flex flex-wrap gap-2" role="group" aria-label="Lights that follow the day">{able.map((l) => <button key={l.key} type="button" className="fill" aria-pressed={!!l.auto} onClick={() => void edit(l, { dayNight: !l.auto })}>{l.name}{l.auto?.paused && ', waiting'}</button>)}{!able.length && <p className="text-muted">None of your lights can change both brightness and warmth.</p>}</div>
      <div className="mt-6 flex flex-col gap-4">
        <Segments label="Shape of the day" value={d.custom ? 'own' : 'simple'} options={[{ value: 'simple', label: 'Simple' }, { value: 'own', label: 'My own steps' }]} onChange={(v) => void (v === 'own' ? own() : keep({ ...latest.current, custom: false }))} />
        <p className="-mt-1 max-w-[36em] text-pretty text-muted">{d.custom ? 'Each step eases in over half an hour and lasts until the next.' : 'Brightens for an hour from when you wake up, and winds down over the two hours before bedtime.'}</p>
        {!d.custom ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Wake up"><TimeInput value={d.wake} onChange={(wake) => void keep({ ...latest.current, wake })} /></Field><Field label="Bedtime"><TimeInput value={d.bed} onChange={(bed) => void keep({ ...latest.current, bed })} /></Field>
            {badSpan && <p role="alert" className="col-span-2 text-sm text-danger">Bedtime must be at least 4 hours after wake up. Changes won’t save until fixed.</p>}
            <Bar label="Day brightness" value={d.dayDimming} min={1} max={100} unit={(n) => `${n}%`} onChange={(n) => setD((cur) => { const next = { ...cur, dayDimming: n }; latest.current = next; return next; })} onDone={(n) => void keep({ ...latest.current, dayDimming: n })} /><Bar label="Night brightness" value={d.nightDimming} min={1} max={100} unit={(n) => `${n}%`} onChange={(n) => setD((cur) => { const next = { ...cur, nightDimming: n }; latest.current = next; return next; })} onDone={(n) => void keep({ ...latest.current, nightDimming: n })} />
            <Bar label="Day warmth" value={d.dayTemp} min={2200} max={6500} step={100} picture={WARMTH} unit={nameOfWhite} onChange={(n) => setD((cur) => { const next = { ...cur, dayTemp: n }; latest.current = next; return next; })} onDone={(n) => void keep({ ...latest.current, dayTemp: n })} /><Bar label="Night warmth" value={d.nightTemp} min={2200} max={6500} step={100} picture={WARMTH} unit={nameOfWhite} onChange={(n) => setD((cur) => { const next = { ...cur, nightTemp: n }; latest.current = next; return next; })} onDone={(n) => void keep({ ...latest.current, nightTemp: n })} />
          </div>
        ) : (
          <><ul className="flex flex-col gap-4">{d.steps.map((s, i) => <li key={rowIds[i] ?? i} className="grid grid-cols-[1fr_1fr_44px] items-end gap-3 wide:grid-cols-[150px_1fr_1fr_44px]">
            <Field label="From" className="max-wide:col-span-2"><TimeInput value={s.time} onChange={(time) => { const paired = step(latest.current, i, { time }).steps.map((st, k) => ({ st, id: rowIds[k] ?? nextId.current++ })).sort((x, y) => minutesOf(x.st.time) - minutesOf(y.st.time)); return keep({ ...latest.current, steps: paired.map((x) => x.st) }, paired.map((x) => x.id)); }} /></Field>
            <button type="button" aria-label={`Remove the step at ${s.time}`} disabled={d.steps.length < 3} onClick={() => void keep({ ...latest.current, steps: latest.current.steps.filter((_, k) => k !== i) }, rowIds.filter((_, k) => k !== i))} className="grid size-11 place-items-center rounded-xl text-muted hover:bg-raised hover:text-ink disabled:opacity-30 wide:order-last"><X size={18} /></button>
            <Bar label="Brightness" value={s.dimming} min={1} max={100} unit={(n) => `${n}%`} onChange={(n) => setD((cur) => { const next = step(cur, i, { dimming: n }); latest.current = next; return next; })} onDone={(n) => void keep(step(latest.current, i, { dimming: n }))} /><div className="max-wide:col-span-2"><Bar label="Warmth" value={s.temp} min={2200} max={6500} step={100} picture={WARMTH} unit={nameOfWhite} onChange={(n) => setD((cur) => { const next = step(cur, i, { temp: n }); latest.current = next; return next; })} onDone={(n) => void keep(step(latest.current, i, { temp: n }))} /></div>
          </li>)}</ul>{d.steps.length < 8 && <button type="button" className="fill self-start" onClick={more}><Plus size={18} />Add a step</button>}</>
        )}
      </div>
    </Section>
  );
}

export function Routines() {
  const { devices = [], automation, loading } = useHome(), { info, demo } = useConnection(), [open, setOpen] = useState<string | null>(null), [fresh, setFresh] = useState<{ n: number; start?: Wish }>({ n: 0 }), now = useNow(), panel = useRef<HTMLDivElement>(null), add = useRef<HTMLButtonElement>(null), making = open === 'new';
  // the form opens at the top, maybe far from the button that asked for it: go there
  useEffect(() => {
    const el = panel.current; if (!making || !el) return; el.querySelector('select')?.focus({ preventScroll: true });
    const { top } = el.getBoundingClientRect(); if (top < 112 || top > innerHeight / 2) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [making, fresh.n]);
  if (!automation) return null;
  const begin = (start?: Wish) => { setFresh({ n: fresh.n + 1, start }); setOpen('new'); }, { timers, holiday } = automation, sorted = [...timers].sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.next ?? Infinity) - (b.next ?? Infinity) || 0), next = holiday.on ? undefined : sorted.find((t) => t.enabled && t.next), { need, missed } = awakeWords(demo), first = ideas(timers, devices), none = !devices.length && !loading, nightPlans = timers.filter((t) => isTonightPlan(t, now)), awayGapShort = minutesBetween(minutesOf(holiday.from), minutesOf(holiday.to)) < 60;
  return (
    <Page title="Routines" text={holiday.on ? 'Vacation mode is on, so your routines are waiting.' : next ? `Next: ${whatItDoes(next, devices, automation)}, ${dayOf(next.next! + leadOf(next), now)} at ${timeOf(next)}.` : none ? 'Add a light first. Then it can look after itself.' : 'Lights that look after themselves.'} aside={none ? <Link to="/add" className="fill solid">Add lights</Link> : <button ref={add} type="button" className="fill solid" onClick={() => begin()}><Plus size={18} />New routine</button>}>
      <div>
        <div ref={panel} className="scroll-mt-20 wide:scroll-mt-24"><Unfold open={making}><div className="mb-4 rounded-2xl bg-panel p-4 wide:p-5"><h2 className="text-lg">New routine</h2><RoutineForm key={fresh.n} start={fresh.start} devices={devices} automation={automation} done={() => { setOpen(null); add.current?.focus({ preventScroll: true }); }} /></div></Unfold></div>
        <ul className={`flex flex-col gap-1 ${holiday.on ? 'opacity-80' : ''}`}><AnimatePresence initial={false}>{sorted.map((t) => <Row key={t.id} t={t} devices={devices} automation={automation} now={now} why={missed} onCopy={begin} open={open === t.id} onOpen={() => setOpen(open === t.id ? null : t.id)} />)}</AnimatePresence></ul>
        {nightPlans.length > 0 && <button type="button" className="fill mt-4" onClick={() => void clearNightPlans()}>Clear tonight’s plans ({nightPlans.length})</button>}
        <Unfold open={!making && !none && first.length > 0}><div className={timers.length ? 'pt-4' : ''}><p className="text-muted">{timers.length ? 'Another idea' : 'No routines yet. Start with one of these, and change what you like.'}</p><div className="mt-2 flex flex-wrap gap-2">{first.map(([label, wish]) => <button key={label} type="button" className="fill" onClick={() => begin(wish)}>{label}</button>)}</div></div></Unfold>
        {timers.length >= 40 && <p className="mt-3 text-sm text-muted">{timers.length} of 50 routines used.</p>}
        <p className="mt-5 max-w-[36em] text-pretty text-sm text-muted">{need}</p>
        {info?.autostart === false && <Link to="/settings" className="underline-grow text-sm">Start it with the computer</Link>}
      </div>
      <DayAndNight saved={automation.daylight} devices={devices} />
      <Section title="Vacation mode" text="While you’re away, dimmable lights come and go in the evening at 70% warm white (2700 K); plugs switch on and off. Turning it off switches off the lights it lit. Your routines wait until you’re back." action={<Toggle on={holiday.on} label="Vacation mode" onChange={(on) => void setAway({ on })} />}>
        <div className="grid grid-cols-2 gap-3"><Field label="From"><TimeInput value={holiday.from} onChange={(from) => setAway({ from }).then(Boolean)} /></Field><Field label="Until"><TimeInput value={holiday.to} onChange={(to) => setAway({ to }).then(Boolean)} /></Field></div>
        {awayGapShort && <p role="alert" className="mt-2 text-sm text-danger">Leave at least an hour between start and end.</p>}
      </Section>
    </Page>
  );
}
