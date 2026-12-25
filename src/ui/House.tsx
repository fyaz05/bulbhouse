import { useRef, useState } from 'react';
import { dimRoom, keepPlan, lookAgain, plan, room as switchRoom } from '~/lib/actions';
import { css } from '~/lib/colour';
import { planHouse, WALL, type Window } from '~/lib/houseplan';
import { live, useLook, useShape, type Shape } from '~/lib/live';
import type { Device } from '@core/types';

const glow = (b: number, on: boolean) => (on ? 0.42 + 0.58 * (b / 100) : 0);

function Pane({ light }: { light: string }) {
  const ref = useLook<HTMLElement>(light, (el, l) => { el.style.backgroundColor = css(l.rgb); el.style.opacity = String(glow(l.b, l.on)); });
  return <span className="pane"><i ref={ref} /></span>;
}
/** Light falling out of a ground-floor window onto the grass. */
function Cast({ light, x, w, y, lean }: { light: string; x: number; w: number; y: number; lean: number }) {
  const ref = useLook<SVGPathElement>(light, (el, l) => { el.style.fill = css(l.rgb); el.style.opacity = String(l.on ? 0.1 + 0.3 * (l.b / 100) : 0); });
  return <path ref={ref} className="cast" d={`M${x + 4} ${y}h${w - 4}l${-6 + lean} 38H${x - 14 + lean}z`} />;
}

function RoomWindow({ at, lights, height, floors, hot, onHot }: { at: Window; lights: Device[]; height: number; floors: number; hot: boolean; onHot: (name: string | null) => void }) {
  const shape = useShape(), drag = useRef<{ y: number; start: number; moved: boolean; dim: ReturnType<typeof dimRoom> | null } | null>(null), [level, setLevel] = useState<number | null>(null);
  const gone = lights.every((l) => !l.online), any = lights.some((l) => shape.on[l.key]), name = at.name || 'Other lights', reach = lights.filter((l) => l.online && !l.needsKey).map((l) => l.key), dimKeys = lights.filter((l) => l.online && !l.needsKey && l.dimmable !== false).map((l) => l.key), canDim = dimKeys.length > 0;
  const average = () => { const pool = canDim ? lights.filter((l) => l.dimmable !== false) : lights; const on = pool.map((l) => live.get(l.key)).filter((l) => l.on); return on.length ? Math.round(on.reduce((n, l) => n + l.b, 0) / on.length) : 0; };
  const flip = () => { if (gone) void lookAgain(lights[0]); else if (shape.peek) { plan(reach, any ? 0 : 60); void keepPlan(name.toLowerCase()); } else void switchRoom(at.name, !any); };
  const nudge = (d: number) => { if (gone || !canDim) return; if (shape.peek) { plan(dimKeys, Math.max(0, Math.min(100, average() + d))); void keepPlan(name.toLowerCase()); } else { const r = dimRoom(at.name); r.by(d); r.done(); } };
  const end = () => { const g = drag.current; drag.current = null; setLevel(null); if (!g) return; if (!g.moved) flip(); else if (g.dim) g.dim.done(); else if (canDim) void keepPlan(name.toLowerCase()); };
  return (
    <>
      <button
        type="button" className={`window ${canDim ? '' : 'cursor-pointer!'}`} data-hot={hot || undefined} data-gone={gone || undefined}
        title={name}
        aria-label={`${name}, ${gone ? 'not answering. Press to look again' : `${any ? 'on' : 'off'}. Press to switch${canDim ? ', up and down arrows to dim' : ''}`}`}
        style={{ left: `${at.x / 6.4}%`, top: `${(at.y / height) * 100}%`, width: `${at.w / 6.4}%`, height: `${(at.h / height) * 100}%` }}
        onPointerEnter={() => onHot(at.name)} onPointerLeave={() => onHot(null)}
        onPointerDown={(e) => { if (e.button) return; drag.current = { y: e.clientY, start: average(), moved: false, dim: null }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          const g = drag.current; if (!g || gone) return; const d = (g.y - e.clientY) / 1.6;
          if (!g.moved) { if (Math.abs(d) < 4) return; g.moved = true; if (canDim && !shape.peek) g.dim = dimRoom(at.name); }
          if (!canDim) return;
          if (g.dim) g.dim.by(d); else plan(dimKeys, Math.max(0, Math.min(100, Math.round(g.start + d))));
          setLevel(average());
        }}
        onPointerUp={end} onPointerCancel={() => { drag.current = null; setLevel(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) flip(); } const d = { ArrowUp: 5, ArrowDown: -5 }[e.key]; if (d && canDim) { e.preventDefault(); nudge(d); } }}
      >
        {lights.map((l) => <Pane key={l.key} light={l.key} />)}
      </button>
      <span aria-hidden="true" className={`pointer-events-none absolute truncate leading-tight ${floors >= 4 ? 'text-[11px] wide:text-[12px]' : 'text-[13px] wide:text-[15px]'} ${hot ? 'text-ink' : 'text-muted'}`} style={{ left: `${at.x / 6.4}%`, top: `calc(${((at.y + at.h) / height) * 100}% + clamp(3px, 1%, 9px))`, maxWidth: `${at.label / 6.4}%` }}>{name}{level === null ? '' : ` ${level}%`}</span>
    </>
  );
}

/** A house nobody has connected yet: just a picture, lit or dark. */
const PICTURE = [{ name: 'a', panes: 3 }, { name: 'b', panes: 2 }, { name: 'c', panes: 1 }], PANES = ['#d99e64', '#b8a48e', '#4b72cc', '#9a683b', 'var(--color-pane)', 'var(--color-pane)'];

export function House({ devices, hot, onHot, picture }: { devices: Device[]; hot?: string | null; onHot?: (name: string | null) => void; picture?: 'lit' | 'dark' }) {
  const names = roomsOf(devices), { windows, height, hidden } = planHouse(picture ? PICTURE : names.map((name) => ({ name, panes: devices.filter((d) => (d.room ?? '') === name).length }))), low = Math.max(...windows.map((w) => w.y)), floors = new Set(windows.map((w) => w.y)).size;
  const { left, right, side } = WALL;
  return (
    <div className="relative w-full" style={{ aspectRatio: `640 / ${height}` }}>
      <svg viewBox={`0 0 640 ${height}`} aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
        <path d="M470 26h46v96h-46z" fill="var(--color-chimney)" />
        <path d={`M${left} ${height}V174h${right - left}v${height - 174}z`} fill="var(--color-wall)" /><path d={`M${right} ${height}V174h${side - right}v${height - 174}z`} fill="var(--color-side)" />
        <path d="M20 178 236 34h252l132 144z" fill="var(--color-roof)" /><path d="M488 34 620 178H452L236 34z" fill="var(--color-roof2)" />
        <path d={`M492 ${height - 140}h64v140h-64z`} fill="var(--color-door)" /><circle cx="546" cy={height - 68} r="3.5" fill="#a9c0b3" /><path d={`M484 ${height - 146}h80v8h-80z`} fill="var(--color-roof)" />
        {picture && windows.map((w, k) => <g key={w.name}><path d={`M${w.x} ${w.y}h${w.w}v${w.h}h${-w.w}z`} fill="var(--color-frame)" />{Array.from({ length: w.panes }, (_, i) => { const each = (w.w - 7) / w.panes; return <path key={i} d={`M${w.x + 5 + i * each} ${w.y + 5}h${each - 3}v${w.h - 10}h${3 - each}z`} fill={picture === 'lit' ? PANES[k * 3 - (k === 2 ? 1 : 0) + i] : 'var(--color-pane)'} />; })}</g>)}
        {!picture && windows.filter((w) => w.y === low).flatMap((w) => { const ls = devices.filter((d) => (d.room ?? '') === w.name), each = w.w / ls.length; return ls.map((l, i) => <Cast key={l.key} light={l.key} x={w.x + i * each} w={each} y={height} lean={(w.x + (i + 0.5) * each - 245) * 0.28} />); })}
      </svg>
      {picture ? null : windows.map((w) => <RoomWindow key={w.name} at={w} height={height} floors={floors} lights={devices.filter((d) => (d.room ?? '') === w.name)} hot={hot === w.name} onHot={onHot ?? (() => {})} />)}
      {!picture && hidden > 0 && <p className="pointer-events-none absolute -top-2 right-0 rounded-lg bg-panel px-2 py-0.5 text-xs text-muted">+{hidden} more {hidden === 1 ? 'room' : 'rooms'} in the list</p>}
    </div>
  );
}
/** Rooms in the order people named them, with lights that have no room last. */
export const roomsOf = (devices: Device[]) => { const all = [...new Set(devices.map((d) => d.room ?? ''))]; return [...all.filter(Boolean).sort((a, b) => devices.filter((d) => d.room === b).length - devices.filter((d) => d.room === a).length || a.localeCompare(b)), ...all.filter((r) => !r)]; };
export const isLit = (shape: Shape, lights: Device[]) => lights.some((l) => shape.on[l.key]);
