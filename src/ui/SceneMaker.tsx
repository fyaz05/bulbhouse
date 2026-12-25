import { Dialog } from '@base-ui/react/dialog';
import type { Device, OwnScene } from '@core/types';
import { Pencil, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { playScene } from '~/lib/actions';
import { deleteScene, saveScene } from '~/lib/manage';
import { Bar } from './Page';

const START = ['#ff8a4a', '#d86aa0', '#6a78e8'], NEXT = ['#36c4d0', '#7ac85a', '#ffd04a', '#ff5a5a', '#c86bff'];
/** Fine steps where a few seconds matter, big ones where they don't. */
const TIMES = [5, 10, 15, 20, 25, 30, 45, 60, 90, 120, 180, 240, 300, 420, 600], inWords = (s: number) => (s < 120 ? `${s} seconds` : `${Math.round(s / 6) / 10} minutes`);
const nearest = (s: number) => TIMES.reduce((best, t, i) => (Math.abs(t - s) < Math.abs(TIMES[best]! - s) ? i : best), 0);
/** Make a scene: a few colours that melt into each other. Made from a light, it plays there straight away. */
export function SceneMaker({ scene, light }: { scene?: OwnScene; light?: Device }) {
  const [open, setOpen] = useState(false), [colours, setColours] = useState(scene?.colours ?? START), [seconds, setSeconds] = useState(scene?.seconds ?? 20), [busy, setBusy] = useState(false);
  const change = (to: boolean) => { if (to) { setColours(scene?.colours ?? START); setSeconds(scene?.seconds ?? 20); setBusy(false); } setOpen(to); };
  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Trigger className={scene && light ? 'grid size-11 flex-none place-items-center rounded-xl text-muted transition-colors hover:bg-raised hover:text-ink' : scene ? 'fill' : 'fill px-3!'} aria-label={scene ? `Edit ${scene.name}` : undefined} title={scene && light ? `Edit ${scene.name}` : undefined}>{scene ? (light ? <Pencil size={17} /> : 'Edit') : <><Plus size={18} />Make one</>}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-20 bg-earth/80 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 z-20 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-panel p-7 transition duration-200 ease-settle data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0">
          <form className="flex flex-col gap-5" onSubmit={async (e) => { e.preventDefault(); if (busy) return; const name = String(new FormData(e.currentTarget).get('name')).trim(); if (!name) return; setBusy(true); const saved = await saveScene({ name, colours, seconds }, scene?.id); setBusy(false); if (!saved) return; setOpen(false); if (light) void playScene(light, saved.id, saved.name); }}>
            <div><Dialog.Title className="text-xl">{scene ? `Edit ${scene.name}` : 'Make a scene'}</Dialog.Title><Dialog.Description className="mt-1.5 text-muted">Your light moves slowly from one colour to the next, and starts again.</Dialog.Description></div>
            <div aria-hidden="true" className="h-14 rounded-xl" style={{ background: `linear-gradient(90deg, ${[...colours, colours[0]].join(', ')})` }} />
            <ul className="flex flex-wrap gap-3.5">{colours.map((c, i) => <li key={i} className="relative"><input type="color" value={c} aria-label={`Colour ${i + 1}`} onChange={(e) => setColours(colours.map((x, k) => (k === i ? e.target.value : x)))} className="block size-12 cursor-pointer appearance-none rounded-xl border-0 bg-transparent p-0 [&::-moz-color-swatch]:rounded-xl [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-xl [&::-webkit-color-swatch]:border-0" />{colours.length > 2 && <button type="button" aria-label={`Remove colour ${i + 1}`} onClick={() => setColours(colours.filter((_, k) => k !== i))} className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-ink text-dusk before:absolute before:-inset-1"><X size={13} /></button>}</li>)}{colours.length < 8 && <li><button type="button" aria-label="Add a colour" onClick={() => setColours([...colours, NEXT[(colours.length - 3 + 5) % 5]!])} className="grid size-12 place-items-center rounded-xl bg-track hover:bg-raised"><Plus size={20} /></button></li>}</ul>
            <Bar label="Time for each colour" value={nearest(seconds)} min={0} max={TIMES.length - 1} unit={() => inWords(seconds)} onChange={(i) => setSeconds(TIMES[i]!)} />
            <label className="block text-sm text-muted">Name<input name="name" required maxLength={40} autoComplete="off" defaultValue={scene?.name} placeholder="Slow dusk" className="field mt-1" /></label>
            <div className="flex justify-end gap-2">{scene && <button type="button" className="fill mr-auto" onClick={() => { setOpen(false); void deleteScene(scene); }}>Delete</button>}<Dialog.Close className="fill">Cancel</Dialog.Close><button type="submit" disabled={busy} className="fill solid">{light ? 'Save and play' : 'Save scene'}</button></div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
