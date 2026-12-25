import type { Scene } from '../types.ts';

/** Scenes built into WiZ bulbs. 35 (Alarm) is left out on purpose: it flashes. */
const STEADY: [number, string][] = [[6, 'Cozy'], [9, 'Wake up'], [10, 'Bedtime'], [11, 'Warm White'], [12, 'Daylight'], [13, 'Cool White'], [14, 'Night Light'], [15, 'Focus'], [16, 'Relax'], [17, 'True Colors'], [18, 'TV Time'], [19, 'Plant Growth'], [30, 'Golden White'], [34, 'White'], [40, 'Dim-to-warm']];
const MOVING: [number, string][] = [[1, 'Ocean'], [2, 'Romance'], [3, 'Sunset'], [4, 'Party'], [5, 'Fireplace'], [7, 'Forest'], [8, 'Pastel Colors'], [20, 'Spring'], [21, 'Summer'], [22, 'Fall'], [23, 'Deep Dive'], [24, 'Jungle'], [25, 'Mojito'], [26, 'Club'], [27, 'Christmas'], [28, 'Halloween'], [29, 'Candlelight'], [31, 'Pulse'], [32, 'Steampunk'], [33, 'Diwali'], [36, 'Snowy sky']];

export const SCENES: ReadonlyMap<number, Scene> = new Map([...STEADY.map(([id, name]) => ({ id, name, dynamic: false })), ...MOVING.map(([id, name]) => ({ id, name, dynamic: true }))].sort((a, b) => a.id - b.id).map((s) => [s.id, s]));
