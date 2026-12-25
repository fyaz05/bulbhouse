import type { Device, OwnScene, Params, Scene, Summary, SwitchLook, WallSwitch } from '@core/types';
import { Tabs } from '@base-ui/react/tabs';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { likeThis, edit, forgetScene, hold, letGo, playScene, set, sleepAfter, tint, tinting } from '~/lib/actions';
import { call } from '~/lib/connection';
import { COLOURS_TO_TAP, css, doing, exactOf, fromHex, hue, HUE_BAR, hueOf, kelvin, lift, mix, nameOfColour, nameOfWhite, readCode, sceneColours, toHex, WARMTH, WHITES_TO_TAP, type Exact } from '~/lib/colour';
import { useHome } from '~/lib/home';
import { live, useLook } from '~/lib/live';
import { keepForScene } from '~/lib/manage';
import { recent, useRecent } from '~/lib/recent';
import { say } from '~/lib/toast';
import { brandOf, whereabouts } from '~/lib/words';
import { Segments, Swatch, Toggle, Unfold } from './bits';
import { SceneMaker } from './SceneMaker';

/** One fact about a light. Renders only when that fact changes, so not for every step of a drag. */
const useFact = <T extends string | number | boolean | undefined>(key: string, pick: (s: Summary | null) => T) => useSyncExternalStore((f) => live.onLight(key, f), () => pick(live.summary(key)));

type Picking = { light: Device; label: string; background: string | (() => string); min: number; max: number; step: number; read: () => number | null; write: (v: number) => Params; /** What it is set to now, in words. */ words: () => string; heading?: boolean; keep?: () => void };
/** A wide bar you slide to choose warmth or colour. Paints itself, like the brightness strip. */
function Picker({ light, label, background, min, max, step, read, write, words, heading, keep }: Picking) {
  const moved = useRef(false), id = tinting(light.key), ref = useLook<HTMLDivElement>(light.key, (el) => {
    const v = read(), input = el.querySelector('input')!, pin = el.querySelector<HTMLElement>('.pin')!, text = v === null ? '' : words(), shown = el.querySelector('.value');
    pin.style.opacity = v === null ? '0' : '1'; input.setAttribute('aria-valuetext', text || 'Not used now'); if (shown) shown.textContent = text;
    if (typeof background === 'function') el.querySelector<HTMLElement>('.covered')!.style.background = background();
    if (v !== null) { pin.style.left = `${2 + ((Math.min(max, Math.max(min, v)) - min) / (max - min)) * 96}%`; if (Number(input.value) !== v) input.value = String(v); }
  });
  const end = () => { if (moved.current) { moved.current = false; keep?.(); } };
  return (
    <div ref={ref} className="min-w-0">
      {heading && <h3 className="flex justify-between text-sm text-muted">{label}<span className="value tabular-nums text-ink" /></h3>}
      <div className="covered relative mt-2 h-11 rounded-xl" style={typeof background === 'string' ? { background } : undefined}>
        <span className="pin absolute inset-y-[5px] -ml-0.5 w-1 rounded-xs bg-deep" />
        <input
          type="range" min={min} max={max} step={step} defaultValue={read() ?? min} aria-label={`${label}, ${light.name}`} className="cover"
          onInput={(e) => { moved.current = true; tint(light.key, write(Number(e.currentTarget.value)), () => (heading ? `${label.replace('Add ', '').toLowerCase()} ${words()}` : words())); }}
          onPointerDown={() => hold(id)} onPointerUp={() => { letGo(id); end(); }} onPointerCancel={() => { letGo(id); end(); }} onKeyUp={end} onBlur={() => { letGo(id); end(); }}
        />
      </div>
    </div>
  );
}
/** Something a light does by itself, and its control. */
const Option = ({ title, text, stack, children }: { title: string; text: string; stack?: boolean; children: ReactNode }) => <div className={`mt-3 flex items-center justify-between gap-x-3 gap-y-1.5 ${stack ? 'max-wide:flex-col max-wide:items-stretch' : ''}`}><span>{title}<small className="block text-sm text-muted">{text}</small></span>{children}</div>;

function Whites({ light }: { light: Device }) {
  const { tempMin: min, tempMax: max } = light.limits ?? { tempMin: 2200, tempMax: 6500 }, isOn = useFact(light.key, (s) => !!s?.on), near = useFact(light.key, (s) => (s?.on && s.mode === 'white' ? WHITES_TO_TAP.find(([, k]) => Math.abs(k - (s.temp ?? 2700)) <= 25)?.[1] : undefined));
  const temp = () => { const s = live.summary(light.key); return s?.mode === 'white' ? (s.temp ?? 2700) : null; };
  return (
    <>
      {!isOn && <p className="mt-2 text-sm text-muted">This light is off. Choosing a white switches it on.</p>}
      <Picker light={light} label="Warmth" background={WARMTH} min={min} max={max} step={50} read={temp} write={(t) => ({ temp: t })} words={() => { const t = temp() ?? 2700; return `${nameOfWhite(t)}, ${t} K`; }} />
      <div role="group" aria-label="Whites" className="mt-2 grid grid-cols-3 gap-2 wide:flex">{WHITES_TO_TAP.filter(([, k]) => k >= min && k <= max).map(([name, k]) => <button key={k} type="button" className="fill justify-center px-2! wide:flex-1" style={{ '--lamp': css(kelvin(k)) } as Record<string, string>} aria-pressed={near === k} onClick={() => set(light.key, { temp: k }, `${light.name}: ${name}, ${k} K`)}>{name}</button>)}</div>
      {light.dimmable !== false && <Option title="Warm dimming" text="Whites turn warmer as you dim them"><Toggle on={!!light.warmDim} label={`Warm dimming, ${light.name}`} onChange={(warmDim) => void edit(light, { warmDim })} /></Option>}
    </>
  );
}

/** The scene that is on: how it usually starts, and how you like it. */
function SceneOn({ light, scene }: { light: Device; scene: Scene }) {
  const kept = light.sceneDefaults?.[scene.id], factory = { dimming: light.limits?.defaultDimming ?? 100, ...(scene.dynamic ? { speed: 100 } : {}) }, usual = { ...factory, ...(kept ? { dimming: kept.dimming, ...(scene.dynamic ? { speed: kept.speed ?? 100 } : {}) } : {}) };
  const same = useFact(light.key, (s) => (s?.brightness ?? 100) === usual.dimming && (!scene.dynamic || (s?.speed ?? 100) === usual.speed)), speed = () => live.summary(light.key)?.speed ?? 100;
  const keep = () => { const s = live.summary(light.key); void keepForScene(light, scene.id, scene.name, { dimming: s?.brightness ?? 100, ...(scene.dynamic ? { speed: s?.speed ?? 100 } : {}) }); };
  return (
    <div className="pt-3">
      {scene.dynamic && <Picker light={light} label="Speed" heading background="linear-gradient(90deg, var(--color-line), #ffb874)" min={10} max={200} step={5} read={speed} write={(v) => ({ sceneId: scene.id, speed: v })} words={() => `${speed()}%`} />}
      <p className="mt-2 text-sm text-muted">{kept ? `You like ${scene.name} at` : `${scene.name} usually starts at`} {usual.dimming}% brightness{scene.dynamic && (usual.speed === 100 ? ', normal speed' : `, ${usual.speed}% speed`)}</p>
      {(!same || kept) && <div className="mt-2 flex flex-wrap gap-2">
        {!same && <><button type="button" className="fill" aria-label={`Reset ${scene.name}`} onClick={() => set(light.key, { sceneId: scene.id, ...usual }, `${light.name}: ${scene.name}, as ${kept ? 'you like it' : 'usual'}`)}>Reset</button><button type="button" className="fill" onClick={keep}>Always start like this</button></>}
        {kept && <button type="button" className="fill" onClick={() => void forgetScene(light, scene.id, scene.name, factory)}>Forget how I like it</button>}
      </div>}
    </div>
  );
}
/** The name of a list of what was chosen lately, and a way to empty it. */
const RecentTitle = ({ what, onClear }: { what: string; onClear: () => void }) => <div className="flex items-center justify-between"><h3 className="text-sm text-muted">Recent</h3><button type="button" className="underline-grow min-w-11 justify-end text-sm" aria-label={`Clear recent ${what}`} onClick={onClear}>Clear</button></div>;
function Scenes({ light }: { light: Device }) {
  const { scenes, automation } = useHome(), usual = light.limits?.defaultDimming ?? 100, [last, setLast] = useState(() => recent.scenes(light.key)); // as it was when the tab opened: buttons don't move under a finger
  const isOn = useFact(light.key, (s) => !!s?.on), now = useFact(light.key, (s) => (s?.on && s.mode === 'scene' ? s.sceneId : undefined)), coloured = useFact(light.key, (s) => !!s?.on && s.mode === 'color'), playing = coloured ? light.play?.id : undefined, on = scenes.find((s) => s.id === now);
  const pick = (s: Scene) => {
    const mine = light.sceneDefaults?.[s.id], old = now ? light.sceneDefaults?.[now] : undefined, level = mine?.dimming ?? (old && live.summary(light.key)?.brightness === old.dimming ? usual : undefined);
    recent.scene(light.key, s.id); // a brightness kept for the scene being left doesn't follow along to the next one
    set(light.key, { sceneId: s.id, ...(level ? { dimming: level } : {}), ...(s.dynamic ? { speed: mine?.speed ?? 100 } : {}) }, `${light.name}: ${s.name}`);
  };
  const groups = [{ name: 'Recent', list: last.map((id) => scenes.find((s) => s.id === id)).filter((s) => !!s) }, { name: 'Steady', list: scenes.filter((s) => !s.dynamic) }, { name: 'Moving', list: scenes.filter((s) => s.dynamic) }];
  const own = (s: OwnScene) => <li key={s.id} className="flex gap-1"><button type="button" className="fill min-w-0 flex-1 px-2.5!" aria-pressed={playing === s.id} onClick={() => void playScene(light, s.id, s.name)}><Swatch colours={[0, 1, 2].map((i) => s.colours[i % s.colours.length]!)} /><span className="truncate">{s.name}</span></button><SceneMaker scene={s} light={light} /></li>;
  return (
    <div className="flex flex-col gap-4">
      {!isOn && <p className="pt-2 text-sm text-muted">This light is off. Choosing a scene switches it on.</p>}
      <Unfold open={!!on}>{on && <SceneOn key={on.id} light={light} scene={on} />}</Unfold>
      {groups.map((g) => g.list.length > 0 && <section key={g.name}>{g.name === 'Recent' ? <RecentTitle what="scenes" onClear={() => { const back = recent.clearScenes(light.key); setLast([]); say(`${light.name}: recent scenes cleared`, () => { back(); setLast(recent.scenes(light.key)); }); }} /> : <h3 className="mb-2 text-sm text-muted">{g.name}</h3>}<div className="grid grid-cols-2 gap-2 wide:grid-cols-3">{g.list.map((s) => <button key={s.id} type="button" className="fill px-2.5!" aria-pressed={now === s.id} onClick={() => pick(s)}><Swatch colours={sceneColours(s.id)} /><span className="truncate">{s.name}</span></button>)}</div></section>)}
      {light.color !== false && <section><h3 className="mb-2 text-sm text-muted">Yours</h3><ul className="grid gap-2 wide:grid-cols-2">{automation?.scenes.map(own)}<li className="*:w-full"><SceneMaker light={light} /></li></ul></section>}
    </div>
  );
}

/** A colour as people think of it: which one, and how strong. The bulb's own white can be mixed in. */
type Shade = { h: number; s: number; c: number; w: number };
const PLAIN: Shade = { h: 30, s: 1, c: 0, w: 0 };
/* A pale colour hardly has a hue any more, and white has none. Remember which one it was made from, so
   sliding the strength down and up again ends where it began. */
const made = new Map<string, { code: string; shade: Shade }>();
function shadeOf(key: string): Shade | null {
  const x = live.summary(key); if (x?.mode !== 'color') return null; const m = made.get(key), { r, g, b, c, w } = exactOf(x), max = Math.max(r, g, b);
  return m?.code === toHex(x) ? { ...m.shade, c, w } : { h: hueOf([r, g, b]), s: max ? 1 - Math.min(r, g, b) / max : 1, c, w };
}
function paint(key: string, shade: Shade): Params { const [r, g, b] = mix([255, 255, 255], hue(shade.h), shade.s), p = { r, g, b, c: shade.c, w: shade.w }; made.set(key, { code: toHex(p), shade }); return p; }
const show = (c: Exact) => css([c.r, c.g, c.b]);

/** For a colour from a paint tin or a website. */
function Code({ light }: { light: Device }) {
  const [wrong, setWrong] = useState(false), id = useId(), shown = useRef<string | null>(null), inputRef = useRef<HTMLInputElement>(null);
  const ref = useLook<HTMLDivElement>(light.key, (el) => { const s = live.summary(light.key), code = s?.mode === 'color' ? toHex(s) : ''; if (code === shown.current) return; shown.current = code; el.querySelector('input')!.value = code; setWrong(false); });
  const use = (text: string) => {
    const trimmed = text.trim();
    if (trimmed === '') { setWrong(false); if (inputRef.current) inputRef.current.value = shown.current ?? ''; return; }
    const code = readCode(trimmed); if (!code) { setWrong(true); return; } setWrong(false); if (inputRef.current) inputRef.current.value = code; if (code === shown.current) return;
    const [r, g, b] = fromHex(code), c = { r, g, b, c: 0, w: 0 }; recent.colour(c); set(light.key, c, `${light.name}: ${code}`);
  };
  return (
    <div ref={ref}><label className="text-sm text-muted">Colour code<input ref={inputRef} className="field mt-2" placeholder="#ff8800" spellCheck={false} autoComplete="off" aria-invalid={wrong || undefined} aria-describedby={wrong ? id : undefined} onKeyDown={(e) => { if (e.key === 'Enter') use(e.currentTarget.value); if (e.key === 'Escape') { setWrong(false); e.currentTarget.value = shown.current ?? ''; e.currentTarget.blur(); } }} onBlur={(e) => use(e.target.value)} /></label>
      {wrong && <p id={id} role="alert" className="mt-1.5 text-sm text-danger">Type six characters, 0 to 9 and a to f, like #ff8800.</p>}</div>
  );
}
function Colours({ light }: { light: Device }) {
  const { colours } = useRecent(), [exact, setExact] = useState(false), isOn = useFact(light.key, (s) => !!s?.on), currentExact = useFact(light.key, (s) => (s?.on && s.mode === 'color' ? `${toHex(s)} ${s.c ?? 0} ${s.w ?? 0}` : '')), shade = () => shadeOf(light.key) ?? PLAIN, name = () => { const s = live.summary(light.key); return s ? nameOfColour([s.r ?? 0, s.g ?? 0, s.b ?? 0]) : ''; };
  const tapped = useFact(light.key, (s) => (s?.on && s.mode === 'color' && !s.c && !s.w ? COLOURS_TO_TAP.find(([, c]) => c === toHex(s))?.[1] : undefined)), keep = () => { const s = live.summary(light.key); if (s?.mode === 'color') recent.slid(light.key, exactOf(s)); };
  const bar = (label: string, background: string | (() => string), max: number, get: (s: Shade) => number, put: (s: Shade, v: number) => Shade) => <Picker light={light} label={label} heading background={background} min={0} max={max} step={1} read={() => { const s = shadeOf(light.key); return s && get(s); }} write={(v) => paint(light.key, put(shade(), v))} words={() => `${Math.round((get(shade()) / max) * 100)}%`} keep={keep} />;
  const tile = 'h-11 rounded-xl transition-transform duration-200 ease-settle hover:scale-105 aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-ink';
  return (
    <>
      {!isOn && <p className="mt-2 text-sm text-muted">This light is off. Choosing a colour switches it on.</p>}
      <Picker light={light} label="Colour" background={HUE_BAR} min={0} max={359} step={1} read={() => shadeOf(light.key)?.h ?? null} write={(h) => paint(light.key, { ...shade(), h, s: shade().s || 1 })} words={name} keep={keep} />
      <div className="mt-3">{bar('Strength', () => `linear-gradient(90deg, #fff, ${css(lift(hue(shade().h)))})`, 100, (s) => Math.round(s.s * 100), (s, v) => ({ ...s, s: v / 100 }))}</div>
      <div role="group" aria-label="Colours" className="mt-4 grid grid-cols-5 gap-2 wide:grid-cols-10">{COLOURS_TO_TAP.map(([word, code]) => <button key={code} type="button" title={word} aria-label={word} aria-pressed={tapped === code} className={tile} style={{ background: css(lift(fromHex(code))) }} onClick={() => { const [r, g, b] = fromHex(code); set(light.key, { r, g, b, c: 0, w: 0 }, `${light.name}: ${word}`); }} />)}</div>
      {colours.length > 0 && <><div className="mt-2"><RecentTitle what="colours" onClear={() => say('Recent colours cleared', recent.clearColours())} /></div><div role="group" aria-label="Recent colours" className="grid grid-cols-7 gap-2 wide:grid-cols-10">{colours.map((c) => { const word = nameOfColour([c.r, c.g, c.b]), code = toHex(c), id = `${code} ${c.c} ${c.w}`; return <button key={id} type="button" title={code} aria-label={`${word}, ${code}${c.c || c.w ? ', with white' : ''}`} aria-pressed={currentExact === id} className={`${tile} ring-1 ring-inset ring-ink/20`} style={{ background: show(c) }} onClick={() => set(light.key, c, `${light.name}: ${word}`)} />; })}</div></>}
      <button type="button" className="underline-grow mt-1" aria-expanded={exact} onClick={() => setExact(!exact)}>Exact colour</button>
      <Unfold open={exact}><div className="grid gap-3 pt-1 wide:grid-cols-2">
        <Code light={light} />
        {light.driver === 'wiz' && <div className="grid gap-3 wide:col-span-2 wide:grid-cols-2">{bar('Add warm white', 'linear-gradient(90deg, var(--color-line), #ffb874)', 255, (s) => s.w, (s, w) => ({ ...s, w }))}{bar('Add cool white', 'linear-gradient(90deg, var(--color-line), #e2ecff)', 255, (s) => s.c, (s, c) => ({ ...s, c }))}</div>}
      </div></Unfold>
    </>
  );
}

const FADE_OPTIONS = [5, 15, 30, 45, 60, 90];
/** Fading out over some minutes, or waking someone: how long it still takes, and a way to stop. */
function Fading({ light }: { light: Device }) {
  const { fade } = light, [now, setNow] = useState(Date.now); useEffect(() => { if (!fade) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(t); }, [fade]);
  const total = fade ? Math.round((fade.end - fade.start) / 60e3) : 0, left = fade ? Math.min(total, Math.max(1, Math.ceil((fade.end - now) / 60e3))) : 0;
  if (fade?.kind === 'wake') return <Option title={`Waking, ${left} min left`} text="Gets brighter, little by little"><button type="button" className="fill" aria-label={`Stop waking, ${light.name}`} onClick={() => void sleepAfter(light, 0)}>Stop</button></Option>;
  if (fade && !FADE_OPTIONS.includes(total)) return <Option title={`Fading out, ${left} min left`} text={`Started as a ${total}-minute fade`}><button type="button" className="fill" aria-label={`Stop fading out, ${light.name}`} onClick={() => void sleepAfter(light, 0)}>Stop</button></Option>;
  return (
    <Option stack title={fade ? `Fading out, ${left} min left` : 'Fade out'} text={fade ? 'Dims slowly, then switches off' : 'Minutes until it is off'}>
      <Segments label={`Fade out, ${light.name}`} value={total} options={[{ value: 0, label: fade ? 'Stop' : 'No' }, ...FADE_OPTIONS.map((m) => ({ value: m, label: <>{m}<span className="sr-only"> minutes</span></> }))]} onChange={(m) => { if (m || fade) void sleepAfter(light, m); }} />
    </Option>
  );
}

/** What the switch on the wall does. The bulb only lets WiZ's own app change it. */
function WallSwitchInfo({ light }: { light: Device }) {
  const { data, error, isFetching, isLoading, refetch } = useQuery({ queryKey: ['switch', light.key], queryFn: () => call<WallSwitch>('GET', `/api/devices/${encodeURIComponent(light.key)}/switch`), staleTime: 60_000, retry: false });
  const say = (s: SwitchLook | null) => (s ? [s.scene ?? (s.temp ? `${nameOfWhite(s.temp)}, ${s.temp} K` : 'a colour'), s.brightness && `${s.brightness}%`].filter(Boolean).join(', ') : 'as it was'), seconds = (ms?: number) => (ms === undefined ? '' : `${ms / 1000} s`);
  const facts = !data ? [] : [['Switched on', data.lastLight ? 'the last light' : say(data.once)], ...(data.lastLight ? [] : [['Off and on again quickly', say(data.twice)]]), ['After a power cut', data.lastLight ? 'the last light' : 'same as switched on'], ...(data.fadeIn === undefined ? [] : [['Fades', `${seconds(data.fadeIn)} on, ${seconds(data.fadeOut)} off`]])];
  return (
    <section aria-label="Wall switch" className="mt-4"><div className="flex min-h-11 items-center justify-between"><h3>Wall switch</h3><button type="button" className="fill quiet" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? 'Checking…' : 'Check again'}</button></div>
      {error ? <p className="text-sm text-muted">The bulb didn’t say. {error.message}</p> : isLoading || !data ? <p className="text-sm text-muted">Checking wall switch…</p> : <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-[15px]">{facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}</dl>}
      <p className="mt-1.5 text-sm text-muted">Only the WiZ app can change this. Look there for WiZclick and fade times.</p></section>
  );
}

function Edit({ light, rooms, done }: { light: Device; rooms: string[]; done: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <form className="mt-4 grid gap-3 wide:grid-cols-[1fr_1fr_auto]" onSubmit={async (e) => { e.preventDefault(); if (busy) return; const f = new FormData(e.currentTarget); setBusy(true); const ok = await edit(light, { name: String(f.get('name')).trim() || light.name, room: String(f.get('room')).trim() }); setBusy(false); if (ok) done(); }}>
      {[['name', 'Name', light.name], ['room', 'Room', light.room ?? '']].map(([id, label, value]) => <label key={id} className="text-sm text-muted">{label}<input name={id} defaultValue={value} maxLength={40} autoComplete="off" list={id === 'room' ? 'rooms' : undefined} className="field mt-1" /></label>)}
      <datalist id="rooms">{rooms.map((r) => <option key={r} value={r} />)}</datalist>
      <div className="flex gap-2 self-end"><button type="button" className="fill justify-center" onClick={done}>Cancel</button><button type="submit" disabled={busy} className="fill solid justify-center">Save</button></div>
    </form>
  );
}

export function LightDetails({ light }: { light: Device }) {
  const { devices = [], scenes } = useHome(), mode = useFact(light.key, (s) => s?.mode), tabs = [light.tunableWhite !== false && 'White', light.color !== false && 'Colour', light.effects !== false && 'Scenes', 'More'].filter((x) => !!x) as string[], beside = devices.filter((x) => x.key !== light.key && (x.room ?? '') === (light.room ?? '') && x.online && x.kind !== 'plug').length;
  const [editing, setEditing] = useState(false), first = mode === 'color' ? (light.play ? 'Scenes' : 'Colour') : mode === 'scene' ? 'Scenes' : 'White';
  const accent = useLook<HTMLDivElement>(light.key, (el, l) => { el.style.setProperty('--lamp', css(l.rgb)); const now = el.querySelector('.doing'); if (now) now.textContent = doing(live.summary(light.key), light, scenes); });
  const more = (
    <>
      <div className="mt-1">
        {light.dimmable !== false && <Fading light={light} />}
        {light.tunableWhite !== false && light.dimmable !== false && <Option title="Follow the day" text={light.auto?.paused ? 'Paused, because you changed it' : 'Bright by day, dim and warm at night'}><Toggle on={!!light.auto} label={`Follow the day, ${light.name}`} onChange={(dayNight) => void edit(light, { dayNight })} /></Option>}
      </div>
      {beside > 0 && light.kind !== 'plug' && <Option title="Share this look" text={`Colour and brightness, for ${beside === 1 ? 'the other light' : `the other ${beside} lights`} here`}><button type="button" className="fill" onClick={() => void likeThis(light)}>Make the room match</button></Option>}
      {light.driver === 'wiz' && light.kind !== 'plug' && <WallSwitchInfo light={light} />}
      {editing ? <Edit light={light} rooms={[...new Set(devices.map((d) => d.room).filter((r): r is string => !!r))]} done={() => setEditing(false)} /> : <button type="button" className="underline-grow mt-1" onClick={() => setEditing(true)}>Change name or room</button>}
      <p className="mt-1 text-sm tabular-nums text-muted">{[brandOf(light), whereabouts(light)].filter(Boolean).join(' · ')}</p>
    </>
  );
  return (
    <div ref={accent} className="px-2 pb-2.5 pt-2">
      {tabs.length === 1 ? more : (
        <Tabs.Root defaultValue={tabs.includes(first) ? first : tabs[0]}>
          <div className="flex items-center gap-4 wide:gap-5.5"><Tabs.List className="flex gap-4 wide:gap-5.5">{tabs.map((t) => <Tabs.Tab key={t} value={t} className="underline-grow min-w-10">{t}</Tabs.Tab>)}</Tabs.List><span className="doing ml-auto truncate text-muted max-wide:text-sm" /></div>
          <Tabs.Panel value="White"><Whites light={light} /></Tabs.Panel>
          <Tabs.Panel value="Colour"><Colours light={light} /></Tabs.Panel>
          <Tabs.Panel value="Scenes"><Scenes light={light} /></Tabs.Panel>
          <Tabs.Panel value="More">{more}</Tabs.Panel>
        </Tabs.Root>
      )}
    </div>
  );
}
export const favouriteColours = (states: Record<string, Params>) => { const lit = Object.values(states).filter((s) => s.state !== false), out = lit.map((s) => (s.sceneId ? fromHex(sceneColours(s.sceneId)[0]) : s.r !== undefined ? lift([s.r, s.g ?? 0, s.b ?? 0]) : kelvin(s.temp ?? 2700))).map(css); return [0, 1, 2].map((i) => out[i % Math.max(1, out.length)] ?? '#1b3428'); };
