import type { Caps, Limits, Params, Summary } from '../types.ts';
import type { Result } from '../home.ts';
import type { Saved, Store } from '../store.ts';

/** What every part of the automation works with. In tests, the lights and the clock are pretend. */
export type Context = {
  store: Store;
  now: () => number;
  /** Change a light now. */
  apply: (d: Saved, p: Params) => Promise<Result>;
  /** The same, and keep trying for a while if it doesn't answer. */
  send: (d: Saved, p: Params) => Promise<Result>;
  read: (d: Saved) => Promise<Summary>;
  /** What a light was last seen doing. */
  last: (key: string) => Summary | null;
  limits: (d: Saved) => Caps & Limits;
  /** The lights a target stands for: `all`, `room:Kitchen` or one light's key. */
  lights: (target: string) => Saved[];
};
