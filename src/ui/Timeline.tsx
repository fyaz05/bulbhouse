import { Popover } from '@base-ui/react/popover';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { deletePlan, togglePlanNightly } from '~/lib/actions';
import { hush } from '~/lib/toast';
import { css, type RGB } from '~/lib/colour';
import { live, usePlan, useShape, useTime, type Plan } from '~/lib/live';
import { hourText, timeText } from '~/lib/times';
import { stopGliding } from '~/lib/motion';
import { isPlan, lookAhead, lookBack, nextChange, timelineRows, windowAround, type Look } from '~/lib/schedule';
import type { Device, History, Timer } from '@core/types';
import { roomsOf } from './House';

const W = 840, HOUR = 3600e3, near = (a: RGB, b: RGB) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 24;

/** Turns how one light looks over time into ribbons: as thick as it is bright, in its colour. */
function ribbons(points: { t: number; look: Look | undefined }[], x: (t: number) => number, y: number, half: number) {
  const out: { d: string; c: string }[] = []; let run: { x: number; h: number }[] = [], rgb: RGB = [0, 0, 0];
  const end = () => { if (run.length > 1) out.push({ c: css(rgb), d: `M${run.map((p) => `${p.x.toFixed(1)} ${(y - p.h).toFixed(2)}`).join('L')}L${run.map((p) => `${p.x.toFixed(1)} ${(y + p.h).toFixed(2)}`).reverse().join('L')}z` }); run = []; };
  for (const { t, look } of points) {
    if (!look?.on) { if (run.length) run.push({ x: x(t), h: run.at(-1)!.h }); end(); continue; }
    if (run.length && !near(rgb, look.rgb)) { run.push({ x: x(t), h: run.at(-1)!.h }); end(); }
    rgb = look.rgb; const h = 0.9 + (half - 0.9) * (look.b / 100), last = run.at(-1);
    if (last && last.h !== h) run.push({ x: Math.max(last.x, x(t) - 1), h: last.h }); // a step, not a slope
    run.push({ x: x(t), h });
  }
  end(); return out;
}

/** What happens next, in words. */
export function nextInWords(plan: Plan, lit: number) {
  const s = nextChange(plan.steps, plan.looks, plan.now);
  return s ? `${lit ? 'Next' : 'Dark until'}${lit ? ':' : ''} ${s.label} at ${timeText(s.at)}` : lit ? 'Nothing else is planned' : 'Dark until you change it';
}

function summarizeAt(devices: Device[], plan: Plan, at: number) {
  const on: string[] = [];
  for (const d of devices) {
    if (!d.online) continue;
    const base = plan.looks.get(d.key); if (!base) continue;
    const look = lookAhead(d.key, base, plan.steps, at);
    if (look.on) on.push(d.dimmable === false ? `${d.name} on` : `${d.name} ${look.b}%`);
  }
  const time = timeText(at);
  return on.length ? `At ${time}: ${on.join(', ')}.` : `At ${time}: all lights off.`;
}

function useWide() {
  const [wide, setWide] = useState(() => matchMedia('(min-width: 56.25rem)').matches);
  useEffect(() => { const q = matchMedia('(min-width: 56.25rem)'), on = () => setWide(q.matches); q.addEventListener('change', on); return () => q.removeEventListener('change', on); }, []);
  return wide;
}

function PlanDot({ timer, deviceName, at, left, top, wide }: { timer: Timer; deviceName: string; at: number; left: string; top: number; wide: boolean }) {
  const level = timer.action.type === 'set' ? (timer.action.dimming ? `${timer.action.dimming}%` : 'off') : '';
  const every = timer.when.type === 'weekly';
  if (!wide) return <i aria-hidden="true" className="pointer-events-none absolute z-[5] -m-[5px] size-2.5 rounded-full bg-ink ring-2 ring-earth" style={{ left, top }} />;
  return (
    <Popover.Root>
      <Popover.Trigger aria-label={`Plan: ${deviceName} ${level} at ${timeText(at)}`} title={`${deviceName} ${level} · ${timeText(at)} (${every ? 'every night' : 'tonight'})`} className="pointer-events-auto absolute z-[5] -m-[12px] grid size-6 place-items-center rounded-full focus-visible:outline-offset-0" style={{ left, top }}>
        <i aria-hidden="true" className="block size-2.5 rounded-full bg-ink ring-2 ring-earth transition-transform hover:scale-125" />
      </Popover.Trigger>
      <Popover.Portal><Popover.Positioner side="top" sideOffset={8} collisionPadding={12} className="z-30"><Popover.Popup aria-label="Planned change" className="flex w-60 flex-col gap-2.5 rounded-2xl bg-panel p-4 text-sm text-ink shadow-lg transition duration-150 ease-settle data-ending-style:opacity-0 data-starting-style:translate-y-1 data-starting-style:opacity-0">
        <div><strong className="block text-[15px] font-semibold">{deviceName} {level}</strong><span className="text-muted">{timeText(at)} · {every ? 'Every night' : 'Tonight only'}</span></div>
        <div className="flex flex-wrap gap-2">
          <Popover.Close className="fill min-h-10! px-3! text-sm" onClick={() => void togglePlanNightly(timer)}>{every ? 'Tonight only' : 'Every night'}</Popover.Close>
          <Popover.Close className="fill min-h-10! px-3! text-sm" onClick={() => void deletePlan(timer)}>Delete</Popover.Close>
        </div>
        <Link to="/routines" className="underline-grow min-h-10 text-sm">Edit in Routines</Link>
      </Popover.Popup></Popover.Positioner></Popover.Portal>
    </Popover.Root>
  );
}

export function Timeline({ devices, history }: { devices: Device[]; history: History }) {
  const plan = usePlan(), wide = useWide(), { steps, now } = plan, { peek, lit } = useShape(), { start, end } = windowAround(now), x = (t: number) => ((t - start) / (end - start)) * W, pct = (t: number) => `${((t - start) / (end - start)) * 100}%`;
  const { rows, names, height, half } = timelineRows(roomsOf(devices), devices);
  const [pastHint, setPastHint] = useState(false), hintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const spokenRef = useRef<HTMLParagraphElement>(null), speakTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), pastShown = useRef(false), latestPlan = useRef({ devices, plan });
  latestPlan.current = { devices, plan };
  useEffect(() => () => { clearTimeout(hintTimer.current); clearTimeout(speakTimer.current); }, []);
  /** A row that stands for several lights shows the brightest of them. */
  const brightest = (looks: (Look | undefined)[]) => looks.reduce((a, b) => (b?.on && (!a?.on || b.b > a.b) ? b : a), undefined);

  const hasPastHistory = Object.values(history).some((list) => list.some((e) => e.t < now && e.t >= start));
  // only the moments something changes need drawing; a slow fade gets a point every five minutes
  const ahead = [...new Set([now, ...steps.flatMap((s) => { const a = Math.max(now, s.at), b = Math.min(end, s.at + s.ms); return s.ms ? [a - 1, ...Array.from({ length: Math.ceil((b - a) / 300e3) + 1 }, (_, i) => Math.min(b, a + i * 300e3))] : [s.at - 1, s.at]; }), end])].filter((t) => t >= now && t <= end).sort((a, b) => a - b);
  const paths = rows.flatMap(({ lights, y }) => {
    const past = [...new Set([start, ...lights.flatMap((d) => (history[d.key] ?? []).map((e) => e.t)).filter((t) => t > start && t < now), now])].sort((a, b) => a - b).map((t) => ({ t, look: brightest(lights.map((d) => lookBack(d.key, history, t))) }));
    const future = ahead.map((t) => ({ t, look: brightest(lights.map((d) => { const from = plan.looks.get(d.key); return d.online && from ? lookAhead(d.key, from, steps, t) : undefined; })) }));
    return [...ribbons(past, x, y, half), ...ribbons(future, x, y, half)];
  });
  const savedPlans = plan.automation.timers.filter((t) => isPlan(t) && t.enabled && t.next && t.next <= end);
  const draftMarks = plan.drafts.map((d) => ({ id: `draft ${d.key}`, key: d.key, at: d.at }));
  const routineMarks = steps.filter((s) => !s.plan && s.at > now && s.at <= end);
  const hours = Array.from({ length: 8 }, (_, i) => start + i * 2 * HOUR);

  const cursor = useTime<HTMLDivElement>((el, at) => { el.style.left = pct(at ?? Date.now()); el.querySelector('.label')!.textContent = at === null ? 'Now' : timeText(at); });
  const input = useTime<HTMLInputElement>((el, at) => { const v = String(Math.round(((at ?? Date.now()) - start) / 60e3)); if (el.value !== v) el.value = v; el.setAttribute('aria-valuetext', at === null ? 'Now' : timeText(at)); });
  const scrub = (v: number) => {
    stopGliding();
    const raw = start + v * 60e3;
    if (raw < Date.now() - 10 * 60e3) {
      if (!pastShown.current) { pastShown.current = true; setPastHint(true); }
      clearTimeout(hintTimer.current); hintTimer.current = setTimeout(() => { pastShown.current = false; setPastHint(false); }, 2600);
    } else if (pastShown.current) { pastShown.current = false; setPastHint(false); }
    const at = raw < Date.now() + 9 * 60e3 ? null : Math.round(raw / 300e3) * 300e3; // five-minute steps; the past can't be changed
    if (live.at === null && at !== null) hush(); // an undo for "now" would be confusing while looking ahead
    live.look(at);
    clearTimeout(speakTimer.current);
    speakTimer.current = setTimeout(() => {
      const msg = at === null ? 'Now.' : summarizeAt(latestPlan.current.devices, latestPlan.current.plan, at);
      if (spokenRef.current) spokenRef.current.textContent = msg;
      if (input.current && at !== null) input.current.setAttribute('aria-valuetext', msg);
    }, 180);
  };
  const headerHint = pastHint ? 'Past hours are read-only' : peek ? '' : `${nextInWords(plan, lit)}.${hasPastHistory ? '' : ' History starts when Bulbhouse opens.'} Drag to look ahead.`;
  return (
    <section aria-label="The hours ahead" className="night pointer-events-auto relative mx-auto max-w-[1360px] px-5 pb-2 pt-[34px] wide:px-12 wide:pb-3">
      <p className="pointer-events-none absolute right-12 top-3 text-[15px] text-muted max-wide:hidden">{headerHint}</p>
      {pastHint && <p className="pointer-events-none absolute right-5 top-2.5 text-xs text-muted wide:hidden"><span className="max-[380px]:hidden">Past hours are </span><span className="hidden max-[380px]:inline">Past: </span>read-only</p>}
      <p ref={spokenRef} className="sr-only" aria-live="polite" />
      <div className="grid grid-cols-[62px_minmax(0,1fr)] gap-x-2.5 wide:grid-cols-[104px_minmax(0,1fr)] wide:gap-x-4">
        <div aria-hidden="true" className="relative text-sm leading-tight text-muted max-wide:text-[12px]">{names.map((n) => <span key={n.name} className="absolute w-full -translate-y-1/2 truncate" style={{ top: n.y }}>{n.name}</span>)}</div>
        <div className="covered relative" style={{ height }}>
          <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full"><path d={rows.map((r) => `M0 ${r.y}H${W}`).join('')} stroke="var(--color-wall)" strokeWidth="1.5" />{paths.map((p, i) => <path key={i} d={p.d} fill={p.c} />)}</svg>
          <span aria-hidden="true" className="pointer-events-none absolute -inset-y-1 border-l-2 border-dotted border-muted/70" style={{ left: pct(now) }} />
          <div ref={cursor} aria-hidden="true" className="group pointer-events-none absolute -bottom-1 -top-2 -ml-px w-0.5 bg-ink">
            <b className="absolute bottom-full left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-lg bg-ink px-2.5 py-[3px] text-sm font-semibold leading-tight tabular-nums text-earth"><Arrow d="M5 1 1 5l4 4" /><span className="label" /><Arrow d="m1 1 4 4-4 4" /></b>
            <span className="absolute -bottom-1.5 -left-[7px] size-4 rounded-full bg-ink" />
          </div>
          <input ref={input} type="range" min={0} max={W} step={1} defaultValue={Math.round((now - start) / 60e3)} aria-label="Look ahead" className="cover -top-9! h-[calc(100%+60px)]!" onInput={(e) => scrub(Number(e.currentTarget.value))} onKeyDown={(e) => { const d = { ArrowLeft: -15, ArrowDown: -15, ArrowRight: 15, ArrowUp: 15 }[e.key]; if (d) { e.preventDefault(); scrub(((live.at ?? Date.now()) - start) / 60e3 + d); } }} />
          {routineMarks.map((s, idx) => { const seen = new Set<number>(); return rows.map((r) => { if (seen.has(r.y) || !r.lights.some((d) => s.keys.includes(d.key))) return null; seen.add(r.y); return <span key={`${s.at}-${idx}-${r.y}`} role={wide ? 'img' : undefined} aria-label={wide ? `${timeText(s.at)}, ${s.label}` : undefined} aria-hidden={!wide || undefined} title={`${timeText(s.at)} · ${s.label}`} className="pointer-events-auto absolute z-[4] -m-1.5 grid size-3 place-items-center max-wide:pointer-events-none" style={{ left: pct(s.at), top: r.y }}><i aria-hidden="true" className="block size-1.5 rotate-45 bg-muted/90 ring-1 ring-earth" /></span>; }); })}
          {savedPlans.map((t) => { const r = rows.find((q) => q.lights.some((d) => d.key === t.target)); const d = devices.find((x) => x.key === t.target); return r && <PlanDot key={t.id} timer={t} deviceName={d?.name ?? 'Light'} at={t.next!} left={pct(t.next!)} top={r.y} wide={wide} />; })}
          {draftMarks.map((m) => { const r = rows.find((q) => q.lights.some((d) => d.key === m.key)); return r && <i key={m.id} aria-hidden="true" className="pointer-events-none absolute -m-[5px] size-2.5 rounded-full bg-ink ring-2 ring-earth" style={{ left: pct(m.at), top: r.y }} />; })}
        </div>
        <div aria-hidden="true" className="relative mt-2 h-[18px] text-sm leading-tight tabular-nums text-muted col-start-2 max-wide:text-[13px]">{hours.map((h, i) => <span key={h} className={`absolute whitespace-nowrap ${i === 0 ? '' : i === 7 ? '-translate-x-full' : '-translate-x-1/2'} ${i % 2 ? 'max-wide:hidden' : ''}`} style={{ left: pct(h) }}>{hourText(h)}</span>)}</div>
      </div>
    </section>
  );
}
const Arrow = ({ d }: { d: string }) => <svg width="6" height="10" viewBox="0 0 6 10" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>;
