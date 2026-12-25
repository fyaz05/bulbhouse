import type { History, Summary } from './types.ts';
import { DAY } from './time.ts';

const MOST = 400;
/** What each light did over the last day, for the timeline. Memory only: your evenings are never written down. */
export function createHistory(now: () => number = Date.now) {
  const seen: History = {}, last = new Map<string, string>();
  return {
    note(key: string, state: Summary) {
      const text = JSON.stringify(state); if (last.get(key) === text) return;
      last.set(key, text); const list = (seen[key] ??= []); list.push({ t: now(), ...state });
      while (list.length > MOST || (list[1] && list[1].t < now() - DAY)) list.shift(); // one from before the window says how it began
    },
    all: () => seen,
  };
}
