import type { Device, Found } from '@core/types';
import { isPrivate } from '@core/network';
import { Link, useSearch } from '@tanstack/react-router';
import * as m from 'motion/react-m';
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from 'react';
import { edit } from '~/lib/actions';
import { isPhone, thisDevice, useConnection } from '~/lib/connection';
import { live } from '~/lib/live';
import { useHome, refresh } from '~/lib/home';
import { addTuya, blink, discover, nameHome, pairHue, scan } from '~/lib/manage';
import { Unfold } from '~/ui/bits';
import { House } from '~/ui/House';
import { Field, Page } from '~/ui/Page';

type Brand = 'wiz' | 'hue' | 'tuya';
const BRANDS: [Brand, string, string, boolean?][] = [['wiz', 'WiZ', 'Philips WiZ and other bulbs that use the WiZ app'], ['hue', 'Philips Hue', 'Bulbs that belong to a Hue Bridge', true], ['tuya', 'Wipro and Tuya', 'Wipro, Syska and others that use Smart Life or Tuya', true]];
const Steps = ({ children }: { children: ReactNode[] }) => <ol className="flex flex-col gap-2.5">{children.map((c, i) => <li key={i} className="flex gap-3.5"><span aria-hidden="true" className="w-4 flex-none tabular-nums text-mark">{i + 1}</span><span className="text-pretty">{c}</span></li>)}</ol>;
const Points = ({ children }: { children: ReactNode[] }) => <ul className="flex list-disc flex-col gap-1.5 pl-5 text-pretty text-muted marker:text-mark">{children.map((c, i) => <li key={i}>{c}</li>)}</ul>;
type Props = { onAdded: (a: Added) => void; light?: string };
/** What was just added, and what to call that. */
type Added = { title: string; lights: Device[] };
const found = (n: number) => (n === 1 ? 'Found one new light' : `Found ${n} new lights`);
/** The lights a search brought that weren't here before, whatever their brand. Undefined if the search itself failed. */
async function searchForNew() { const had = new Set(live.devices.map((d) => d.key)); return (await discover())?.filter((d) => !had.has(d.key)); }

/** New lights, one by one: blink it, see which it is, name it. */
function NameThem({ title, lights, onMore }: Added & { onMore: () => void }) {
  const { info } = useConnection();
  const { devices = [] } = useHome(), rooms = [...new Set(devices.map((d) => d.room).filter(Boolean))], heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return (
    <m.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <h2 ref={heading} tabIndex={-1} className="text-lg outline-none">{title}</h2><p className="text-muted">{lights.length ? 'Press Blink to see which is which, then say where it lives.' : 'Add your bulbs in the Hue app, then search here again.'}</p>
      <ul className="mt-5 flex flex-col gap-5">{lights.map((l) => <li key={l.key} className="grid grid-cols-2 items-end gap-2 wide:grid-cols-[1fr_1fr_auto]"><Field label="Name"><input className="field" maxLength={40} defaultValue={l.name} onBlur={(e) => { if (e.target.value.trim()) void edit(l, { name: e.target.value }); }} /></Field><Field label="Room"><input className="field" maxLength={40} list="all-rooms" placeholder="Bedroom" defaultValue={l.room} onBlur={(e) => void edit(l, { room: e.target.value })} /></Field><button type="button" className="fill justify-center max-wide:col-span-2" onClick={() => void blink(l)}>Blink</button></li>)}</ul>
      <datalist id="all-rooms">{[...new Set([...rooms, 'Living room', 'Bedroom', 'Kitchen', 'Bathroom', 'Hallway'])].map((r) => <option key={r} value={r} />)}</datalist>{info && !info.home && <div className="mt-6 max-w-sm"><Field label="Name your home, if you like"><input className="field" maxLength={40} autoComplete="off" placeholder="Maple House" onBlur={(e) => { if (e.target.value.trim()) void nameHome(e.target.value.trim()); }} /></Field></div>}<div className="mt-7 flex flex-wrap gap-2"><Link to="/" className="fill solid">Done</Link><button type="button" className="fill" onClick={onMore}>Add more</button></div>
    </m.div>
  );
}
/** Nothing answered. The usual reasons, the likeliest first. */
function Checks({ hue = false }: { hue?: boolean }) {
  const { info } = useConnection(); if (!info) return null;
  return (
    <div className="mt-5"><h2 className="mb-2">Things to check</h2><Points>{[
      hue ? 'The Hue Bridge has power, and its cable goes to your router.' : 'The light is switched on at the wall. It needs power to answer.',
      `${isPhone ? 'This phone' : 'This computer'} is on the same Wi-Fi as ${hue ? 'the Hue Bridge' : 'the light'}${info.wifi ? `. Now it is on ${info.wifi}` : ''}. Switch off a VPN if you use one.`,
      ...(isPhone && !hue ? ['Is the light on a computer’s hotspot? Then that computer has to be on and sharing it, and this phone has to join the same hotspot.'] : []),
      ...(hue ? [] : ['The light joined the 2.4 GHz network. These bulbs can’t use 5 GHz.']),
      'It isn’t a guest network, and “client isolation” is off in the router. Both keep devices from seeing each other.', ...(isPhone ? [] : ['Windows may be blocking Bulbhouse. Search the Start menu for “Allow an app through Windows Firewall” and tick it for private networks.']),
    ]}</Points></div>
  );
}
function Wiz({ onAdded, autoLook }: Props & { autoLook?: () => boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | 'none'>('idle'), { devices = [] } = useHome(), had = devices.filter((d) => d.driver === 'wiz' && d.online).length;
  const look = async () => { setState('busy'); const fresh = await searchForNew(); if (fresh?.length) onAdded({ title: found(fresh.length), lights: fresh }); else setState(fresh ? 'none' : 'idle'); };
  // straight after "Connect" nobody should have to press another button first — only once
  const begin = useEffectEvent(() => { if (autoLook?.()) void look(); }); useEffect(() => { begin(); }, []);
  return <><Steps>{['Add the bulb in the WiZ app first, if it is new. It needs that once, to join your Wi-Fi.', 'Switch it on at the wall.', `Make sure ${thisDevice} is on the same Wi-Fi.`]}</Steps><div className="mt-5 flex flex-wrap items-center gap-4"><button type="button" className="fill solid" disabled={state === 'busy'} onClick={() => void look()}>{state === 'busy' ? 'Looking around your Wi-Fi…' : state === 'none' ? 'Look again' : 'Look for lights'}</button><p role="status" className="text-muted">{state === 'none' && `No new WiZ lights answered.${had ? ` ${had === 1 ? 'The one you have did' : `${had} you already have did`}, so the search works.` : ''}`}</p></div><Unfold open={state === 'none'}><Checks /></Unfold></>;
}
type HueFound = Extract<Found, { driver: 'hue' }>;
const HUE_WAIT_S = 90;
function Hue({ onAdded }: Props) {
  const [ip, setIp] = useState<string | null>(null), [bridges, setBridges] = useState<HueFound[] | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string | null>(null), [typing, setTyping] = useState(false), [left, setLeft] = useState(HUE_WAIT_S);
  const find = async () => {
    setProblem(null); setBridges(null); setBusy(true); const list = (await scan('hue'))?.filter((b) => b.driver === 'hue');
    if (list?.some((b) => b.saved)) { // connected already: it may have new bulbs
      const fresh = await searchForNew(); if (fresh?.length) { onAdded({ title: found(fresh.length), lights: fresh }); return; }
      setProblem('Your Hue Bridge is connected already, and it has no new lights. Add them in the Hue app first, then look again.');
    }
    setBusy(false); if (!list) return; setBridges(list); setTyping(!list.length); if (list.length === 1 && !list[0]!.saved) setIp(list[0]!.ip);
  };
  // from here on, only the button on the bridge is needed: keep asking until it is pressed
  useEffect(() => {
    if (!ip) return; let on = true; const started = Date.now(), deadline = started + HUE_WAIT_S * 1000, had = new Set(live.devices.map((d) => d.key)), stop = (why: string) => { if (on) { setProblem(why); setIp(null); } };
    setLeft(HUE_WAIT_S);
    const tick = setInterval(() => { if (on) setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))); }, 1000);
    void (async () => { while (on && Date.now() < deadline) { try { const lights = await pairHue(ip); await refresh.devices(); const fresh = lights.filter((l) => !had.has(l.key)).length; if (on) onAdded({ title: fresh ? found(fresh) : lights.length ? 'Your Hue Bridge is connected' : 'Your Hue Bridge is connected, but has no lights yet', lights }); return; } catch (e) { if ((e as { status?: number }).status !== 409) { stop((e as Error).message); return; } } const wait = Math.min(2000, Math.max(0, deadline - Date.now())); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); } stop('Nobody pressed the button. Try once more.'); })();
    return () => { on = false; clearInterval(tick); };
  }, [ip, onAdded]);
  if (ip) return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-5"><m.span aria-hidden="true" className="grid size-16 flex-none place-items-center rounded-full border-3 border-mark" animate={{ scale: [1, 0.92, 1] }} transition={{ duration: 1.6, repeat: Infinity }}><span className="size-7 rounded-full bg-lamp" /></m.span><div className="min-w-0 flex-1 basis-48"><p role="status"><strong className="block text-lg font-semibold">Press the round button on your Hue Bridge</strong><span className="text-muted">Your lights appear here by themselves.</span></p><p className="text-sm tabular-nums text-muted">About {left} s left.</p><p className="sr-only" aria-live="polite">{left === 60 || left === 30 || left === 10 ? `${left} seconds left to press the Hue Bridge button.` : ''}</p></div><button type="button" className="fill" onClick={() => setIp(null)}>Cancel</button></div>
      <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-track"><span className="block h-full bg-lamp transition-all duration-1000 ease-linear" style={{ width: `${(left / HUE_WAIT_S) * 100}%` }} /></div>
    </div>
  );
  const none = bridges?.length === 0, choose = bridges && (bridges.length > 1 || bridges.some((b) => b.saved));
  return (
    <><Steps>{['Your Hue Bridge has to be plugged in and connected to your router.', 'Find it here, then press the round button on top of it.']}</Steps>
      <p className="mt-3 text-sm text-muted">If no bridge answers on this Wi-Fi, Bulbhouse checks Philips’ lookup service (discovery.meethue.com) for its local address.</p>
      <div className="mt-5 flex flex-wrap items-center gap-2"><button type="button" className="fill solid" disabled={busy} onClick={() => void find()}>{busy ? 'Looking for the bridge…' : bridges ? 'Look again' : 'Find my Hue Bridge'}</button><button type="button" className="fill" aria-expanded={typing} onClick={() => setTyping(!typing)}>Type its address</button></div>
      <p role="status" className="mt-3 text-pretty text-muted empty:hidden">{problem ?? (none ? 'No Hue Bridge answered.' : null)}</p>
      {choose && <ul className="mt-4 flex flex-col gap-2">{bridges.map((b) => <li key={b.ip} className="flex items-center gap-3"><span className="min-w-0 flex-1 truncate">Hue Bridge<small className="block text-sm text-muted">{b.ip}</small></span><button type="button" className="fill" onClick={() => { setProblem(null); setIp(b.ip); }}>{b.saved ? 'Connect again' : 'Connect'}</button></li>)}</ul>}
      <Unfold open={typing}><form className="pt-4" onSubmit={(e) => { e.preventDefault(); const at = String(new FormData(e.currentTarget).get('ip')).trim(); if (isPrivate(at)) { setProblem(null); setIp(at); } else setProblem('The address looks like 192.168.1.20'); }}><div className="flex items-end gap-2"><Field label="Address of the Hue Bridge" className="flex-1"><input name="ip" required className="field" inputMode="decimal" autoComplete="off" placeholder="192.168.1.20" /></Field><button type="submit" className="fill solid">Connect</button></div><p className="mt-2 text-sm text-muted">The Hue app shows it with the details of your bridge. Your router’s list of devices has it too.</p></form></Unfold>
      <Unfold open={none}><Checks hue /></Unfold>
    </>
  );
}
/** A Tuya light that still has to be unlocked, or corrected. Its key is never known here. */
type Locked = { id: string; ip: string; version: string; name?: string; kind?: string; saved: boolean };
function TuyaForm({ light: l, silent, onDone }: { light: Locked; silent?: Device; onDone: (d: Device) => void }) {
  const [more, setMore] = useState(false), [busy, setBusy] = useState(false), [keyBad, setKeyBad] = useState(false), keyErrId = useId(), all = !l.id || more || !!silent;
  const keyLabel = silent ? (/key/i.test(silent.offline ?? '') ? 'Local key — the saved one wasn’t accepted (or leave empty to retry)' : 'Local key — leave empty to retry the saved one') : l.saved ? 'Local key. Leave it empty to keep the saved one' : 'Local key, 16 characters';
  return (
    <form className="pb-4 pt-3" onSubmit={async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>, trimmedKey = (f.key ?? '').trim();
      if ((trimmedKey || !l.saved) && trimmedKey.length !== 16) { setKeyBad(true); return; }
      setKeyBad(false); setBusy(true);
      const r = await addTuya({ id: l.id || f.id!.trim(), ip: (f.ip ?? l.ip).trim(), version: f.version ?? l.version, key: trimmedKey, kind: f.kind!, name: f.name!.trim() });
      setBusy(false); if (r) onDone(r);
    }}>
      {silent && <div role="status" className="mb-4"><p>{silent.name} is saved, but it isn’t answering yet.</p><p className="mb-2 text-muted">{silent.offline}</p><Points>{['Copy the key once more. It changes whenever the light is added again in its own app.', 'Check the address, and try another version.', 'Close its own app. Some lights talk to one app at a time.', 'Is it switched on at the wall?']}</Points></div>}
      <div className="grid gap-3 wide:grid-cols-2">
        {!l.id && <Field label="Device ID"><input name="id" required placeholder="bf12345678abcdefghij" className="field" autoComplete="off" autoCapitalize="off" spellCheck={false} /></Field>}
        <Field label={keyLabel} className={l.saved ? 'wide:col-span-2' : ''}><input name="key" required={!l.saved} className="field" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-invalid={keyBad || undefined} aria-describedby={keyBad ? keyErrId : undefined} onChange={() => setKeyBad(false)} onPaste={(e) => { const raw = e.clipboardData.getData('text'), trimmed = raw.trim(); if (raw !== trimmed) { e.preventDefault(); const el = e.currentTarget; el.setRangeText(trimmed, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end'); } setKeyBad(false); }} />{keyBad && <small id={keyErrId} role="alert" className="mt-1 block text-sm text-danger">The local key must be exactly 16 characters.</small>}</Field>
        <Field label="Name"><input name="name" required maxLength={40} defaultValue={l.name} className="field" autoComplete="off" /></Field>
        <Field label="It is a"><select name="kind" defaultValue={l.kind === 'plug' ? 'plug' : 'bulb'} className="field"><option value="bulb">Light</option><option value="plug">Plug</option></select></Field>
        {all && <><Field label="Address"><input name="ip" required defaultValue={l.ip} className="field" inputMode="decimal" autoComplete="off" placeholder="192.168.1.20" /></Field><Field label="Version"><select name="version" defaultValue={l.version} className="field">{!l.version && <option value="">{l.saved ? 'As it is' : 'Not sure'}</option>}<option>3.3</option><option>3.4</option><option>3.5</option></select></Field></>}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2"><button type="submit" className="fill solid" disabled={busy}>{busy ? 'Asking the light…' : silent ? 'Try again' : l.saved ? 'Save' : 'Add it'}</button>{!all && <button type="button" className="underline-grow" onClick={() => setMore(true)}>Correct its address or version</button>}</div>
    </form>
  );
}
function Tuya({ onAdded, light }: Props) {
  const { devices = [] } = useHome(), [heard, setHeard] = useState<Extract<Found, { driver: 'tuya' }>[] | null>(null), [busy, setBusy] = useState(false), [open, setOpen] = useState<string | null>(light?.slice(5) ?? null), [silent, setSilent] = useState<Device>();
  const look = async () => { setBusy(true); setHeard((await scan('tuya'))?.filter((d) => d.driver === 'tuya') ?? null); setBusy(false); };
  // saved lights that need a hand come first, then what was just heard
  const known = devices.filter((d) => d.driver === 'tuya'), stuck = known.filter((d) => !d.online || d.key === light).map((d): Locked => { const id = d.key.slice(5), h = heard?.find((x) => x.id === id); return { id, ip: h?.ip ?? d.ip ?? '', version: h?.version ?? '', name: d.name, kind: d.kind, saved: !d.needsKey }; });
  const others = heard?.filter((h) => !stuck.some((s) => s.id === h.id)) ?? [];
  const done = (d: Device) => { if (d.online) onAdded({ title: `${d.name} answered`, lights: [d] }); else { setSilent(d); setOpen(d.key.slice(5)); } };
  const row = (l: Locked) => { const savedDev = known.find((d) => d.key === `tuya:${l.id}`), works = !!savedDev?.online && savedDev.key !== light, isOpen = open === l.id && !works, trouble = silent?.key === `tuya:${l.id}` ? silent : (savedDev && !savedDev.online && !savedDev.needsKey && savedDev.key === light ? savedDev : undefined); return (
    <li key={l.id}><div className="flex items-center gap-3"><span className="min-w-0 flex-1 truncate">{l.name ?? l.id}<small className="block truncate text-sm text-muted">{l.ip || 'no address yet'}</small></span>{works ? <span className="text-muted">Added</span> : <button type="button" className="fill" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : l.id)}>{l.saved ? 'Correct it' : 'Enter its key'}</button>}</div><Unfold open={isOpen}><TuyaForm light={l} silent={trouble} onDone={done} /></Unfold></li>
  ); };
  return (
    <>{stuck.length > 0 && <ul className="mb-6 flex flex-col gap-2">{stuck.map(row)}</ul>}
      <Steps>{['Add the light in its own app first, Smart Life or Wipro Next for example.', <>Tuya locks each light with a key. To get yours, make a free account at <a className="underline decoration-mark underline-offset-4" href="https://iot.tuya.com" target="_blank" rel="noreferrer">iot.tuya.com</a> and create a Cloud project. Under Devices, choose Link App Account and scan the QR code with the light’s own app.</>, 'In the API Explorer there, open Device Management, then Query Device Details, and copy both the id (Device ID) and local_key.']}</Steps>
      <p className="mt-3 text-sm text-muted">The key stays on {thisDevice}. It is only used to talk to the light.</p>
      <div className="mt-5 flex flex-wrap gap-2"><button type="button" className="fill solid" disabled={busy} onClick={() => void look()}>{busy ? 'Listening for a few seconds…' : heard ? 'Look again' : 'Find Tuya lights'}</button><button type="button" className="fill" aria-expanded={open === 'hand'} onClick={() => setOpen(open === 'hand' ? null : 'hand')}>Type it in myself</button></div>
      <Unfold open={open === 'hand'}><TuyaForm light={{ id: '', ip: '', version: '3.3', saved: false }} onDone={done} /></Unfold>
      {others.length > 0 && <ul className="mt-5 flex flex-col gap-2">{others.map((h) => row({ ...h, saved: false }))}</ul>}
      <p role="status" className="mt-4 text-muted empty:hidden">{heard?.length === 0 && 'No Tuya lights were heard. Close their own app and look again, or type it in.'}</p><Unfold open={heard?.length === 0}><Checks /></Unfold>
    </>
  );
}
const FORMS = { wiz: Wiz, hue: Hue, tuya: Tuya };

/** `/add?light=<key>` opens straight at a light that needs its key. */
export function Add() {
  const { light, first } = useSearch({ strict: false }) as { light?: string; first?: boolean }, wanted = light?.startsWith('tuya:') ? light : undefined;
  const { devices = [] } = useHome(), [brand, setBrand] = useState<Brand | null>(wanted ? 'tuya' : first ? 'wiz' : null), [added, setAdded] = useState<Added | null>(null), autoRan = useRef(false);
  const autoLook = () => { if (!first || autoRan.current) return false; autoRan.current = true; return true; };
  return (
    <Page title="Add lights" text="Which app do you use for them now? Bulbhouse works next to it: nothing changes there." picture={<House devices={devices} picture={devices.length ? undefined : 'dark'} />}>
      {added ? <NameThem {...added} onMore={() => setAdded(null)} /> : <ul className="flex flex-col gap-2.5">{BRANDS.map(([id, name, text, beta]) => { const Form = FORMS[id], open = brand === id; return (
        <li key={id} className={`rounded-2xl transition-colors duration-200 ${open ? 'bg-panel' : 'bg-track hover:bg-raised'}`}><button type="button" aria-expanded={open} onClick={() => setBrand(open ? null : id)} className="block w-full rounded-2xl px-5 py-4.5 text-left"><span className="flex items-center gap-2.5 text-xl">{name}{beta && <small className="rounded-md px-1.5 text-sm text-muted ring-1 ring-muted/60">Beta</small>}</span><span className="text-muted">{text}</span></button><Unfold open={open}><div className="px-5 pb-6 pt-1"><Form onAdded={setAdded} light={id === 'tuya' ? wanted : undefined} autoLook={id === 'wiz' ? autoLook : undefined} /></div></Unfold></li>
      ); })}</ul>}
    </Page>
  );
}
