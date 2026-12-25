import { after } from './colour';
import type { Automation, Daylight, Device, History, Holiday, Info, OwnScene, Params, Place, Scene, Summary, Timer } from '@core/types';
import { clock, DAYLIGHT, HOUR, minutesBetween, minutesOf, nextRun, warmTemp } from '@core/time';

/* A pretend home with the same answers as the real engine, so everything can be tried without bulbs. */
const SCENES: Scene[] = ([[6, 'Cozy'], [15, 'Focus'], [16, 'Relax'], [14, 'Night Light'], [18, 'TV Time'], [30, 'Golden White'], [3, 'Sunset', 1], [1, 'Ocean', 1], [7, 'Forest', 1], [5, 'Fireplace', 1], [4, 'Party', 1], [29, 'Candlelight', 1]] as [number, string, number?][]).map(([id, name, d]) => ({ id, name, dynamic: !!d }));
const EVERY = [0, 1, 2, 3, 4, 5, 6];

export function createDemo() {
  let made = 0; const bulb = (key: string, room: string, name: string, summary: Summary, more: Partial<Device> = {}): Device => ({ key: `wiz:${key}`, room, name, driver: 'wiz', kind: 'bulb', online: true, color: true, tunableWhite: true, dimmable: true, effects: true, limits: { minDimming: 1, tempMin: 2200, tempMax: 6500 }, ip: `192.168.1.${21 + made}`, signal: -48 - ((made++ * 11) % 34), summary, ...more });
  const white = (on: boolean, brightness: number, temp: number): Summary => ({ on, brightness, mode: 'white', temp });
  let lights: Device[] = [
    bulb('floor', 'Living room', 'Floor lamp', white(true, 72, 2700)), bulb('ceiling', 'Living room', 'Ceiling', white(true, 45, 4000)),
    bulb('shelf', 'Living room', 'Shelf strip', { on: true, brightness: 60, mode: 'color', r: 60, g: 120, b: 255 }), bulb('bedside', 'Bedroom', 'Bedside', white(true, 28, 2200)),
    bulb('pendant', 'Bedroom', 'Pendant', white(false, 80, 2700)), bulb('counter', 'Kitchen', 'Counter', white(false, 90, 5000), { online: false, signal: undefined, offline: 'Not answering. Is it switched on at the wall?' }),
  ];
  const t0 = Date.now(), ago = (h: number) => t0 - h * HOUR, history: History = {
    'wiz:floor': [{ t: ago(9), ...white(false, 72, 2700) }, { t: ago(3), ...white(true, 72, 2700) }], 'wiz:ceiling': [{ t: ago(9), ...white(false, 60, 4000) }, { t: ago(3), ...white(true, 62, 4000) }, { t: ago(1.1), ...white(true, 45, 4000) }],
    'wiz:shelf': [{ t: ago(9), on: false, mode: 'white' }, { t: ago(1.1), ...lights[2]!.summary! }], 'wiz:bedside': [{ t: ago(9), ...white(false, 28, 2200) }, { t: ago(0.3), ...white(true, 28, 2200) }],
    'wiz:pendant': [{ t: ago(9), ...white(false, 80, 2700) }], 'wiz:counter': [{ t: ago(9), ...white(false, 90, 5000) }, { t: ago(2.9), ...white(true, 90, 5000) }, { t: ago(1.1), ...white(false, 90, 5000) }],
  };
  const id = () => Math.random().toString(16).slice(2, 12);
  const next = (t: Timer, from = Date.now()) => nextRun(t, from, a?.place ?? null);
  const timer = (name: string, target: string, action: Timer['action'], when: Timer['when'], enabled = true): Timer => { const t: Timer = { id: id(), name, target, action, when, enabled, next: null }; t.next = enabled ? next(t) : null; return t; };
  let a: Automation, removed: Device[] = []; // as they stood before the last removal
  // one thing always happens soon, whatever time the demo is opened
  const soon = new Date(t0 + 50 * 60e3); soon.setMinutes(soon.getMinutes() < 30 ? 30 : 60, 0, 0);
  a = {
    favourites: [['Evening', { 'wiz:floor': { state: true, dimming: 40, temp: 2700 }, 'wiz:ceiling': { state: true, dimming: 40, temp: 2700 }, 'wiz:shelf': { state: true, dimming: 40, temp: 2400 }, 'wiz:bedside': { state: true, dimming: 40, temp: 2400 }, 'wiz:pendant': { state: false } }], ['Dinner', { 'wiz:floor': { state: true, dimming: 60, temp: 2400 }, 'wiz:ceiling': { state: true, dimming: 70, temp: 3000 }, 'wiz:shelf': { state: true, dimming: 40, temp: 2700 }, 'wiz:bedside': { state: false }, 'wiz:pendant': { state: false } }], ['Movie', { 'wiz:floor': { state: true, dimming: 12, temp: 2200 }, 'wiz:ceiling': { state: false }, 'wiz:shelf': { state: true, dimming: 20, r: 90, g: 60, b: 255 }, 'wiz:bedside': { state: false }, 'wiz:pendant': { state: false } }], ['Bright', Object.fromEntries(lights.map((l) => [l.key, { state: true, dimming: 100, temp: 4600 }]))]].map(([name, states]) => ({ id: id(), name: name as string, states: states as Record<string, Params> })),
    timers: [timer('', 'room:Living room', { type: 'set', dimming: 46, ifOn: true }, { type: 'weekly', time: clock(soon.getTime()), days: EVERY }), timer('', 'all', { type: 'off' }, { type: 'weekly', time: '23:00', days: EVERY }), timer('', 'wiz:pendant', { type: 'wake', minutes: 20 }, { type: 'weekly', time: '07:00', days: EVERY })],
    daylight: DAYLIGHT, scenes: [{ id: id(), name: 'Slow dusk', colours: ['#ff8a4a', '#d86aa0', '#6a78e8'], seconds: 30 }], holiday: { on: false, from: '18:30', to: '23:00' }, place: { lat: 28.6, lon: 77.2 },
  };
  const info: Info = { version: 'demo', wifi: '', wizKey: false, dataFile: '', home: 'Maple House', autostart: null };
  const fail = (m: string): never => { throw new Error(m); }, find = (k: string) => lights.find((l) => l.key === k) ?? fail('Unknown light');
  const change = (l: Device, p: Params) => {
    if (!l.online) return;
    const keys = Object.keys(p), warm = l.warmDim && l.tunableWhite !== false && p.dimming !== undefined && keys.every((k) => k === 'dimming' || (k === 'state' && p.state === true)) && l.summary?.mode === 'white' ? { temp: warmTemp(p.dimming, l.limits?.warmCurve, l.limits?.tempMin ?? 2200, l.limits?.tempMax ?? 6500) } : {};
    const s = after(l.summary, { ...p, ...warm }); if (p.sceneId !== undefined) s.scene = SCENES.find((x) => x.id === p.sceneId)?.name; if (Object.keys(p).join() !== 'dimming') l.play = null; l.summary = s; l.fade = null; (history[l.key] ??= []).push({ t: Date.now(), ...s }); lights = lights.map((x) => (x === l ? { ...l } : x));
  };
  const inTarget = (l: Device, to: string) => to === 'all' || to === l.key || to === `room:${l.room}`;
  const now = (): Record<string, Params> => Object.fromEntries(lights.filter((l) => l.online).map((l) => [l.key, l.summary?.on ? { state: true, dimming: l.summary.brightness, ...(l.summary.mode === 'white' ? { temp: l.summary.temp } : l.summary.mode === 'scene' ? { sceneId: l.summary.sceneId } : { r: l.summary.r, g: l.summary.g, b: l.summary.b }) } : { state: false }]));
  /** Fades really run here too; trying one takes a minute, as with the real thing. */
  const act = (t: Timer, trying = false) => {
    const act = t.action;
    for (const l of lights.filter((x) => inTarget(x, t.target))) {
      if (act.type === 'favourite') { const p = a.favourites.find((f) => f.id === act.favourite)?.states[l.key]; if (p) change(l, p); }
      else if (act.type === 'wake' || act.type === 'sleep') {
        if (!l.online || (act.type === 'sleep' && !l.summary?.on)) continue; const from = act.type === 'wake' ? 1 : (l.summary?.brightness ?? 100); if (act.type === 'wake') change(l, { state: true, dimming: 1, temp: act.temp ?? 4000 });
        find(l.key).fade = { kind: act.type, start: Date.now(), end: Date.now() + (trying ? 1 : act.minutes) * 60e3, from, to: act.type === 'wake' ? (act.dimming ?? 100) : 1 };
      } else if (!(act.type === 'set' && act.ifOn && !l.summary?.on)) change(l, act.type === 'set' ? (act.dimming ? { state: true, dimming: act.dimming } : { state: false }) : { state: act.type === 'on' });
    }
  };
  setInterval(() => {
    const at = Date.now();
    for (const t of [...a.timers]) if (t.enabled && t.next && t.next <= at) {
      delete t.skipped; if (!a.holiday.on) act(t);
      if (t.when.type === 'once') a.timers = a.timers.filter((x) => x !== t); else t.next = next(t);
    }
    for (const l of lights) if (l.fade && l.fade.end <= at) change(l, l.fade.kind === 'wake' ? { state: true, dimming: l.fade.to } : { state: false });
  }, 1000);

  return async (method: string, path: string, body: unknown): Promise<unknown> => {
    await new Promise((r) => setTimeout(r, 40));
    const [, , what, key = '', sub] = path.split('/').map(decodeURIComponent), b = (body ?? {}) as Record<string, never> & Params, copy = <T>(x: T): T => structuredClone(x);
    if (what === 'ping') return copy(info);
    if (what === 'scenes') return copy(SCENES);
    if (what === 'history') return copy(history);
    if (what === 'automation') return copy(a);
    if (what === 'all') { lights.forEach((l) => change(l, b)); return {}; }
    if (what === 'rooms') { const { room, ...p } = b as unknown as { room: string } & Params; lights.filter((l) => l.room === room).forEach((l) => change(l, p)); return {}; }
    if (what === 'discover') { await new Promise((r) => setTimeout(r, 1200)); if (lights.every((l) => l.online) && !lights.some((l) => l.key === 'wiz:hall')) lights = [...lights, bulb('hall', '', 'Bulb 4f2a', white(true, 60, 2700))]; lights = lights.map((l) => (l.online ? l : { ...l, online: true, offline: undefined })); return copy(lights); }
    if (what === 'fades') { if (method === 'POST') { const { key: k, minutes } = b as unknown as { key: string; minutes: number }, l = find(k); if (!l.summary?.on) fail('The light is already off'); l.fade = { kind: 'sleep', start: Date.now(), end: Date.now() + minutes * 60e3, from: l.summary?.brightness ?? 100, to: 1 }; return copy(l.fade); } find(key).fade = null; return {}; }
    if (what === 'bring-back') { const back = removed.filter((l) => (b as unknown as { keys: string[] }).keys.includes(l.key) || lights.some((x) => x.key === l.key)).map((l) => lights.find((x) => x.key === l.key) ?? l); lights = [...back, ...lights.filter((l) => !back.includes(l))]; return copy(back); }
    if (what === 'favourites') {
      if (method === 'PUT') { if (!key) { const { ids } = b as unknown as { ids: string[] }; a.favourites = ids.flatMap((i) => a.favourites.find((f) => f.id === i) ?? []); return {}; } const f = { ...(a.favourites.find((x) => x.id === key) ?? fail('Unknown favourite')), states: (b as unknown as { states: Record<string, Params> }).states }; a.favourites = a.favourites.map((x) => (x.id === key ? f : x)); return copy(f); }
      if (sub === 'apply') { const f = a.favourites.find((x) => x.id === key) ?? fail('Unknown favourite'); lights.forEach((l) => { const p = f.states[l.key]; if (p) change(l, p); }); return {}; }
      if (method === 'DELETE') { a.favourites = a.favourites.filter((f) => f.id !== key); return {}; }
      if (method === 'PATCH') { const f = a.favourites.find((x) => x.id === key) ?? fail('Unknown favourite'), c = b as unknown as { name?: string; current?: boolean }, n = { ...f, name: c.name ?? f.name, states: c.current ? now() : f.states }; a.favourites = a.favourites.map((x) => (x === f ? n : x)); return copy(n); }
      const { name, states, id: old } = b as unknown as { name: string; states?: Record<string, Params>; id?: string }, f = { id: old ?? id(), name, states: states ?? now() }; a.favourites = [...a.favourites, f]; return copy(f);
    }
    if (what === 'timers') {
      const make = (old?: Timer) => { const { target, action, when, name = '' } = b as unknown as Timer; if (when.type === 'once' && when.at <= Date.now()) fail('That time has passed. Choose a later one.'); const t = timer(name, target, action, when); if (old) t.id = old.id; return t; };
      if (method === 'POST' && !sub) { const t = make(); t.id = (b as unknown as Timer).id ?? t.id; a.timers = [...a.timers, t]; return copy(t); }
      const old = a.timers.find((t) => t.id === key) ?? fail('Unknown timer');
      if (method === 'PUT') { const t = make(old); a.timers = a.timers.map((x) => (x.id === key ? t : x)); return copy(t); }
      if (sub === 'try') { if (old.action.type === 'sleep' && !lights.some((l) => inTarget(l, old.target) && l.summary?.on)) fail('Turn the light on first, so there is something to dim'); act(old, true); return {}; }
      if (method === 'PATCH') { const c = b as unknown as { enabled?: boolean; skip?: boolean; clearMissed?: boolean }; if (c.clearMissed) delete old.missed; else if (c.skip === undefined) { old.enabled = !!c.enabled; delete old.skipped; delete old.missed; old.next = old.enabled ? next(old) : null; } else if (c.skip) { if (old.when.type !== 'once' && !old.skipped && old.next) { old.skipped = old.next; old.next = next(old, old.next); } } else { delete old.skipped; old.next = next(old); } a.timers = [...a.timers]; return copy(old); }
      a.timers = a.timers.filter((t) => t.id !== key); return {};
    }
    if (what === 'my-scenes') { if (sub === 'play') { const s = a.scenes.find((x) => x.id === key) ?? fail('Unknown scene'), l = find((b as unknown as { key: string }).key), c = s.colours[0]!; change(l, { state: true, r: parseInt(c.slice(1, 3), 16), g: parseInt(c.slice(3, 5), 16), b: parseInt(c.slice(5, 7), 16) }); find(l.key).play = { id: s.id, name: s.name }; return {}; } if (method === 'DELETE') { a.scenes = a.scenes.filter((x) => x.id !== key); return {}; } const s = { ...(b as unknown as OwnScene), id: key || id() }; a.scenes = key ? a.scenes.map((x) => (x.id === key ? s : x)) : [...a.scenes, s]; return copy(s); }
    if (what === 'daynight') { a.daylight = { ...a.daylight, ...(b as unknown as Daylight) }; return copy(a.daylight); }
    if (what === 'holiday') { const h = { ...a.holiday, ...(b as unknown as Holiday) }; if (minutesBetween(minutesOf(h.from), minutesOf(h.to)) < 60) fail('Leave at least an hour between start and end'); a.holiday = h; return copy(a.holiday); }
    if (what === 'place') { const p = b as unknown as Place, sunny = (t: Timer) => t.when.type === 'weekly' && !!t.when.sun; if (p.lat === undefined && a.timers.some(sunny)) fail('A routine uses sunrise or sunset. Delete it first.'); a.place = p.lat === undefined ? null : { lat: Math.round(p.lat * 10) / 10, lon: Math.round(p.lon * 10) / 10 }; a.timers = a.timers.map((t) => (sunny(t) ? { ...t, skipped: undefined, next: t.enabled ? next(t) : null } : t)); return { place: a.place }; }
    if (what === 'home') { info.home = (b as unknown as { name: string }).name; return copy(info); }
    if (what === 'wiz-key') { info.wizKey = method === 'PUT'; return copy(info); }
    if (what === 'backup') return copy({ type: 'bulbhouse-backup', version: 1, savedAt: new Date().toISOString(), timers: a.timers, favourites: a.favourites, scenes: a.scenes, daylight: a.daylight, holiday: { from: a.holiday.from, to: a.holiday.to }, devices: Object.fromEntries(lights.map((l) => [l.key, { name: l.name, room: l.room, warmDim: l.warmDim ?? false, sceneDefaults: l.sceneDefaults ?? {} }])), demo: { a, lights } });
    if (what === 'restore') { const d = (b as unknown as { demo?: { a: Automation; lights: Device[] } }).demo; if (!d) return fail('The demo home can only bring back its own backups'); a = copy(d.a); lights = copy(d.lights); return { favourites: a.favourites.length, scenes: a.scenes.length, timers: a.timers.length, left: 0 }; }
    if (what === 'reset') { lights = []; info.home = ''; info.wizKey = false; a = { ...a, favourites: [], timers: [], scenes: [], place: null }; return {}; }
    if (what === 'scan') { await new Promise((r) => setTimeout(r, 1500)); return []; }
    if (what === 'tuya' || what === 'hue') return fail('This needs a real light, so the demo home leaves it out');
    if (what === 'devices') {
      if (method === 'DELETE') { removed = lights; lights = key ? lights.filter((l) => l !== find(key)) : []; return { keys: removed.map((l) => l.key) }; }
      if (!key) return copy(lights);
      const l = find(key);
      if (sub === 'switch') return { once: { temp: 2700, brightness: 60 }, twice: { scene: 'Cozy', brightness: 40 }, lastLight: false, fadeIn: 500, fadeOut: 500 };
      if (sub === 'blink') { const on = !!l.summary?.on; change(l, { state: !on }); setTimeout(() => change(find(key), { state: on }), 900); return {}; }
      if (method === 'POST') { if (!l.online) fail(l.offline!); change(l, b); return {}; }
      if (method === 'PATCH') { const { dayNight, sceneDefault: sd, ...rest } = b as unknown as Partial<Device> & { dayNight?: boolean; sceneDefault?: { sceneId: number; dimming: number | null; speed?: number } }; if (sd) { const { [sd.sceneId]: _, ...others } = l.sceneDefaults ?? {}; l.sceneDefaults = sd.dimming === null ? others : { ...others, [sd.sceneId]: { dimming: sd.dimming, speed: sd.speed } }; } Object.assign(l, rest, dayNight === undefined ? {} : { auto: dayNight ? { paused: false } : null }); lights = [...lights]; return copy(l); }
      return copy(l);
    }
    return fail('Not part of the demo');
  };
}
