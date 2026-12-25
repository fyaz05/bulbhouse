import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState, type ReactNode } from 'react';

/** Pressing one of these must not take the focus from what you were doing. Like the ones Windows draws, Tab skips them. */
const Button = ({ label, onClick, className = 'hover:bg-raised', children }: { label: string; onClick: () => void; className?: string; children: ReactNode }) => (
  <button type="button" tabIndex={-1} aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={onClick} className={`grid h-full w-[46px] place-items-center transition-colors duration-150 ${className}`}><svg viewBox="0 0 10 10" width="10" height="10" fill="none" stroke="currentColor" aria-hidden="true">{children}</svg></button>
);

/** The window's own bar. It has no colour, so the sky runs up to the edge, and it stays when a page breaks. */
export function TitleBar() {
  const [app] = useState(getCurrentWindow), [big, setBig] = useState(false), [away, setAway] = useState(!document.hasFocus());
  useEffect(() => {
    let wait: ReturnType<typeof setTimeout> | undefined;
    const look = () => void app.isMaximized().then(setBig).catch(() => {}), resized = () => { clearTimeout(wait); wait = setTimeout(look, 60); }, focus = () => setAway(false), blur = () => setAway(true);
    // asked of the window, not the page: coming back from the taskbar can maximise it without changing the page's size
    const heard = app.onResized(resized); heard.catch(() => {});
    look(); addEventListener('focus', focus); addEventListener('blur', blur);
    return () => { clearTimeout(wait); void heard.then((stop) => stop()).catch(() => {}); removeEventListener('focus', focus); removeEventListener('blur', blur); };
  }, [app]);
  return (
    <div data-tauri-drag-region className={`title-bar fixed inset-x-0 top-0 z-30 flex h-(--bar) justify-end transition-colors ${away ? 'text-muted' : 'text-ink'}`}>
      <Button label="Minimise" onClick={() => void app.minimize()}><path d="M0 5.5h10" /></Button>
      <Button label={big ? 'Restore' : 'Maximise'} onClick={() => void app.toggleMaximize()}>{big ? <path d="M.5 2.500h7v7h-7zM2.500 2.500v-2h7v7h-2" /> : <path d="M.5.5h9v9h-9z" />}</Button>
      <Button label="Close" onClick={() => void app.close()} className="hover:bg-danger hover:text-dusk"><path d="m.5.5 9 9m0-9-9 9" /></Button>
    </div>
  );
}
