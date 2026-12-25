import type { Action, Automation, Daylight, Device, Favourite, Found, Holiday, Info, OwnScene, Place, Restored, Timer, When } from '@core/types';
import { call, refreshInfo } from './connection';
import { toParams } from './colour';
import { queries, refresh } from './home';
import { live } from './live';
import { complain, say } from './toast';

/* Everything on the Routines, Settings and Add pages. Deleting never asks "are you sure?": it can be undone. */
export type Wish = { name?: string; target: string; action: Action; when: When };
const wishOf = ({ name, target, action, when }: Timer): Wish => ({ name, target, action, when });

/** Do something, refresh, and say so. Resolves to undefined if it didn't work; the reason is on screen. */
async function act<T>(work: () => Promise<T>, text?: string | ((r: T) => string), undo?: (r: T) => Promise<unknown>): Promise<T | undefined> {
  try {
    const r = await work(); await refresh.automation();
    if (text) say(typeof text === 'function' ? text(r) : text, undo && (() => void act(() => undo(r))));
    return r;
  } catch (e) { complain(e instanceof Error ? e.message : 'That didn’t work'); return undefined; }
}
const timers = '/api/timers';
export const saveRoutine = (wish: Wish, old?: Timer) => (old
  ? act(() => call<Timer>('PUT', `${timers}/${old.id}`, wish), old.enabled ? 'Routine saved' : 'Routine saved and switched on', async () => { await call('PUT', `${timers}/${old.id}`, wishOf(old)); if (!old.enabled) await call('PATCH', `${timers}/${old.id}`, { enabled: false }); })
  : act(() => call<Timer>('POST', timers, wish), 'Routine added', (t) => call('DELETE', `${timers}/${t.id}`)));
export const deleteRoutine = (t: Timer) => act(() => call('DELETE', `${timers}/${t.id}`), 'Routine deleted', async () => { const back = await call<Timer>('POST', timers, { id: t.id, ...wishOf(t) }); if (!t.enabled) await call('PATCH', `${timers}/${back.id}`, { enabled: false }); else if (t.skipped) await call('PATCH', `${timers}/${back.id}`, { skip: true }); });
export const switchRoutine = (t: Timer, enabled: boolean) => act(() => call('PATCH', `${timers}/${t.id}`, { enabled }));
export const clearMissedRoutine = (t: Timer) => act(() => call('PATCH', `${timers}/${t.id}`, { clearMissed: true }));
export const skipNext = (t: Timer, skip: boolean) => act(() => call('PATCH', `${timers}/${t.id}`, { skip }), skip ? 'It will leave out the next time' : 'It will run next time as usual');
/** Do it now, to see what it does. Slow fades take a minute, so "done" would be a lie. Undo puts the lights back. Says whether it ran. */
export const tryRoutine = async (t: Timer) => {
  const lights = live.devices.filter((d) => d.online && !d.needsKey && (t.target === 'all' || t.target === d.key || t.target === `room:${d.room ?? ''}`)), was = lights.map((d) => [d.key, toParams(live.summary(d.key))] as const);
  const ran = await act(async () => { await call('POST', `${timers}/${t.id}/try`); return true; }, t.action.type === 'wake' ? 'Waking up in one minute instead of slowly. Watch it brighten.' : t.action.type === 'sleep' ? 'Fading out in one minute instead of slowly. Watch it dim.' : 'Done, so you can see what it does', async () => { await Promise.all(was.map(([key, p]) => call('POST', `/api/devices/${encodeURIComponent(key)}`, p))); await refresh.devices(); });
  void refresh.devices(); return !!ran;
};

export const saveDaylight = (d: Partial<Daylight>, prev?: Daylight) => act(() => call<Daylight>('PUT', '/api/daynight', d), 'Day and night saved', prev ? () => call('PUT', '/api/daynight', prev) : undefined);
export const setAway = (h: Partial<Holiday>) => act(() => call<Holiday>('PUT', '/api/holiday', h), h.on === undefined ? undefined : h.on ? 'Vacation mode is on. Your routines wait.' : 'Welcome home. Your routines are back.');
export const setPlace = (p: Place | null, old?: Place | null) => act(() => call('PUT', '/api/place', p ?? {}), p ? 'Location saved' : 'Location removed', old ? () => call('PUT', '/api/place', old) : undefined);
export const canLocate = () => isSecureContext && !!navigator.geolocation;
/** Ask where we are, and say whether that worked. */
export const findPlace = (old?: Place | null) => new Promise<boolean>((done) => {
  if (!canLocate()) { complain('A location can’t be shared here. You can type it instead.'); done(false); return; }
  navigator.geolocation.getCurrentPosition(async ({ coords }) => { done(!!await setPlace({ lat: coords.latitude, lon: coords.longitude }, old)); }, () => { complain('Your location wasn’t shared. You can type it instead.'); done(false); }, { timeout: 10_000 });
});
/** "28.6, 77.2", the way maps copy it, with or without degrees and N, S, E or W. */
export function placeOf(text: string): Place | undefined {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i.exec(text); if (!m) return undefined;
  const lat = Number(m[1]) * (/s/i.test(m[2] ?? '') ? -1 : 1), lon = Number(m[3]) * (/w/i.test(m[4] ?? '') ? -1 : 1); return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : undefined;
}

const looks = '/api/favourites';
export const renameLook = (f: Favourite, name: string) => act(() => call('PATCH', `${looks}/${f.id}`, { name }));
export const relightLook = (f: Favourite) => act(() => call('PATCH', `${looks}/${f.id}`, { current: true }), `${f.name} now looks like your lights do`, () => call('PUT', `${looks}/${f.id}`, { states: f.states }));
const order = (list: Favourite[]) => call('PUT', looks, { ids: list.map((f) => f.id) });
export const deleteLook = (f: Favourite, list: Favourite[]) => act(() => call('DELETE', `${looks}/${f.id}`), `${f.name} deleted`, async () => { const back = await call<Favourite>('POST', looks, { id: f.id, name: f.name, states: f.states }); await order(list.map((x) => (x.id === f.id ? back : x))); });
/** One place up: the first few are shown on the Lights page. */
export const raiseLook = (f: Favourite, list: Favourite[]) => act(() => { const i = list.indexOf(f), next = [...list]; next.splice(i, 1); next.splice(Math.max(0, i - 1), 0, f); return order(next); });
export const lowerLook = (f: Favourite, list: Favourite[]) => act(() => { const i = list.indexOf(f), next = [...list]; next.splice(i, 1); next.splice(Math.min(list.length - 1, i + 1), 0, f); return order(next); });
export const saveScene = (s: Omit<OwnScene, 'id'>, id?: string) => act(() => call<OwnScene>(id ? 'PUT' : 'POST', `/api/my-scenes${id ? `/${id}` : ''}`, s), `${s.name} saved`);
export const deleteScene = (s: OwnScene) => act(() => call('DELETE', `/api/my-scenes/${s.id}`), `${s.name} deleted`, () => call('POST', '/api/my-scenes', s));

export const blink = (d: Device) => act(() => call('POST', `/api/devices/${encodeURIComponent(d.key)}/blink`));
/** The engine keeps what was removed for a while, so a light's key never has to come here for this. */
const bringBack = async (keys: string[]) => { await call('POST', '/api/bring-back', { keys }); await refresh.devices(); };
export async function forgetLight(d: Device) { await act(() => call('DELETE', `/api/devices/${encodeURIComponent(d.key)}`), `${d.name} is removed`, () => bringBack([d.key])); await refresh.devices(); }
export async function forgetAll() { await act(() => call<{ keys: string[] }>('DELETE', '/api/devices'), 'All lights are removed', ({ keys }) => bringBack(keys)); await refresh.devices(); }
export async function setKey(key: string | null) { const i = await act(() => (key ? call<Info>('PUT', '/api/wiz-key', { key }) : call<Info>('DELETE', '/api/wiz-key')), key ? 'Signing key saved' : 'Signing key removed'); if (i) refreshInfo(i); return !!i; }
export async function nameHome(name: string) { const i = await act(() => call<Info>('PUT', '/api/home', { name })); if (i) refreshInfo(i); return !!i; }
export async function setAutostart(on: boolean) { const i = await act(() => call<Info>('PUT', '/api/autostart', { on }), on ? 'It will start with the computer' : 'It won’t start by itself'); if (i) refreshInfo(i); }
/** The key in whatever someone has: the key itself, or the whole file the WiZ app exports. */
export const keyIn = (text: string) => (/udp_signing_key\W{1,9}([0-9a-f]{32})(?![0-9a-f])/i.exec(text) ?? /^\W*([0-9a-f]{32})\W*$/i.exec(text))?.[1]?.toLowerCase();
/** The brightness and speed a scene starts with on this light. Null goes back to the light's own. */
export async function keepForScene(d: Device, sceneId: number, name: string, keep: { dimming: number; speed?: number } | null) { await act(() => call('PATCH', `/api/devices/${encodeURIComponent(d.key)}`, { sceneDefault: { sceneId, dimming: keep?.dimming ?? null, speed: keep?.speed } }), keep ? `${name} will start like this on ${d.name}` : `${name} is back to normal on ${d.name}`); await refresh.devices(); }
export const discover = async () => { const list = await act(() => call<Device[]>('POST', '/api/discover')); if (list) queries.setQueryData(['devices'], list); return list; };
export const scan = (driver: 'tuya' | 'hue') => act(() => call<Found[]>('POST', '/api/scan', { driver }));
/** Without a key or version, a light that is saved already keeps the ones it has. */
export const addTuya = async (d: { id: string; key: string; ip: string; version: string; kind: string; name: string }) => { const r = await act(() => call<Device>('POST', '/api/tuya', d)); await refresh.devices(); return r; };
/** Not through `act`: until the button is pressed, "no" is the normal answer. */
export const pairHue = (ip: string) => call<Device[]>('POST', '/api/hue', { ip });

/** Asks where to put it. */
export async function downloadBackup() {
  const b = await act(() => call('GET', '/api/backup')); if (!b) return;
  try { const [{ save }, { writeTextFile }] = await Promise.all([import('@tauri-apps/plugin-dialog'), import('@tauri-apps/plugin-fs')]), path = await save({ defaultPath: `bulbhouse-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'Bulbhouse backup', extensions: ['json'] }] }); if (path) { await writeTextFile(path, JSON.stringify(b, null, 2)); say('Backup saved'); } } catch (e) { complain(`The backup could not be saved: ${e instanceof Error ? e.message : String(e)}`); }
}
const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
/** What is in a backup, to show before it replaces anything. */
export type Backup = { data: unknown; saved: Date | null; inside: string };
export async function readBackup(file: File): Promise<Backup | undefined> {
  type Kept = Partial<Pick<Automation, 'timers' | 'favourites' | 'scenes' | 'daylight' | 'holiday'>> & { type?: string; version?: number; savedAt?: string; devices?: Record<string, { warmDim?: boolean; sceneDefaults?: object }> };
  let data: Kept | null = null; try { data = JSON.parse(await file.text()) as Kept; } catch { /* said below */ }
  if (!data || !/^(bulbhouse|wiz-control)-backup$/.test(String(data.type)) || data.version !== 1) { complain('This is not a Bulbhouse backup file'); return undefined; }
  const count = (x: unknown) => (Array.isArray(x) ? x.length : 0), saved = new Date(data.savedAt ?? NaN), names = Object.keys(data.devices ?? {}).length;
  const extra = [data.daylight && 'day/night', data.holiday && 'vacation hours', Object.values(data.devices ?? {}).some((d) => d?.warmDim || (d?.sceneDefaults && Object.keys(d.sceneDefaults).length)) && 'warm dimming and scene defaults'].filter(Boolean).join(', ');
  return { data, saved: Number.isNaN(saved.getTime()) ? null : saved, inside: `${many(count(data.timers), 'routine')}, ${many(count(data.favourites), 'look')}, ${many(count(data.scenes), 'scene')}${names ? ` and the names of ${many(names, 'light')}` : ''}${extra ? `, plus ${extra}` : ''}` };
}
function reasonsText(r: Restored) {
  const rs = r.leftReasons; if (!rs) return '';
  const parts = [rs.noPlace && `${rs.noPlace} ${rs.noPlace === 1 ? 'needs' : 'need'} your location`, rs.noLight && `${rs.noLight} matched no saved light`, rs.passed && `${rs.passed} already passed`].filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
}
export async function restoreBackup({ data }: Backup) {
  const before = await act(() => call('GET', '/api/backup')); if (!before) return;
  const skippedIds = live.automation.timers.filter((t) => t.skipped).map((t) => t.id);
  await act(() => call<Restored>('POST', '/api/restore', data), (r) => `Brought back ${many(r.timers, 'routine')}, ${many(r.favourites, 'look')} and ${many(r.scenes, 'scene')}${r.left ? `. ${r.left} no longer fit${reasonsText(r)} and were left out` : ''}`, async () => { await call('POST', '/api/restore', before); for (const id of skippedIds) await call('PATCH', `${timers}/${id}`, { skip: true }).catch(() => {}); await refresh.devices(); }); await refresh.devices();
}
export const startOver = async () => { await act(() => call('POST', '/api/reset'), 'Everything is cleared'); refreshInfo(await call<Info>('GET', '/api/ping')); await refresh.all(); };
