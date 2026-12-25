/*
 * Works out where each room's window goes. The house grows with the home: a small home gets two
 * roomy floors, a big one more windows on each, and the largest rooms sit on the ground floor.
 */
export type Room = { name: string; panes: number };
export type Window = Room & { x: number; y: number; w: number; h: number; label: number };
export const WALL = { left: 60, right: 460, side: 580 } as const;
const INSIDE = 340, GAP = 40, MAX = 12;

export function planHouse(rooms: Room[]) {
  const many = rooms.length > 7, widest = many ? 2 : rooms.length > 4 ? 3 : 4; // in a full house, rooms share the floor more evenly
  const list = rooms.slice(0, MAX).map((r) => ({ ...r, units: Math.max(1, Math.min(widest, r.panes)) })).sort((a, b) => b.units - a.units);
  const fits = list.length <= 4 ? 3 : list.length <= 7 ? 5 : 6, floors: (typeof list)[] = [];
  for (const r of list) {
    const f = floors.find((x) => x.length < 3 && x.reduce((n, y) => n + y.units, 0) + r.units <= fits);
    if (f) f.push(r); else floors.push([r]);
  }
  if (!floors.length) floors.push([]);
  const n = floors.length, tall = [128, 122, 100, 84][Math.min(n, 4) - 1]!, roof = 174, bottom = roof + 18 + n * tall, windows: Window[] = [];
  floors.forEach((f, i) => {
    const room = INSIDE - GAP * (f.length - 1), units = f.reduce((s, r) => s + r.units, 0), unit = Math.min(94, room / Math.max(units, f.length === 1 ? 2 : units)), h = tall - 46;
    let x = WALL.left + 40;
    for (const r of f) { const w = Math.max(58, unit * r.units); windows.push({ name: r.name, panes: r.panes, x, y: bottom - (i + 1) * tall + 6, w, h, label: w + GAP - 6 }); x += w + GAP; }
  });
  return { windows, bottom, height: bottom, hidden: Math.max(0, rooms.length - MAX) };
}
