import { X } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useEffect } from 'react';
import { hush, pauseToast, undoLast, useToast } from '~/lib/toast';

/** What just happened, and a way back. Sits beside the house, or above the menu in a narrow window. */
export function Message({ className = '' }: { className?: string }) {
  const toast = useToast();
  useEffect(() => () => { pauseToast(false, 'hover'); pauseToast(false, 'focus'); }, []);
  const box = toast && (
    <m.div key="message" layout="size" initial={{ opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, transition: { duration: 0.12 } }} style={{ borderRadius: 14 }} className={`flex min-h-[52px] w-fit max-w-full items-center gap-3 py-1.5 pl-5 text-dusk shadow-lg max-wide:w-full max-wide:justify-between ${toast.undo || toast.bad ? 'pr-2' : 'pr-5'} ${toast.bad ? 'bg-danger' : 'bg-ink'}`}>
      <m.span layout="position" key={toast.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-w-0 break-words">{toast.text}</m.span>
      {toast.undo && <button type="button" onClick={undoLast} className="min-h-10 flex-none rounded-[10px] bg-dusk/12 px-3.5 font-semibold transition-colors hover:bg-lamp">Undo</button>}
      {toast.bad && <button type="button" onClick={hush} aria-label="Dismiss message" title="Dismiss" className="grid size-10 flex-none place-items-center rounded-[10px] bg-dusk/10 transition-colors hover:bg-dusk/20"><X size={18} aria-hidden="true" /></button>}
    </m.div>
  );
  return (
    <div className={className} onPointerEnter={() => pauseToast(true, 'hover')} onPointerLeave={() => pauseToast(false, 'hover')} onFocus={() => pauseToast(true, 'focus')} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) pauseToast(false, 'focus'); }}>
      {/* two stable live regions so role/aria-live never flip on the same node */}
      <div role="status" aria-live="polite"><AnimatePresence initial={false}>{!toast?.bad && box}</AnimatePresence></div>
      <div role="alert" aria-live="assertive"><AnimatePresence initial={false}>{toast?.bad && box}</AnimatePresence></div>
    </div>
  );
}
