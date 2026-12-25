import { Dialog } from '@base-ui/react/dialog';
import { useHotkey } from '@tanstack/react-hotkeys';
import { useRouterState } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { house } from '~/lib/actions';
import { live, useShape } from '~/lib/live';
import { glideTo } from '~/lib/motion';
import { undoLast } from '~/lib/toast';

const KEYS: [string, string][] = [['O', 'Whole house on or off'], ['Ctrl Z', 'Undo the last change'], ['T', 'Look an hour further ahead (Lights)'], ['Esc', 'Back to now'], ['↑ / ↓', 'Dim a focused house window'], ['← / →', 'Step along the timeline'], ['?', 'This list']];
const ASK = 'bulbhouse:shortcuts';
export const showShortcuts = () => dispatchEvent(new Event(ASK));
/** Keyboard shortcuts, and the list of them. */
export function Shortcuts() {
  const { lit, peek, total } = useShape(), path = useRouterState({ select: (s) => s.location.pathname }), [open, setOpen] = useState(false);
  useHotkey('O', () => { if (!peek && total > 0) void house(!lit); });
  useHotkey('Mod+Z', () => { undoLast(); });
  useHotkey('T', () => glideTo((live.at ?? Date.now()) + 3600e3), { enabled: path === '/' && total > 0 });
  useHotkey('Escape', () => { if (!document.querySelector('[role="dialog"], [aria-label="Planned change"], [aria-label="More looks"]')) glideTo(null); }, { enabled: peek });
  useHotkey('?', () => setOpen(true));
  useEffect(() => { const show = () => setOpen(true); addEventListener(ASK, show); return () => removeEventListener(ASK, show); }, []);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-20 bg-earth/80 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 z-20 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-panel p-7 transition duration-200 ease-settle data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0">
          <Dialog.Title className="text-xl">Keyboard shortcuts</Dialog.Title>
          <dl className="mt-4 grid grid-cols-[auto_1fr] items-center gap-x-5 gap-y-2">{KEYS.map(([k, what]) => <div key={k} className="contents"><dt><kbd className="inline-block min-w-9 rounded-lg bg-track px-2.5 py-1 text-center font-sans">{k}</kbd></dt><dd>{what}</dd></div>)}</dl>
          <Dialog.Close className="fill mt-6">Close</Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
