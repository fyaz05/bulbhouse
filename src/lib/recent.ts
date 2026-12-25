import { useSyncExternalStore } from 'react';
import type { Exact } from './colour';

/** The last few scenes of each light, and the last few colours, chosen here. */
type Recent = { scenes: Record<string, number[]>; colours: Exact[] };
const KEY = 'bulbhouse.recent', SCENES = 5, COLOURS = 7, subs = new Set<() => void>();
const isColour = (c: unknown): c is Exact => !!c && typeof c === 'object' && ['r', 'g', 'b', 'c', 'w'].every((k) => Number.isFinite((c as Record<string, unknown>)[k]));
function read(): Recent {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? '') as Recent, scenes = r.scenes && !Array.isArray(r.scenes) ? Object.entries(r.scenes).filter(([, l]) => Array.isArray(l)) : [];
    return { scenes: Object.fromEntries(scenes.map(([k, l]) => [k, l.filter(Number.isFinite).slice(0, SCENES)])), colours: (Array.isArray(r.colours) ? r.colours : []).filter(isColour).slice(0, COLOURS) };
  } catch { return { scenes: {}, colours: [] }; }
}
let state = read();
const save = (p: Partial<Recent>) => { state = { ...state, ...p }; try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private window */ } subs.forEach((f) => f()); };
const same = (a: Exact, b: Exact) => a.r === b.r && a.g === b.g && a.b === b.b && a.c === b.c && a.w === b.w;

/** The colour someone is still working on: finding the hue, then the strength, is one choice and not two. */
let working: { key: string; colour: Exact; at: number } | null = null;
export const recent = {
  scene: (key: string, id: number) => save({ scenes: { ...state.scenes, [key]: [id, ...(state.scenes[key] ?? []).filter((x) => x !== id)].slice(0, SCENES) } }),
  scenes: (key: string) => state.scenes[key] ?? [],
  /** Both of these answer with what takes it back. What was chosen in between stays in front. */
  clearScenes(key: string) { const old = recent.scenes(key); save({ scenes: { ...state.scenes, [key]: [] } }); return () => save({ scenes: { ...state.scenes, [key]: [...new Set([...recent.scenes(key), ...old])].slice(0, SCENES) } }); },
  clearColours() { const old = state.colours; working = null; save({ colours: [] }); return () => save({ colours: [...state.colours, ...old.filter((c) => !state.colours.some((x) => same(x, c)))].slice(0, COLOURS) }); },
  /** A colour that was typed. */
  colour(c: Exact) { working = null; save({ colours: [c, ...state.colours.filter((x) => !same(x, c))].slice(0, COLOURS) }); },
  /** A colour found by sliding. */
  slid(key: string, c: Exact) {
    const w = working, now = Date.now(), rest = w?.key === key && now - w.at < 6000 ? state.colours.filter((x) => !same(x, w.colour)) : state.colours;
    save({ colours: [c, ...rest.filter((x) => !same(x, c))].slice(0, COLOURS) }); working = { key, colour: c, at: now };
  },
};
export const useRecent = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
