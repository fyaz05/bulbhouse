import { Link } from '@tanstack/react-router';
import { ChevronDown, Plug } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { dim, hold, keepPlan, letGo, lookAgain, plan, power } from '~/lib/actions';
import { css, doing } from '~/lib/colour';
import { live, useLook, useShape } from '~/lib/live';
import type { Device, Scene } from '@core/types';
import { Toggle, Unfold } from './bits';
import { LightDetails } from './LightDetails';

/** Paints a strip straight from the live engine, so a drag never waits for React. */
function Strip({ light, peek, scenes }: { light: Device; peek: boolean; scenes: Scene[] }) {
  const min = light.limits?.minDimming ?? 1;
  const ref = useLook<HTMLDivElement>(light.key, (el, l) => {
    el.style.setProperty('--v', String(l.b)); el.style.setProperty('--lamp', css(l.rgb));
    el.toggleAttribute('data-off', !l.on); el.toggleAttribute('data-high', l.on && l.b > 84 && l.b < 100);
    const level = !l.on ? 'Off' : light.dimmable === false ? 'On' : `${l.b}%`; for (const n of el.querySelectorAll('.level')) n.textContent = level;
    // plain white needs no words; anything else says what it is
    const s = live.summary(light.key), what = !l.on || live.at !== null ? '' : light.fade ? (light.fade.kind === 'wake' ? 'Waking' : 'Fading out') : s?.mode === 'color' || s?.mode === 'scene' ? doing(s, light, scenes) : ''; for (const n of el.querySelectorAll('.what')) n.textContent = what;
    const input = el.querySelector('input'); if (input) { if (Number(input.value) !== l.b) input.value = String(l.b); input.setAttribute('aria-valuetext', what ? `${level}, ${what}` : level); }
  });
  const moving = useRef(false), inputs = useRef(0), stickTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), stick = (on: boolean) => { clearTimeout(stickTimer.current); stickTimer.current = undefined; ref.current?.toggleAttribute('data-moving', on); };
  useEffect(() => () => clearTimeout(stickTimer.current), []);
  const keep = () => { moving.current = false; inputs.current = 0; stick(false); letGo(light.key); if (live.at !== null) void keepPlan(light.name); };
  /** Dragging stops at the light's dimmest, and only the far left is off. An arrow key has no far left: there, one step below the dimmest is. */
  const move = (b: number) => { if (moving.current && ++inputs.current > 1) stick(true); const was = live.get(light.key), to = b > 0 && b < min ? (!moving.current && was.on && was.b <= min ? 0 : min) : b; if (peek) plan([light.key], to); else dim(light.key, to); };
  const words = <><span className="name leading-tight">{light.kind === 'plug' && <Plug size={17} aria-hidden="true" className="mr-2 inline-block align-[-2px]" />}{light.name}<small className="what block truncate text-sm" /></span><span className="level" /></>;
  if (light.dimmable === false) return <div ref={ref} className="strip"><span className="lit-fill" aria-hidden="true" /><div className="words">{words}</div><div className="words lit" aria-hidden="true">{words}</div></div>;
  return (
    <div ref={ref} className="strip covered">
      <span className="lit-fill" aria-hidden="true" /><span className="grip" aria-hidden="true" /><div className="words" aria-hidden="true">{words}</div><div className="words lit" aria-hidden="true">{words}</div>
      <input
        type="range" min={0} max={100} defaultValue={live.get(light.key).b} className="cover" aria-label={`Brightness, ${light.name}`}
        onInput={(e) => move(Number(e.currentTarget.value))}
        // a first press should glide there; only the drag that follows sticks to the finger
        onPointerDown={() => { hold(light.key); moving.current = true; inputs.current = 0; clearTimeout(stickTimer.current); stickTimer.current = setTimeout(() => { if (moving.current) stick(true); }, 180); }}
        onPointerUp={keep} onPointerCancel={keep} onBlur={() => { moving.current = false; inputs.current = 0; stick(false); letGo(light.key); }} onKeyUp={() => { if (live.at !== null) void keepPlan(light.name); }}
      />
    </div>
  );
}

function Gone({ light, peek }: { light: Device; peek: boolean }) {
  const [looking, setLooking] = useState(false);
  return (
    <div className="flex min-h-[58px] items-center gap-3 rounded-xl py-1.5 pl-4.5 pr-1.5 inset-ring-2 inset-ring-track">
      <span className="min-w-0 flex-1 text-[17px] leading-tight">{light.name}<small className="block text-sm text-muted">{looking ? 'Checking your Wi-Fi…' : peek ? 'Offline now — unavailable to plan' : (light.offline ?? 'Not answering. Is it switched on at the wall?')}</small></span>
      {!peek && (light.needsKey ? <Link to="/add" search={{ light: light.key } as never} className="fill">Add its key</Link> : <button type="button" className="fill" disabled={looking} onClick={async () => { setLooking(true); await lookAgain(light); setLooking(false); }}>{looking ? 'Looking…' : 'Look again'}</button>)}
    </div>
  );
}

export function LightRow({ light, scenes, open, onOpen, onHot }: { light: Device; scenes: Scene[]; open: boolean; onOpen: () => void; onHot: (room: string | null) => void }) {
  const { peek, on } = useShape(), lit = !!on[light.key], row = useRef<HTMLDivElement>(null);
  if (!light.online) return <Gone light={light} peek={peek} />;
  const flip = () => { if (peek) { plan([light.key], lit ? 0 : 60); void keepPlan(light.name); } else power(light, !lit); };
  const detailsLabel = light.tunableWhite !== false || light.color !== false || light.effects !== false ? 'Colour and options' : 'Options';
  const toggleOpen = () => {
    onOpen(); const page = document.getElementById('page');
    // in a narrow window the panel would open below the fold: bring the whole light into view
    if (!open && innerWidth >= 900) setTimeout(() => { const r = row.current?.getBoundingClientRect(), ground = document.querySelector('section[aria-label="The hours ahead"]')?.getBoundingClientRect().top ?? innerHeight; if (r && r.bottom > ground - 12) page?.scrollBy({ top: Math.min(r.bottom - ground + 12, r.top - page.getBoundingClientRect().top - 90), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, 360);
    if (!open && innerWidth < 900) setTimeout(() => { const y = row.current?.getBoundingClientRect().top; if (y !== undefined) page?.scrollBy({ top: y - page.getBoundingClientRect().top - 78, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, 40);
  };
  return (
    <div ref={row} onPointerEnter={() => onHot(light.room ?? '')} onPointerLeave={() => onHot(null)} className={`rounded-2xl transition-colors duration-200 ${open ? '-mx-2.5 bg-panel p-2.5' : ''}`}>
      <div className="flex items-center gap-1.5 wide:gap-2.5">
        <Strip light={light} peek={peek} scenes={scenes} />
        <Toggle on={lit} label={`Power, ${light.name}`} onChange={flip} />
        {!peek && <button type="button" onClick={toggleOpen} aria-expanded={open} aria-label={`${detailsLabel}, ${light.name}`} title={detailsLabel} className="grid size-11 flex-none place-items-center rounded-xl text-muted transition-colors hover:bg-raised hover:text-ink aria-expanded:text-ink"><ChevronDown size={20} className={`transition-transform duration-300 ease-settle ${open ? 'rotate-180' : ''}`} /></button>}
      </div>
      <Unfold open={open}><LightDetails light={light} /></Unfold>
    </div>
  );
}
