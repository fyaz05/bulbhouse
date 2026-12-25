import { Dialog } from '@base-ui/react/dialog';
import { Popover } from '@base-ui/react/popover';
import { Link } from '@tanstack/react-router';
import { ChevronDown, Plus, Undo2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { applyFavourite, averageOf, clearNightPlans, deletePlan, dimRoomTo, hold, isNightly, keepPlan, letGo, plan as planLights, resetNightly, room as switchRoom, saveFavourite, setNightly } from '~/lib/actions';
import { useHome } from '~/lib/home';
import { planHouse } from '~/lib/houseplan';
import { glideTo } from '~/lib/motion';
import { undoLast, useUndoable } from '~/lib/toast';
import { live, usePlan, useShape } from '~/lib/live';
import { isPlan, isTonightPlan, nextChange, timelineRows, windowAround } from '~/lib/schedule';
import { timeText } from '~/lib/times';
import type { Device, Favourite, Scene } from '@core/types';
import { At, Changing, Segments, Swatch, Unfold } from '~/ui/bits';
import { House, isLit, roomsOf } from '~/ui/House';
import { favouriteColours } from '~/ui/LightDetails';
import { RoomPanel } from '~/ui/RoomPanel';
import { LightRow } from '~/ui/LightRow';
import { Message } from '~/ui/Message';
import { nextInWords, Timeline } from '~/ui/Timeline';

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const count = (n: number) => `${WORDS[n] ?? n} ${n === 1 ? 'light' : 'lights'} on`;
/** The hint about windows is only useful until you've switched something. */
const sameAs = (f: Favourite) => { const looks = Object.entries(f.states).filter(([k]) => live.devices.some((d) => d.key === k && d.online)); return looks.length > 0 && looks.every(([k, p]) => { const s = live.summary(k); return s && s.on === (p.state !== false) && (!s.on || ((p.dimming === undefined || Math.abs((s.brightness ?? 0) - p.dimming) < 2) && (p.temp === undefined || (s.mode === 'white' && Math.abs((s.temp ?? 0) - p.temp) < 60)) && (p.r === undefined || (s.mode === 'color' && (['r', 'g', 'b', 'c', 'w'] as const).every((k) => Math.abs((s[k] ?? 0) - (p[k] ?? 0)) < 4))) && (p.sceneId === undefined || s.sceneId === p.sceneId))); }); };

function SaveLook({ rooms }: { rooms: string[] }) {
  const [open, setOpen] = useState(false), [without, setWithout] = useState<string[]>([]), [busy, setBusy] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={(o) => { setOpen(o); setWithout([]); setBusy(false); }}>
      <Dialog.Trigger className="fill quiet mr-0! flex-none justify-center gap-1.5! max-wide:min-h-[52px] max-wide:flex-col max-wide:gap-0.5! max-wide:px-0! max-wide:text-[13px]" title="Save how the lights look now"><Plus size={18} />Save<span className="max-wide:sr-only"> look</span></Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-20 bg-earth/80 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 z-20 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-panel p-7 transition duration-200 ease-settle data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0">
          <form onSubmit={async (e) => { e.preventDefault(); if (busy) return; const name = String(new FormData(e.currentTarget).get('name')).trim(); if (!name) return; setBusy(true); const ok = await saveFavourite(name, rooms.filter((r) => !without.includes(r)), rooms.length); setBusy(false); if (ok) setOpen(false); }}>
            <Dialog.Title className="text-xl">Save this look</Dialog.Title>
            <Dialog.Description className="mt-1.5 text-muted">One tap will bring these lights back to how they are now.</Dialog.Description>
            <label className="mt-5 block text-sm text-muted">Name<input name="name" required maxLength={40} autoComplete="off" placeholder="Reading" className="field mt-1" /></label>
            {rooms.length > 1 && <div role="group" aria-label="Rooms in this look" className="mt-4 flex flex-wrap gap-2">{rooms.map((r) => <button key={r} type="button" className="fill" aria-pressed={!without.includes(r)} disabled={!without.includes(r) && without.length === rooms.length - 1} onClick={() => setWithout(without.includes(r) ? without.filter((x) => x !== r) : [...without, r])}>{r || 'Other lights'}</button>)}</div>}
            <div className="mt-6 flex justify-end gap-2"><Dialog.Close className="fill">Cancel</Dialog.Close><button type="submit" disabled={busy} className="fill solid">Save</button></div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type Shown = { f: Favourite; on: boolean };
/** Saved looks that didn't fit on the first line. */
function MoreLooks({ looks }: { looks: Shown[] }) {
  return (
    <Popover.Root>
      <Popover.Trigger className="fill flex-none justify-center wide:px-3.5! max-wide:min-h-[52px] max-wide:px-1! max-wide:text-[15px]">More</Popover.Trigger>
      <Popover.Portal><Popover.Positioner sideOffset={8} align="end" collisionPadding={16} className="z-20"><Popover.Popup aria-label="More looks" className="grid max-h-[min(24rem,var(--available-height))] w-60 gap-1.5 overflow-y-auto rounded-2xl bg-panel p-3 shadow-lg transition duration-200 ease-settle data-ending-style:opacity-0 data-starting-style:translate-y-1 data-starting-style:opacity-0">
        {looks.map(({ f, on }) => <Popover.Close key={f.id} aria-pressed={on} onClick={() => void applyFavourite(f)} className="fill pl-2.5!"><Swatch colours={favouriteColours(f.states)} /><span className="truncate">{f.name}</span></Popover.Close>)}
      </Popover.Popup></Popover.Positioner></Popover.Portal>
    </Popover.Root>
  );
}

/** As many as fit on one line. With more, the last place goes to the button that shows them all. */
const FIRST = 4;
/** Something to press inside a line of text: big enough for a thumb, without pushing the lines apart. */
const INLINE = 'underline-grow -my-2.5 mr-3 text-ink!';
export function Lights() {
  const { devices = [], automation, history, scenes, loading } = useHome(), shape = useShape(), schedule = usePlan(), undoable = useUndoable();
  const [chosen, setOpen] = useState<string | null>(), [hot, setHot] = useState<string | null>(null), [nightly, setN] = useState(isNightly);
  useEffect(() => () => resetNightly(), []);
  const { peek, lit } = shape, rooms = roomsOf(devices), looks = (automation?.favourites ?? []).map((f) => ({ f, on: !peek && schedule.looks.size > 0 && sameAs(f) }));
  const nightPlans = (automation?.timers ?? []).filter((t) => isTonightPlan(t)), activePlans = (automation?.timers ?? []).filter((t) => isPlan(t) && t.enabled && t.next !== null && t.next <= windowAround(schedule.now).end);
  if (loading) return <p className="m-auto text-muted">Finding your lights…</p>;
  if (!devices.length) return (
    <div className="mx-auto grid w-full max-w-[1360px] flex-1 content-center gap-4 px-5 wide:px-12"><h1 className="text-[40px] leading-tight tracking-[-0.035em] wide:text-[56px]">No lights yet</h1><p className="max-w-[34em] text-muted">Let’s find them. It takes about a minute.</p><Link to="/add" className="fill solid justify-self-start">Add lights</Link></div>
  );
  // the timeline says this too, but has no room for it in a narrow window
  const next = lit && nextChange(schedule.steps, schedule.looks, schedule.now) ? nextInWords(schedule, lit) : '';
  const title = lit === 0 ? 'The house is dark' : lit === devices.length ? 'Every light is on' : count(lit);
  // with one light there is nothing to choose between, so it starts open
  const open = chosen === undefined ? (devices.length === 1 ? devices[0]!.key : null) : chosen, answering = devices.filter((d) => d.online).length, more = looks.length > FIRST;
  // the ground is as deep as the timeline needs, and the house as wide as its height allows
  const ground = `${Math.max(150, timelineRows(rooms, devices).height + 78)}px`, shapeOfHouse = 640 / planHouse(rooms.map((name) => ({ name, panes: devices.filter((d) => (d.room ?? '') === name).length }))).height;
  return (
    <div className="flex flex-1 flex-col" style={{ '--ground': ground } as CSSProperties}>
      <div className="mx-auto w-full max-w-[1360px] max-wide:contents wide:grid wide:flex-1 wide:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)] wide:gap-x-22 wide:px-12">
        <div className="pointer-events-none z-[2] flex flex-col px-5 pt-3 *:pointer-events-auto wide:sticky wide:top-[76px] wide:h-[calc(100svh-76px-var(--bar))] wide:self-start wide:px-0 wide:pb-[var(--ground)] wide:pt-9 [@media(max-height:780px)]:wide:pt-4">
          <div className="flex items-start justify-between gap-3"><h1 className="text-balance text-[34px] leading-[1.02] tracking-[-0.035em] wide:text-[56px] [@media(max-height:780px)]:wide:text-[42px]">{peek ? <At before="At " /> : <Changing id={title}>{title}</Changing>}</h1>{undoable && !peek && <button type="button" className="fill quiet mr-0! flex-none" title={`Undo: ${undoable}`} onClick={undoLast}><Undo2 size={18} />Undo</button>}</div>
          <p className="mt-1.5 text-muted max-wide:min-h-12 wide:mt-3.5 [@media(max-height:780px)]:wide:mt-2">{peek ? `${lit ? count(lit) : 'Everything off'}. Change a light to plan it.` : <><span className={lit && !automation?.holiday.on ? (next ? 'max-wide:hidden' : '') : 'hidden'}>Tap a window to switch it, drag to dim.</span>{next && !automation?.holiday.on && <span className="wide:hidden">{next}.</span>}<span className={lit ? 'hidden' : ''}>{nextInWords(schedule, lit)}.</span></>}
            {/* the rest of the line is only there when there is something to say, and never makes it taller */}
            {!peek && answering < devices.length && <span className="whitespace-nowrap"> {answering} of {devices.length} answering.</span>}
            {!peek && automation?.holiday.on && <> <Link to="/routines" className={INLINE}>Vacation mode is on</Link></>}
          </p>
          <div className="my-3 min-h-[52px] wide:mb-0 wide:mt-7 wide:min-h-11 [@media(max-height:780px)]:wide:mt-4">
            {peek ? (
              <div className="flex h-[52px] items-center gap-3 wide:h-11"><button type="button" className="fill solid max-wide:hidden" onClick={() => glideTo(null)}>Back to now</button><Segments label="Repeat this plan" value={nightly ? 'every' : 'tonight'} options={[{ value: 'tonight', label: 'Tonight' }, { value: 'every', label: 'Every night' }]} onChange={(v) => { setN(v === 'every'); void setNightly(v === 'every'); }} /></div>
            ) : (
              <div className="grid auto-cols-fr grid-flow-col gap-1.5 wide:flex wide:flex-wrap wide:gap-2">
                {looks.slice(0, more ? FIRST - 1 : FIRST).map(({ f, on }) => <button key={f.id} type="button" aria-pressed={on} onClick={() => void applyFavourite(f)} title={f.name} className="fill max-wide:min-w-0 max-wide:min-h-[52px] max-wide:flex-col max-wide:justify-center max-wide:gap-1 max-wide:px-1! max-wide:text-[15px] wide:pl-2.5!"><Swatch colours={favouriteColours(f.states)} /><span className="max-w-full truncate">{f.name}</span></button>)}
                {more && <MoreLooks looks={looks.slice(FIRST - 1)} />}
                <SaveLook rooms={rooms} />
              </div>
            )}
          </div>
          <div className="relative h-0 max-wide:hidden"><Message className="absolute top-3 z-[3] w-full" /></div>
          <div className="@container-[size] mt-auto min-h-0 max-wide:mx-auto max-wide:h-[190px] max-wide:w-full wide:mt-[84px] wide:flex-1 [@media(max-height:780px)]:wide:mt-[64px]">
            <div className="mx-auto flex h-full items-end wide:mx-0" style={{ width: `min(100cqw, 100cqh * ${shapeOfHouse}, 620px)` }}><House devices={devices} hot={hot} onHot={setHot} /></div>
          </div>
        </div>
        <div className="plans flex flex-col gap-[26px] max-wide:order-3 max-wide:px-5 max-wide:pb-8 max-wide:pt-2.5 wide:pb-[calc(var(--ground)+40px)] wide:pt-7">
          {rooms.map((name) => { const ls = devices.filter((d) => (d.room ?? '') === name); return <Room key={name} name={name} lights={ls} scenes={scenes} lit={isLit(shape, ls)} peek={peek} open={open} onOpen={(k) => setOpen(open === k ? null : k)} onHot={setHot} />; })}
          {!peek && <Link to="/add" className="fill quiet mr-0! -ml-3 self-start"><Plus size={18} />Add lights</Link>}
          {peek && (
            <div className="flex flex-col gap-3">
              <p className="text-muted">Plans cover power and brightness. Colours stay as they are. <Link to="/routines" className={INLINE}>Manage plans in Routines</Link></p>
              {activePlans.length > 0 && (
                <ul className="flex flex-wrap gap-2 wide:hidden" aria-label="Planned changes">
                  {activePlans.map((t) => { const d = devices.find((x) => x.key === t.target), lvl = t.action.type === 'set' ? (t.action.dimming ? `${t.action.dimming}%` : 'off') : '', every = t.when.type === 'weekly'; return <li key={t.id} className="max-w-full"><button type="button" className="fill max-w-full min-h-10 px-3! text-sm" onClick={() => void deletePlan(t)}><span className="min-w-0 truncate">{d?.name ?? 'Light'} {lvl} · {timeText(t.next!)}{every ? ' · every night' : ''}</span><span aria-hidden="true" className="flex-none">×</span><span className="sr-only">Remove {every ? 'repeating ' : ''}plan</span></button></li>; })}
                </ul>
              )}
              {nightPlans.length > 0 && <button type="button" className="fill self-start" onClick={() => void clearNightPlans()}>Clear tonight’s plans ({nightPlans.length})</button>}
            </div>
          )}
        </div>
      </div>
      <div className="night bg-earth max-wide:hidden wide:z-[1] wide:sticky wide:bottom-0 wide:-mt-[var(--ground)] wide:h-[var(--ground)]" />
      <div className="night relative max-wide:order-2 max-wide:before:absolute max-wide:before:inset-0 max-wide:before:-z-1 max-wide:before:bg-earth wide:pointer-events-none wide:sticky wide:bottom-0 wide:z-[3] wide:-mt-[var(--ground)] wide:flex wide:h-[var(--ground)] wide:flex-col wide:justify-end"><div className="max-wide:relative max-wide:z-[3] wide:w-full"><Timeline devices={devices} history={history} /></div></div>
    </div>
  );
}

/** The brightness of a whole room, as the average of the lights that are on. Paints itself. */
function RoomDimmer({ name, shown, keys, peek }: { name: string; shown: string; keys: string[]; peek: boolean }) {
  const ref = useRef<HTMLDivElement>(null), id = `room:${name}`, all = keys.join('\n');
  const paint = () => { const el = ref.current; if (!el) return; const v = averageOf(all.split('\n')), input = el.querySelector('input')!; el.style.setProperty('--v', `${v}%`); if (Number(input.value) !== v) input.value = String(v); input.setAttribute('aria-valuetext', v ? `${v}%` : 'Off'); }, latest = useRef(paint);
  useLayoutEffect(() => { latest.current = paint; paint(); });
  useEffect(() => { const stop = all.split('\n').map((k) => live.onLight(k, () => latest.current())); return () => stop.forEach((f) => f()); }, [all]);
  const end = () => { letGo(id); if (live.at !== null) void keepPlan(shown.toLowerCase()); };
  return (
    <div ref={ref} className={`covered relative h-11 min-w-[64px] max-w-40 flex-1 rounded-xl ${peek ? 'max-wide:order-last max-wide:max-w-none max-wide:basis-full' : ''}`} title={`Dim the ${shown.toLowerCase()}`}>
      <span className="absolute inset-x-0 top-1/2 -mt-[3px] h-1.5 rounded-full bg-track" /><span className={`absolute left-0 top-1/2 -mt-[3px] h-1.5 w-(--v) rounded-full ${peek ? 'bg-muted' : 'bg-lamp'}`} /><span className="absolute left-(--v) top-1/2 -ml-0.5 h-5 w-1 -translate-y-1/2 rounded-xs bg-ink" />
      <input type="range" min={0} max={100} defaultValue={0} className="cover" aria-label={`Brightness, ${shown}`} onInput={(e) => { const b = Number(e.currentTarget.value); if (peek) planLights(keys, b); else dimRoomTo(name, b); }} onPointerDown={() => hold(id)} onPointerUp={end} onPointerCancel={end} onBlur={() => letGo(id)} onKeyUp={() => { if (live.at !== null) void keepPlan(shown.toLowerCase()); }} />
    </div>
  );
}

function Room({ name, lights, scenes, lit, peek, open, onOpen, onHot }: { name: string; lights: Device[]; scenes: Scene[]; lit: boolean; peek: boolean; open: string | null; onOpen: (key: string) => void; onHot: (r: string | null) => void }) {
  const shown = name || 'Other lights', there = lights.filter((l) => l.online && !l.needsKey), dimmable = there.filter((l) => l.dimmable !== false).map((l) => l.key), off = `Turn ${lit ? 'off' : 'on'}`;
  const [more, setMore] = useState(false);
  return (
    <section aria-label={shown}>
      <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1"><h2 className="mr-auto min-w-0 max-w-[60%] text-lg wide:max-w-[55%]">{there.length && !peek ? <button type="button" className="-ml-2 flex min-h-11 max-w-[calc(100%+8px)] items-center gap-1 rounded-xl px-2 transition-colors hover:bg-raised" aria-expanded={more} title={`Colour, fade and name for the whole ${shown.toLowerCase()}`} onClick={() => setMore(!more)}><span className="truncate">{shown}</span><ChevronDown size={17} aria-hidden="true" className={`flex-none text-muted transition-transform duration-300 ease-settle ${more ? 'rotate-180' : ''}`} /></button> : <span className="block truncate">{shown}</span>}</h2>{dimmable.length > 1 && <RoomDimmer name={name} shown={shown} keys={dimmable} peek={peek} />}{there.length > 0 && <button type="button" className="fill quiet flex-none" aria-label={peek ? undefined : `${shown}, turn ${lit ? 'off' : 'on'}`} onClick={() => { if (peek) { planLights(there.map((l) => l.key), lit ? 0 : 60); void keepPlan(shown.toLowerCase()); } else void switchRoom(name, !lit); }}>{peek ? <At before={`${off} from `} /> : off}</button>}</div>
      <Unfold open={more && !peek}><RoomPanel name={name} shown={shown} lights={lights} done={() => setMore(false)} /></Unfold>
      <div className="flex flex-col gap-2">{lights.map((l) => <LightRow key={l.key} light={l} scenes={scenes} open={open === l.key} onOpen={() => onOpen(l.key)} onHot={onHot} />)}</div>
    </section>
  );
}
