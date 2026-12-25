import { useSyncExternalStore } from 'react';
import { live } from './live';

/** One message at a time. The newest thing that happened is the only one worth undoing. */
type Toast = { id: number; text: string; undo?: () => void; bad?: boolean };
let toast: Toast | null = null, timer: ReturnType<typeof setTimeout> | undefined, count = 0;
const subs = new Set<() => void>(), tell = () => subs.forEach((f) => f());

/* The message goes after a while, but Ctrl+Z still knows the last few changes, newest first. */
const MOST = 10, steps: { text: string; undo: () => void; ahead: boolean }[] = [];
let hovered = false, focused = false;
/** Finishes a change that is still settling, so it is the one taken back. */
export const beforeUndo = new Set<() => void>();

/** A problem stays longer, so there is time to read it. Neither leaves while someone is on it. */
const arm = () => { clearTimeout(timer); timer = undefined; if (!hovered && !focused && toast) timer = setTimeout(hush, toast.bad ? 20_000 : 8000); };
export function say(text: string, undo?: () => void) { if (undo) { steps.push({ text, undo, ahead: live.at !== null }); if (steps.length > MOST) steps.shift(); } toast = { id: ++count, text, undo }; arm(); tell(); }
export function complain(text: string) { toast = { id: ++count, text, bad: true }; arm(); tell(); }
/** Change the words of the message on screen, if it is still the one we mean. */
export function reword(id: number, text: string) { if (toast?.id !== id) return false; toast = { ...toast, text }; arm(); tell(); return true; }
export function pauseToast(on: boolean, by: 'hover' | 'focus' = 'hover') { if (by === 'hover') hovered = on; else focused = on; arm(); }
export function hush() { clearTimeout(timer); timer = undefined; hovered = false; focused = false; if (toast) { toast = null; tell(); } }
export function undoLast() {
  beforeUndo.forEach((f) => f());
  const last = steps.at(-1); if (!last || (live.at !== null && !last.ahead)) return false; // while looking ahead, now is out of sight
  steps.pop(); const seen = toast?.undo === last.undo; hush();
  if (!seen) say(`Undone: ${last.text}`); // its message has gone, so say what is being taken back
  last.undo(); return true;
}
/** What would be undone next, once its own message has gone. */
let undoable: string | null = null;
const follow = (f: () => void) => { const g = () => { undoable = toast?.undo ? null : (steps.at(-1)?.text ?? null); f(); }; subs.add(g); g(); return () => { subs.delete(g); }; };
export const useUndoable = () => useSyncExternalStore(follow, () => undoable);
export const currentToast = () => toast;
export const useToast = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => toast);
