import type { Device } from '@core/types';
import { useEffect, useState } from 'react';
import { fadeRoom, renameRoom, tellRoom } from '~/lib/actions';
import { COLOURS_TO_TAP, css, fromHex, kelvin, lift, WHITES_TO_TAP } from '~/lib/colour';
import { Segments } from './bits';

const FADE_OPTIONS = [5, 15, 30, 45, 60, 90];
/** What can be done with all lights of a room together. */
export function RoomPanel({ name, shown, lights, done }: { name: string; shown: string; lights: Device[]; done: () => void }) {
  const there = lights.filter((l) => l.online && !l.needsKey), white = there.some((l) => l.tunableWhite !== false && l.kind !== 'plug'), colour = there.some((l) => l.color !== false && l.kind !== 'plug'), dims = there.filter((l) => l.dimmable !== false), fading = dims.filter((l) => l.fade?.kind === 'sleep'), [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(t); }, []);
  const left = Math.max(0, ...fading.map((l) => Math.ceil((l.fade!.end - now) / 60e3))), total = fading[0]?.fade ? Math.round((fading[0].fade.end - fading[0].fade.start) / 60e3) : 0;
  return (
    <div className="mb-3 mt-1 flex flex-col gap-4 rounded-2xl bg-panel p-4">
      {white && <div role="group" aria-label={`Whites, ${shown}`} className="grid grid-cols-3 gap-2 wide:flex">{WHITES_TO_TAP.map(([word, k]) => <button key={k} type="button" className="fill justify-center px-2! wide:flex-1" style={{ '--lamp': css(kelvin(k)) } as Record<string, string>} onClick={() => void tellRoom(name, { temp: k }, `${shown}: ${word}`)}>{word}</button>)}</div>}
      {colour && <div role="group" aria-label={`Colours, ${shown}`} className="grid grid-cols-5 gap-2 wide:grid-cols-10">{COLOURS_TO_TAP.map(([word, code]) => <button key={code} type="button" title={word} aria-label={word} className="h-11 rounded-xl transition-transform duration-200 ease-settle hover:scale-105" style={{ background: css(lift(fromHex(code))) }} onClick={() => { const [r, g, b] = fromHex(code); void tellRoom(name, { r, g, b, c: 0, w: 0 }, `${shown}: ${word}`); }} />)}</div>}
      {dims.length > 0 && (fading.length && !FADE_OPTIONS.includes(total)
        ? <div className="flex items-center justify-between gap-3"><span>Fading out, {left} min left<small className="block text-sm text-muted">Started as a {total}-minute fade</small></span><button type="button" className="fill" onClick={() => void fadeRoom(name, 0)}>Stop</button></div>
        : <div className="flex flex-col gap-1.5"><span>{fading.length ? `Fading out, ${left} min left` : 'Fade the room out'}<small className="ml-2 text-sm text-muted">{fading.length ? '' : 'minutes until it is off'}</small></span><Segments label={`Fade out, ${shown}`} value={fading.length ? total : 0} options={[{ value: 0, label: fading.length ? 'Stop' : 'No' }, ...FADE_OPTIONS.map((m) => ({ value: m, label: <>{m}<span className="sr-only"> minutes</span></> }))]} onChange={(m) => { if (m || fading.length) void fadeRoom(name, m); }} /></div>)}
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); const to = String(new FormData(e.currentTarget).get('room')).trim(); if (to && to !== name) void renameRoom(name, to); done(); }}><label className="min-w-0 flex-1 text-sm text-muted">Name of the room<input name="room" required maxLength={40} autoComplete="off" defaultValue={name} placeholder="Living room" className="field mt-1" /></label><button type="submit" className="fill solid">Save</button></form>
    </div>
  );
}
