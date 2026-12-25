import { css, mix, type RGB } from './colour';
import { isLight } from './theme';

/** The page is the sky outside: it follows the hour being looked at, always apart from the house. */
type Hours = [number, RGB][];
const DARK: Hours = [[0, [14, 31, 25]], [4, [14, 32, 26]], [6, [17, 38, 33]], [8, [19, 42, 35]], [16, [19, 42, 35]], [18.5, [18, 39, 31]], [20.5, [16, 35, 28]], [24, [14, 31, 25]]];
const LIGHT: Hours = [[0, [224, 232, 226]], [5, [226, 233, 227]], [8, [240, 245, 238]], [16, [240, 245, 238]], [18.5, [243, 239, 229]], [20.5, [229, 235, 229]], [24, [224, 232, 226]]];
export function sky(ms: number) {
  const hours = isLight() ? LIGHT : DARK, d = new Date(ms), h = d.getHours() + d.getMinutes() / 60, i = Math.max(1, hours.findIndex(([t]) => t >= h)), [t0, a] = hours[i - 1]!, [t1, b] = hours[i]!;
  return css(mix(a, b, (h - t0) / (t1 - t0)));
}
