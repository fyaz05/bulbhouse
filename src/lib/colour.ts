import type { Device, Params, Scene, Summary } from '@core/types';

export type RGB = readonly [number, number, number];

export const css = (c: RGB) => `rgb(${c[0]} ${c[1]} ${c[2]})`;
export const mix = (a: RGB, b: RGB, f: number): RGB => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * f)) as unknown as RGB;

/** Whites as they look on screen beside each other, rather than as measured. */
const WHITES: [number, RGB][] = [[2200, [255, 160, 84]], [2700, [255, 184, 116]], [4000, [255, 221, 186]], [5000, [255, 239, 224]], [6500, [226, 236, 255]]];
export function kelvin(k: number): RGB {
  let i = 1;
  while (i < WHITES.length - 1 && k > WHITES[i]![0]) i++;
  const [k0, a] = WHITES[i - 1]!, [k1, b] = WHITES[i]!;
  return mix(a, b, Math.min(1, Math.max(0, (k - k0) / (k1 - k0))));
}
export const WARMTH = `linear-gradient(90deg, ${WHITES.map(([k, c]) => `${css(c)} ${Math.round(((k - 2200) / 4300) * 100)}%`).join(', ')})`;
export const nameOfWhite = (k: number) => (k < 2500 ? 'Candle' : k < 3300 ? 'Warm white' : k < 4600 ? 'Neutral' : k < 5800 ? 'Daylight' : 'Cool white');

/** Full-strength colour for the bulb at a hue (0–360). */
export function hue(h: number): RGB {
  const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)))); };
  return [f(5), f(3), f(1)];
}
export function hueOf([r, g, b]: RGB): number {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360);
}
const HUES = ['Red', 'Orange', 'Yellow', 'Lime', 'Green', 'Mint', 'Cyan', 'Sky blue', 'Blue', 'Violet', 'Pink', 'Rose', 'Red'];
const nameOfHue = (h: number) => HUES[Math.round(h / 30)]!;
/** Too pale to call by its hue: that is white. Exact preset matches keep their button label. */
export const nameOfColour = (c: RGB) => {
  const max = Math.max(...c); if (max && 1 - Math.min(...c) / max < 0.12) return 'White';
  const preset = COLOURS_TO_TAP.find(([, code]) => { const p = hex(code); return Math.abs(p[0] - c[0]) <= 2 && Math.abs(p[1] - c[1]) <= 2 && Math.abs(p[2] - c[2]) <= 2; });
  return preset ? preset[0] : nameOfHue(hueOf(c));
};

const luminance = (c: RGB) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** The same colour, lightened until dark text on it is easy to read (deep blue and red need it). */
export function lift(c: RGB): RGB { let out = c; for (let f = 0.06; luminance(out) < 0.27 && f <= 1; f += 0.06) out = mix(c, [255, 255, 255], f); return out; }
export const HUE_BAR = `linear-gradient(90deg, ${Array.from({ length: 13 }, (_, i) => css(lift(hue(i * 30)))).join(', ')})`;

/** One tap away, in the order they are shown. */
export const WHITES_TO_TAP: [string, number][] = [['Candle', 2200], ['Warm', 2700], ['Soft', 3000], ['Neutral', 4000], ['Daylight', 5000], ['Cool', 6500]];
export const COLOURS_TO_TAP: [string, string][] = [['Red', '#ff3b30'], ['Orange', '#ff7a00'], ['Yellow', '#ffd60a'], ['Green', '#34c759'], ['Mint', '#00f5a0'], ['Cyan', '#00e5ff'], ['Blue', '#0a84ff'], ['Purple', '#7d4dff'], ['Pink', '#ff2d92'], ['White', '#ffffff']];

/** A colour exactly as sent to the light: `c` and `w` are the bulb's own cool and warm white, mixed in. */
export type Exact = { r: number; g: number; b: number; c: number; w: number };
export const exactOf = (s: Pick<Summary, 'r' | 'g' | 'b' | 'c' | 'w'>): Exact => ({ r: s.r ?? 0, g: s.g ?? 0, b: s.b ?? 0, c: s.c ?? 0, w: s.w ?? 0 });
export const toHex = (p: Pick<Summary, 'r' | 'g' | 'b'>) => `#${[p.r, p.g, p.b].map((v) => (v ?? 0).toString(16).padStart(2, '0')).join('')}`;
/** A colour code someone typed, long or short, with or without the #. Undefined if it isn't one. */
export function readCode(text: string): string | undefined { const v = text.trim().replace(/^#/, '').toLowerCase(); return /^[0-9a-f]{6}$/.test(v) ? `#${v}` : /^[0-9a-f]{3}$/.test(v) ? `#${[...v].map((x) => x + x).join('')}` : undefined; }

const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as unknown as RGB;
export const fromHex = hex;
/** Three colours that stand for each built-in scene. Bulbs don't say what a scene looks like: 16 and 17 were matched by eye to a real one. */
const SCENES: Record<number, [string, string, string]> = {
  1: ['#549cf0', '#36c4d0', '#78aaff'], 2: ['#ff7db4', '#ff5f96', '#ffa9c9'], 3: ['#ff7a3d', '#ff6078', '#ffb054'], 4: ['#c86bff', '#ff5fa8', '#5c8cff'], 5: ['#ff8c1a', '#ff5a32', '#ffb850'],
  6: ['#ffb86b', '#ffa054', '#ffcd96'], 7: ['#3ecf6b', '#96d65a', '#46b482'], 8: ['#f7c6ff', '#c6e2ff', '#ffe3c6'], 9: ['#ffd27a', '#ffb874', '#fff0c8'], 10: ['#a07aff', '#7a8cff', '#c8a0ff'],
  11: ['#ffb874', '#ffc48a', '#ffa860'], 12: ['#ffefe0', '#fff6ea', '#ffe6cc'], 13: ['#e2ecff', '#f0f5ff', '#d4e2ff'], 14: ['#b4783c', '#965f30', '#c88a4c'], 15: ['#e8f4ff', '#ffefe0', '#d6e6ff'], 16: ['#d9c2ff', '#e8daff', '#c8aaff'],
  17: ['#ffd2a1', '#ffe2c2', '#ffc48c'], 18: ['#9ec9ff', '#7aa8e8', '#c4dcff'], 19: ['#ff6fd8', '#c86bff', '#ff9ae4'], 20: ['#a6ff8a', '#ffb0dc', '#e8ff9a'], 21: ['#ffe45e', '#7adfff', '#ffb850'], 22: ['#ff9a3c', '#e8743c', '#ffc864'],
  23: ['#4a7af0', '#3aa0e0', '#6a6af0'], 24: ['#3cb86a', '#7ac85a', '#2e9a70'], 25: ['#7dff9a', '#c8ff8a', '#5ae0a8'], 26: ['#ff4ad8', '#7a6aff', '#3ae0ff'], 27: ['#ff6a5a', '#5ad07a', '#ff8a7a'], 28: ['#ff8a2a', '#a86bff', '#ffa84a'],
  29: ['#ffb347', '#ff9440', '#ffc878'], 30: ['#ffcf70', '#ffdf9a', '#ffc050'], 31: ['#ff6ec7', '#ff9ad8', '#e85ab0'], 32: ['#c99a4a', '#a87a3a', '#e0b464'], 33: ['#ff9f1a', '#ff6a7a', '#ffd04a'], 34: ['#fff3e2', '#ffffff', '#ffe8cc'], 36: ['#cfe6ff', '#ffffff', '#a8ccf8'], 40: ['#ffa054', '#ffc48a', '#ffe8cc'],
};
export const sceneColours = (id: number): [string, string, string] => (Object.hasOwn(SCENES, id) ? SCENES[id] : undefined) ?? ['#ffb874', '#ffd8b0', '#ffa054'];

/** The one colour that stands for what a light is doing. */
export function colourOf(s: Pick<Summary, 'mode' | 'temp' | 'sceneId' | 'r' | 'g' | 'b' | 'w' | 'c'> | null | undefined): RGB {
  if (!s) return kelvin(2700);
  if (s.mode === 'white') return kelvin(s.temp ?? 2700);
  if (s.mode === 'scene') return hex(sceneColours(s.sceneId ?? 0)[0]);
  if (s.mode === 'color') return s.r || s.g || s.b ? lift([s.r ?? 0, s.g ?? 0, s.b ?? 0]) : kelvin((s.c ?? 0) > (s.w ?? 0) ? 5000 : 2700);
  return kelvin(2700);
}
const nameOfState = (s: Summary | null) => (!s ? '' : s.mode === 'white' ? nameOfWhite(s.temp ?? 2700) : s.mode === 'scene' ? (s.scene ?? 'Scene') : s.mode === 'color' ? nameOfColour([s.r ?? 0, s.g ?? 0, s.b ?? 0]) : '');
/** What a light is doing, in words, including the name of a scene that is playing. */
export function doing(s: Summary | null, light: Pick<Device, 'play'>, scenes: Scene[]): string {
  if (s?.mode === 'color' && light.play) return light.play.name;
  if (s?.mode === 'scene') return scenes.find((x) => x.id === s.sceneId)?.name ?? s.scene ?? 'Scene';
  return s?.mode === 'white' ? `${nameOfWhite(s.temp ?? 2700)}, ${s.temp ?? 2700} K` : nameOfState(s);
}

/** What a change will look like once the light has made it. */
export function after(s: Summary | null, p: Params): Summary {
  const n: Summary = { ...(s ?? { on: false, mode: 'white', temp: 2700 }) };
  if (p.state !== undefined) n.on = p.state; else if (p.temp !== undefined || p.r !== undefined || p.sceneId !== undefined) n.on = true;
  if (p.dimming !== undefined) n.brightness = p.dimming;
  if (p.temp !== undefined) { n.mode = 'white'; n.temp = p.temp; }
  if (p.r !== undefined) { n.mode = 'color'; n.r = p.r; n.g = p.g ?? 0; n.b = p.b ?? 0; n.c = p.c ?? 0; n.w = p.w ?? 0; }
  if (p.sceneId !== undefined) { n.mode = 'scene'; n.sceneId = p.sceneId; n.scene = undefined; }
  if (p.speed !== undefined) n.speed = p.speed;
  return n;
}
/** The change that brings a light back to a state it was in. */
export function toParams(s: Summary | null): Params {
  if (!s) return { state: false };
  const p: Params = { state: s.on };
  if (!s.on) return p;
  if (s.brightness) p.dimming = s.brightness;
  if (s.mode === 'scene' && s.sceneId) { p.sceneId = s.sceneId; if (s.speed) p.speed = s.speed; }
  else if (s.mode === 'color') Object.assign(p, { r: s.r ?? 0, g: s.g ?? 0, b: s.b ?? 0, c: s.c ?? 0, w: s.w ?? 0 });
  else if (s.mode === 'white' && s.temp) p.temp = s.temp;
  return p;
}
