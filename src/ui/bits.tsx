import { Switch } from '@base-ui/react/switch';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useId, type ReactNode } from 'react';
import { timeText } from '~/lib/times';
import { useTime } from '~/lib/live';
import { setTheme, useTheme } from '~/lib/theme';

export const Toggle = ({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) => (
  <Switch.Root checked={on} onCheckedChange={onChange} aria-label={label} className="toggle"><span><Switch.Thumb /></span></Switch.Root>
);
/** Three small panes that show what a look or scene is made of. */
export const Swatch = ({ colours }: { colours: string[] }) => (
  <span aria-hidden="true" className="flex gap-0.5 rounded-[5px] bg-deep p-[3px] max-wide:[&>i]:h-1.5 max-wide:[&>i]:w-3 [&>i]:h-5 [&>i]:w-2 [&>i]:rounded-xs">{colours.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
);
/** The time being looked at, as text that keeps up with a drag. */
export function At({ before = '' }: { before?: string }) {
  const ref = useTime<HTMLSpanElement>((el, at) => { el.textContent = at === null ? '' : `${before}${timeText(at)}`; });
  return <span ref={ref} />;
}
export const Mark = () => (
  <svg viewBox="22 14 84 100" width="26" height="30" aria-hidden="true"><path fill="var(--color-ink)" d="M61.500 16h5v20h-5zM59.400 32.700a7 7 0 0 1 9.200 0L99.600 59.600a7 7 0 0 1 2.400 5.300V77a5 5 0 0 1-5 5H31a5 5 0 0 1-5-5v-12.100a7 7 0 0 1 2.400-5.300Z" /><path fill="var(--color-lamp)" d="M42 90h44a22 22 0 0 1-44 0Z" /></svg>
);
/** Words that change with the home: the new ones rise into place. */
export const Changing = ({ id, children }: { id: string; children: ReactNode }) => <AnimatePresence initial={false} mode="popLayout"><m.span key={id} className="inline-block" initial={{ opacity: 0, y: '0.35em' }} animate={{ opacity: 1, y: 0 }}>{children}</m.span></AnimatePresence>;
/** Opens and closes something below a row, in one movement. */
export const Unfold = ({ open, children }: { open: boolean; children: ReactNode }) => <AnimatePresence initial={false}>{open && <m.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }} exit={{ height: 0, opacity: 0, overflow: 'hidden', transition: { duration: 0.2 } }} style={{ overflow: 'hidden' }}>{children}</m.div>}</AnimatePresence>;
/** Dark, light, or whatever this device is set to. */
export const ThemePicker = () => <Segments label="Colours" value={useTheme()} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'auto', label: 'Auto' }]} onChange={setTheme} />;
export function Segments<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  const pill = useId();
  return (
    <span role="group" aria-label={label} className="flex w-fit rounded-xl bg-track max-wide:w-full">
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} className="relative isolate min-h-10 min-w-11 whitespace-nowrap rounded-xl px-2.5 text-muted transition-colors hover:text-ink aria-pressed:text-dusk max-wide:flex-1 max-wide:px-1">{o.value === value && <m.span layoutId={pill} className="absolute inset-0 -z-1 bg-ink" style={{ borderRadius: 12 }} />}{o.label}</button>)}
    </span>
  );
}
