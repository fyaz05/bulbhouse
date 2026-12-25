import { Dialog } from '@base-ui/react/dialog';
import { Undo2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { parseTimeOfDay, timeOfDay, twelveHour } from '~/lib/times';
import { undoLast, useUndoable } from '~/lib/toast';
import { Message } from './Message';

/** The frame of every page but Lights: what it is on the left, and it stays; what you can do on the right. */
export function Page({ title, text, children, aside, picture }: { title: string; text: ReactNode; aside?: ReactNode; picture?: ReactNode; children: ReactNode }) {
  const undoable = useUndoable();
  return (
    <div className="mx-auto grid w-full max-w-[1360px] flex-1 content-start gap-y-9 px-5 pb-16 pt-3 wide:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)] wide:gap-x-22 wide:px-12 wide:pt-9">
      <div className="wide:sticky wide:top-[112px] wide:self-start"><div className="flex items-start justify-between gap-3"><h1 className="text-[34px] leading-[1.02] tracking-[-0.035em] wide:text-[56px]">{title}</h1>{undoable && <button type="button" className="fill quiet mr-0! flex-none" title={`Undo: ${undoable}`} onClick={undoLast}><Undo2 size={18} />Undo</button>}</div><p className="mt-1.5 max-w-[30em] text-pretty text-muted wide:mt-3.5">{text}</p>{aside && <div className="mt-5 flex flex-wrap items-center gap-3 wide:mt-7">{aside}</div>}<div className="relative h-0 max-wide:hidden"><Message className="absolute top-4 z-[3] w-full" /></div>{picture && <div className="mt-22 max-w-[460px] max-wide:hidden">{picture}</div>}</div>
      <div className="flex min-w-0 flex-col gap-13">{children}</div>
    </div>
  );
}
export const Section = ({ title, text, action, children }: { title: string; text?: ReactNode; action?: ReactNode; children?: ReactNode }) => (
  <section aria-label={title}><div className="flex min-h-11 flex-wrap items-center justify-between gap-x-5 gap-y-2"><h2 className="text-lg">{title}</h2>{action}</div>{text && <p className="max-w-[36em] text-pretty text-muted">{text}</p>}{children && <div className="mt-4">{children}</div>}</section>
);
export const Field = ({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) => <label className={`block min-w-0 text-sm text-muted ${className}`}><span className="mb-1 block">{label}</span>{children}</label>;
/** Asks before something big. The safe answer comes first and has the focus. */
export function Ask({ title, text, yes, no = 'Cancel', onYes, trigger, open, onOpenChange }: { title: string; text: ReactNode; yes: string; no?: string; onYes: () => void; trigger?: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>{trigger && <Dialog.Trigger className="fill">{trigger}</Dialog.Trigger>}
      <Dialog.Portal><Dialog.Backdrop className="fixed inset-0 z-20 bg-earth/80 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 z-20 max-h-[calc(100svh-2rem-2*var(--bar))] w-[min(27rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-panel p-7 transition duration-200 ease-settle data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0">
          <Dialog.Title className="text-xl">{title}</Dialog.Title><Dialog.Description className="mt-1.5 text-pretty text-muted">{text}</Dialog.Description>
          <div className="mt-6 flex flex-wrap justify-end gap-2"><Dialog.Close className="fill solid">{no}</Dialog.Close><Dialog.Close className="fill" onClick={onYes}>{yes}</Dialog.Close></div>
        </Dialog.Popup></Dialog.Portal>
    </Dialog.Root>
  );
}
/** A bar you slide to choose a number in a form. Its picture shows what the number means. */
export function Bar({ label, value, min, max, step = 1, unit, picture, onChange, onDone }: { label: string; value: number; min: number; max: number; step?: number; unit: (v: number) => string; picture?: string; onChange: (v: number) => void; onDone?: (v: number) => void }) {
  const at = ((value - min) / (max - min)) * 100, dirty = useRef(false), holding = useRef(false), latest = useRef(value), wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  latest.current = value;
  const commit = () => { clearTimeout(wait.current); wait.current = undefined; if (dirty.current) { dirty.current = false; onDone?.(latest.current); } };
  useEffect(() => () => clearTimeout(wait.current), []);
  return (
    <div className="min-w-0"><div className="mb-1 flex justify-between text-sm text-muted"><span>{label}</span><span className="tabular-nums text-ink">{unit(value)}</span></div>
      <div className="covered relative h-11 overflow-hidden rounded-xl bg-track" style={picture ? { background: picture } : undefined}>
        {!picture && <span className="absolute inset-y-0 left-0 bg-lamp" style={{ width: `${at}%` }} />}<span className="absolute inset-y-[7px] w-1 rounded-xs bg-deep" style={{ left: `calc(${at}% - ${(at / 100) * 14 - 5}px)` }} />
        <input type="range" className="cover" aria-label={label} aria-valuetext={unit(value)} min={min} max={max} step={step} value={value} onChange={(e) => { const v = Number(e.target.value); latest.current = v; dirty.current = true; onChange(v); if (onDone && !holding.current) { clearTimeout(wait.current); wait.current = setTimeout(commit, 450); } }} onPointerDown={() => { holding.current = true; clearTimeout(wait.current); wait.current = undefined; }} onPointerUp={() => { holding.current = false; commit(); }} onPointerCancel={() => { holding.current = false; commit(); }} onKeyUp={commit} onBlur={() => { holding.current = false; commit(); }} />
      </div>
    </div>
  );
}
/** Time-of-day field matching the app's own 12h/24h setting instead of the browser UI locale. */
export function TimeInput({ value, required, live = false, onChange, className = '' }: { value: string; required?: boolean; live?: boolean; onChange: (hhmm: string) => void | boolean | Promise<unknown>; className?: string }) {
  const [draft, setDraft] = useState(() => timeOfDay(value)), focused = useRef(false), cancelled = useRef(false), latest = useRef(value);
  latest.current = value;
  useEffect(() => { if (!focused.current) setDraft(timeOfDay(value)); }, [value]);
  const apply = async (next: string) => {
    setDraft(timeOfDay(next));
    if (next === latest.current) return;
    const res = await onChange(next);
    if (res === false) setDraft(timeOfDay(latest.current));
  };
  const shift = (delta: number) => {
    const [h, m] = (parseTimeOfDay(draft) ?? value).split(':').map(Number);
    const total = (((h ?? 0) * 60 + (m ?? 0) + delta) % 1440 + 1440) % 1440;
    const next = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    void apply(next);
  };
  const settle = () => {
    const parsed = parseTimeOfDay(draft);
    if (parsed) void apply(parsed);
    else setDraft(timeOfDay(latest.current));
  };
  return (
    <input
      type="text" inputMode="numeric" required={required} autoComplete="off" spellCheck={false}
      placeholder={twelveHour ? '7:00 AM' : '07:00'} value={draft}
      className={`field tabular-nums ${className}`}
      onFocus={() => { focused.current = true; cancelled.current = false; }}
      onChange={(e) => { const text = e.target.value; setDraft(text); if (live) { const parsed = parseTimeOfDay(text); if (parsed) void onChange(parsed); } }}
      onBlur={() => { focused.current = false; if (cancelled.current) { cancelled.current = false; return; } settle(); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } // leaving the field saves it
        else if (e.key === 'Escape') { cancelled.current = true; setDraft(timeOfDay(latest.current)); e.currentTarget.blur(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); shift((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 1 : 15)); }
      }}
    />
  );
}
