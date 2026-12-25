import type { Caps, Limits, Params, Summary, WallSwitch } from '../types.ts';
import type { FoundDevice, Saved } from '../store.ts';

/** What every kind of light must be able to do. The rest of the engine knows nothing else about brands. */
export type Brand = {
  caps(d: Saved): Caps;
  limits(d: Saved): Limits;
  read(d: Saved): Promise<Reading>;
  /** `now` is what the light was last seen doing, for lights that need to be told more than the change. */
  write(d: Saved, p: Params, now: Summary | null): Promise<void>;
  /** Look for a light that went quiet. Resolves with what changed about where it is. */
  find?(d: Saved): Promise<Partial<Saved> | undefined>;
  /** What this very light can do, asked once per firmware version. */
  learn?(d: Saved): Promise<Partial<Limits>>;
  /** What the switch on the wall does, for bulbs that remember that. */
  wallSwitch?(d: Saved): Promise<WallSwitch>;
  whyQuiet(d: Saved): string;
  close?(): void;
};
export type Reading = Summary & { signal?: number };
export type { FoundDevice, Saved };

export const WHITES: Limits = { minDimming: 10, tempMin: 2200, tempMax: 6500 };
export const NO_ANSWER = 'Not answering. Check it has power.';

type RGB = [number, number, number];
/** Hue (0–360) and saturation (0–1). How bright the colour is, is the light's brightness and not part of it. */
export function toHueSat(r: number, g: number, b: number): [number, number] {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b); if (!d) return [0, 0];
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, d / max];
}
/** That colour at full strength. */
export function fromHueSat(h: number, s: number): RGB {
  const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round(255 * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return [f(5), f(3), f(1)];
}
