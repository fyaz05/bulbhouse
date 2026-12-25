import type { Favourite, Found, Info, Kind, Params } from './types.ts';
import type { AutomationEngine } from './automation/index.ts';
import { findBridges, lightsOf, pair } from './brands/hue.ts';
import { listen } from './brands/tuya.ts';
import { SCENES } from './brands/wiz-scenes.ts';
import { list, object, params as checkParams, whole, words } from './check.ts';
import { missing, Problem } from './errors.ts';
import type { createHistory } from './history.ts';
import type { Home, Result } from './home.ts';
import { isPrivate } from './network.ts';
import type { Saved, Store } from './store.ts';
import type { System } from './system.ts';

type Call = { params: Record<string, string>; body: unknown };
export type Routes = Record<string, (c: Call) => unknown>;
type Needs = { system: System; store: Store; home: Home; auto: AutomationEngine; history: ReturnType<typeof createHistory>; info: () => Info };

/** Finds the route for a request and runs it. Problems come back as errors with words people can read. */
export function createAsk(routes: Routes) {
  const table = Object.entries(routes).map(([route, run]) => { const [method, path] = route.split(' ') as [string, string]; return { method, pattern: new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), run }; });
  return async (method: string, path: string, body: unknown = {}): Promise<unknown> => {
    for (const { method: m, pattern, run } of table) {
      const hit = m === method && pattern.exec(path); if (!hit) continue;
      const params = Object.fromEntries(Object.entries(hit.groups ?? {}).map(([k, v]) => { try { return [k, decodeURIComponent(v)]; } catch { throw new Problem('Unreadable address'); } }));
      return (await run({ params, body })) ?? { ok: true };
    }
    throw new Problem('Not found', 404);
  };
}

/** Everything the screens can ask for. */
export function createRoutes({ system, store, home, auto, history, info }: Needs): Routes {
  const light = (c: Call): Saved => { const d = store.device(c.params.key!); if (!d) throw missing('light'); return d; };
  const must = (r: Result) => { if (!r.ok) throw new Problem(r.error, r.quiet ? 504 : 502); };
  /** Many lights at once: fine if any of them did it. */
  const some = (list: Result[]) => { if (list.length && !list.some((r) => r.ok)) must(list[0]!); return { failed: list.filter((r) => !r.ok).length }; };
  const change = (lights: Saved[], p: Params) => Promise.all(lights.map((d) => auto.change(d, p)));

  return {
    'GET /api/ping': info,
    'GET /api/scenes': () => [...SCENES.values()],
    'GET /api/history': history.all,

    'GET /api/devices': home.all,
    'POST /api/discover': async () => { await home.discover(); return home.all(); },
    'POST /api/all': async (c) => some(await change(store.devices(), checkParams(c.body))),
    'POST /api/rooms': async (c) => { const { room, ...p } = object(c.body), lights = store.devices().filter((d) => d.room === words(room)); if (!lights.length) throw missing('room'); return some(await change(lights, checkParams(p))); },
    'POST /api/devices/:key': async (c) => must(await auto.change(light(c), checkParams(c.body))),
    'POST /api/devices/:key/blink': (c) => home.blink(light(c)),
    'GET /api/devices/:key/switch': (c) => home.wallSwitch(light(c)),
    'PATCH /api/devices/:key': async (c) => {
      const d = light(c), b = object(c.body), patch: Partial<Saved> = {};
      if (words(b.name)) patch.name = words(b.name); if (typeof b.room === 'string') patch.room = words(b.room); if (typeof b.warmDim === 'boolean') patch.warmDim = b.warmDim;
      if (b.sceneDefault) { // the brightness and speed this person likes for a scene; without a brightness it is forgotten
        const { sceneId, dimming, speed } = object(b.sceneDefault), { [String(sceneId)]: _, ...others } = d.sceneDefaults ?? {}, p = checkParams({ sceneId, dimming: dimming ?? 100, speed: speed ?? undefined });
        patch.sceneDefaults = dimming == null ? others : { ...others, [p.sceneId!]: { dimming: p.dimming!, ...(p.speed ? { speed: p.speed } : {}) } };
      }
      store.update(d.key, patch); if (typeof b.dayNight === 'boolean') await auto.day.follow(d.key, b.dayNight);
      return home.look(store.device(d.key)!);
    },
    'DELETE /api/devices/:key': (c) => home.forget(light(c).key),
    /** Forget every light. Routines, looks and a paired Hue Bridge stay. */
    'DELETE /api/devices': () => { const keys = store.devices().map((d) => d.key); keys.forEach(home.forget); return { keys }; },
    /** Undo either of those, for an hour. Keys come back too, without ever leaving the engine. */
    'POST /api/bring-back': (c) => { const back = store.bringBack(list(object(c.body).keys, 500).map(String)); if (!back.length) throw new Problem('It’s too late to bring this back. Search for it again.', 410); return Promise.all(back.map(home.look)); },

    /** Look for lights that need a hand before they can be added. */
    'POST /api/scan': async (c): Promise<Found[]> => {
      switch (object(c.body).driver) {
        case 'tuya': return (await listen(system)).map((d) => ({ driver: 'tuya', ...d, saved: !!store.device(`tuya:${d.id}`)?.tuya }));
        case 'hue': return (await findBridges(system)).map((ip) => ({ driver: 'hue', ip, saved: store.data.hueBridges.some((b) => b.ip === ip) }));
        default: throw new Problem('Choose Tuya or Hue');
      }
    },
    'POST /api/tuya': async (c) => {
      // a light that is saved already can be corrected: what is left empty stays as it was
      const b = object(c.body), id = words(b.id, 60), old = store.device(`tuya:${id}`), key = (typeof b.key === 'string' ? b.key.trim() : '') || (old?.tuya?.key ?? ''), kind: Kind = b.kind === 'plug' ? 'plug' : 'bulb', version = ['3.3', '3.4', '3.5'].includes(String(b.version)) ? String(b.version) : old?.tuya?.version ?? '3.3', name = words(b.name);
      if (!/^\w{8,60}$/.test(id)) throw new Problem('The device ID is about 20 letters and numbers'); if (key.length !== 16) throw new Problem('The local key is exactly 16 characters'); if (!isPrivate(b.ip)) throw new Problem('The address looks like 192.168.1.20');
      if (old && (await home.look(old)).online) await new Promise((r) => setTimeout(r, 550)); // an answer to the old key must not pass for one to the new
      const [d] = store.add([{ driver: 'tuya', id, ip: b.ip as string, kind, tuya: { key, version } }]); if (name) store.update(d!.key, { name }); return home.look(d!);
    },
    'POST /api/hue': async (c) => {
      const bridge = await pair(system, String(object(c.body).ip)), lights = await lightsOf(system, bridge);
      store.put({ hueBridges: [...store.data.hueBridges.filter((b) => b.id !== bridge.id && b.ip !== bridge.ip), bridge] }); return Promise.all(store.add(lights).map(home.look));
    },

    'GET /api/automation': auto.overview,
    'POST /api/favourites': (c) => auto.favourites.add(c.body),
    /** The order they are shown in. Ones that aren't named keep their place at the end. */
    'PUT /api/favourites': (c) => { const ids = list(object(c.body).ids, 200), at = (f: Favourite) => (ids.includes(f.id) ? ids.indexOf(f.id) : ids.length); store.put({ favourites: [...auto.favourites.all()].sort((a, b) => at(a) - at(b)) }); },
    /** Exactly these lights, exactly like this: takes back "save the lights as they are now". */
    'PUT /api/favourites/:id': (c) => {
      const f = auto.favourites.get(c.params.id!), given = Object.entries(object(object(c.body).states)).slice(0, 200).map(([key, p]) => [key, checkParams(p)] as const); if (!given.length) throw new Problem('A look needs at least one light');
      const now = { ...f, states: Object.fromEntries(given) }; store.put({ favourites: auto.favourites.all().map((x) => (x.id === f.id ? now : x)) }); return now;
    },
    'PATCH /api/favourites/:id': (c) => auto.favourites.edit(c.params.id!, c.body),
    'DELETE /api/favourites/:id': (c) => auto.favourites.remove(c.params.id!),
    'POST /api/favourites/:id/apply': async (c) => { const id = c.params.id!, keys = auto.favourites.changes(id).map(([d]) => d.key), list = await auto.applyFavourite(id); return { ...some(list), silent: keys.filter((_, i) => !list[i]!.ok) }; },
    'POST /api/timers': (c) => auto.timers.add(c.body),
    'PUT /api/timers/:id': (c) => auto.timers.edit(c.params.id!, c.body),
    'PATCH /api/timers/:id': (c) => { const b = object(c.body); return b.clearMissed === true ? auto.timers.clearMissed(c.params.id!) : typeof b.skip === 'boolean' ? auto.timers.skip(c.params.id!, b.skip) : auto.timers.enable(c.params.id!, b.enabled === true); },
    'DELETE /api/timers/:id': (c) => auto.timers.remove(c.params.id!),
    'POST /api/timers/:id/try': (c) => auto.timers.tryNow(c.params.id!),
    'POST /api/fades': (c) => { const b = object(c.body); return auto.fades.start(String(b.key), { kind: 'sleep', minutes: whole(b.minutes, 'Minutes', 1, 120) }); },
    'DELETE /api/fades/:key': (c) => auto.fades.stop(c.params.key!),
    'PUT /api/daynight': (c) => auto.day.set(c.body),
    'PUT /api/holiday': (c) => auto.away.set(c.body),
    'PUT /api/place': (c) => ({ place: auto.timers.setPlace(c.body) }),
    'POST /api/my-scenes': (c) => auto.scenes.save(c.body),
    'PUT /api/my-scenes/:id': (c) => auto.scenes.save(c.body, c.params.id),
    'DELETE /api/my-scenes/:id': (c) => auto.scenes.remove(c.params.id!),
    'POST /api/my-scenes/:id/play': (c) => auto.playScene(String(object(c.body).key), c.params.id!),

    'GET /api/backup': auto.backup.make,
    'POST /api/restore': (c) => auto.backup.restore(c.body),
    'PUT /api/wiz-key': (c) => { const key = words(object(c.body).key, 80).toLowerCase(); if (!/^[0-9a-f]{32}$/.test(key)) throw new Problem('The signing key is 32 characters: 0–9 and a–f'); store.put({ wizKey: key }); return info(); },
    'DELETE /api/wiz-key': () => { store.put({ wizKey: undefined }); return info(); },
    'PUT /api/home': (c) => { store.put({ homeName: words(object(c.body).name) }); return info(); },
    'POST /api/reset': () => store.reset(),
  };
}
