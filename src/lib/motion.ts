import { animateValue } from 'motion';
import { live } from './live';
import { hush } from './toast';

/** How everything on the page comes to rest: quickly, without a bounce. */
export const SETTLE = { duration: 0.32, ease: [0.16, 1, 0.3, 1] } as const;

let gliding: { stop: () => void } | undefined;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Travel to another time, so the evening visibly plays forwards or back. Null is now. */
export function glideTo(to: number | null) {
  gliding?.stop(); const from = live.at; if (from === null && to === null) return;
  if (from === null) hush(); // an undo for "now" would be confusing while looking ahead
  if (still()) { live.look(to); return; }
  gliding = animateValue({ keyframes: [from ?? Date.now(), to ?? Date.now()], duration: SETTLE.duration * 1000, ease: SETTLE.ease, onUpdate: (t) => live.look(t), onComplete: () => live.look(to) });
}
/** A hand on the timeline wins over a glide. */
export const stopGliding = () => { gliding?.stop(); gliding = undefined; };
