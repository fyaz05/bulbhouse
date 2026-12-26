import type { Device, Favourite, Place } from '@core/types';
import { Link } from '@tanstack/react-router';
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { applyFavourite, edit, lookAgain } from '~/lib/actions';
import { isApp, isPhone, leaveDemo, thisDevice, useConnection } from '~/lib/connection';
import { useHome } from '~/lib/home';
import { live } from '~/lib/live';
import { blink, deleteLook, deleteScene, downloadBackup, findPlace, forgetAll, forgetLight, keyIn, lowerLook, nameHome, placeOf, raiseLook, readBackup, relightLook, renameLook, restoreBackup, setAutostart, setKey, setPlace, startOver, type Backup } from '~/lib/manage';
import { complain, say } from '~/lib/toast';
import { brandOf, whereabouts } from '~/lib/words';
import { SceneMaker } from '~/ui/SceneMaker';
import { Swatch, ThemePicker, Toggle, Unfold } from '~/ui/bits';
import { showShortcuts } from '~/ui/Shortcuts';
import { favouriteColours } from '~/ui/LightDetails';
import { Ask, Field, Page, Section } from '~/ui/Page';

/** A name that is edited where it stands: click, type, done. */
function Name({ value, label, onSave, placeholder }: { value: string; label: string; placeholder?: string; onSave: (v: string) => Promise<unknown> | void }) {
  const [tick, setTick] = useState(0);
  return <span className="group relative block min-w-0"><input key={`${value}:${tick}`} defaultValue={value} aria-label={label} placeholder={placeholder} maxLength={40} className="-ml-2.5 h-11 w-full min-w-0 truncate rounded-xl bg-transparent pl-2.5 pr-8 text-[17px] transition-colors hover:bg-track focus:bg-track" onBlur={async (e) => { const v = e.target.value.trim(); if (v && v !== value) { const ok = await onSave(v); if (!ok) setTick((n) => n + 1); } else e.target.value = value; }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = value; e.currentTarget.blur(); } }} /><Pencil size={15} aria-hidden="true" className="pointer-events-none absolute right-2 top-3.5 text-muted opacity-70 transition-opacity group-focus-within:opacity-0" /></span>;
}
const Remove = ({ what, onClick }: { what: string; onClick: () => void }) => <button type="button" aria-label={`Delete ${what}`} title="Delete" onClick={onClick} className="grid size-11 flex-none place-items-center rounded-xl text-muted transition-colors hover:bg-raised hover:text-ink"><Trash2 size={18} /></button>;

function LightLine({ d }: { d: Device }) {
  const [roomTick, setRoomTick] = useState(0), about = [brandOf(d), d.needsKey ? 'needs its key' : !d.online && 'not answering'].filter(Boolean).join(' · '), where = whereabouts(d);
  const saveRoom = async (v: string) => {
    const old = d.room ?? '', hasRoomTimer = old && live.automation.timers.some((t) => t.target === `room:${old}`);
    const ok = await edit(d, { room: v }, hasRoomTimer ? `Moved ${d.name} to ${v || 'Other lights'}. Check any ${old} routines.` : undefined);
    if (!ok) setRoomTick((n) => n + 1);
  };
  return (
    <li className="flex items-center gap-2"><span className="min-w-0 flex-1"><Name value={d.name} label={`Name of ${d.name}`} onSave={(name) => edit(d, { name })} /><span className="group relative block min-w-0"><input key={`${d.room}:${roomTick}`} defaultValue={d.room} aria-label={`Room of ${d.name}`} placeholder="Which room?" maxLength={40} list="rooms-known" autoComplete="off" className="-ml-2.5 -mt-1.5 block h-10 w-full rounded-xl bg-transparent pl-2.5 pr-8 text-[15px] text-muted transition-colors placeholder:text-muted hover:bg-track focus:bg-track focus:text-ink" onBlur={(e) => { const v = e.target.value.trim(); if (v !== (d.room ?? '')) void saveRoom(v); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = d.room ?? ''; e.currentTarget.blur(); } }} /><Pencil size={13} aria-hidden="true" className="pointer-events-none absolute right-2 top-2 text-muted opacity-45 transition-opacity group-hover:opacity-80 group-focus-within:opacity-0" /></span><small className=" flex flex-wrap gap-x-4 text-sm text-muted"><span>{about}</span>{where && <span className="tabular-nums max-wide:text-[13px]">{where}</span>}</small></span>
      {d.online ? <button type="button" className="fill" aria-label={`Blink ${d.name}`} onClick={() => void blink(d)}>Blink</button> : d.driver === 'tuya' && <Link to="/add" search={{ light: d.key } as never} className="fill">{d.needsKey ? 'Enter its key' : 'Check its key'}</Link>}<Remove what={d.name} onClick={() => void forgetLight(d)} />
    </li>
  );
}
function LookLine({ f, index, all, used }: { f: Favourite; index: number; all: Favourite[]; used: boolean }) {
  const pinned = index < (all.length > 4 ? 3 : 4);
  return (
    <li className="flex flex-wrap items-center gap-x-3"><Swatch colours={favouriteColours(f.states)} /><span className="min-w-0 flex-1 pl-2"><Name value={f.name} label={`Name of the look ${f.name}`} onSave={(name) => renameLook(f, name)} />{(pinned || used) && <small className="-mt-1.5 mb-1 flex flex-wrap gap-1.5 text-xs text-muted">{pinned && <span className="rounded bg-track px-1.5 py-px">On Lights</span>}{used && <span className="rounded bg-track px-1.5 py-px">In a routine</span>}</small>}</span>
      <span className="flex flex-wrap gap-2 max-wide:order-last max-wide:w-full"><button type="button" className="fill" aria-label={`Use ${f.name}`} onClick={() => void applyFavourite(f)}>Use</button><button type="button" className="fill" aria-label={`Update to now, ${f.name}`} onClick={() => void relightLook(f)}>Update to now</button>{all.length > 1 && index > 0 && <button type="button" className="fill px-3!" aria-label={`Move ${f.name} up`} title="Move up" onClick={() => void raiseLook(f, all)}><ArrowUp size={18} /></button>}{all.length > 1 && index < all.length - 1 && <button type="button" className="fill px-3!" aria-label={`Move ${f.name} down`} title="Move down" onClick={() => void lowerLook(f, all)}><ArrowDown size={18} /></button>}</span><Remove what={f.name} onClick={() => void deleteLook(f, all)} />
    </li>
  );
}
const Steps = ({ children }: { children: string[] }) => <ol className="mt-2 flex flex-col gap-1.5">{children.map((c, i) => <li key={c} className="flex gap-3.5"><span aria-hidden="true" className="w-4 flex-none tabular-nums text-mark">{i + 1}</span><span className="text-pretty">{c}</span></li>)}</ol>;
/** Newer WiZ software may refuse changes until its owner says otherwise. Either way below is enough. */
function Refusing({ saved }: { saved: boolean }) {
  const [open, setOpen] = useState(false);
  const keep = async (text: string, form?: HTMLFormElement) => { const key = keyIn(text); if (!key) complain(form ? 'That isn’t a signing key. It is 32 characters: 0–9 and a–f.' : 'There is no signing key in that file'); else if (await setKey(key)) form?.reset(); };
  return (
    <Section title="WiZ lights that refuse changes" text={`Some WiZ bulbs answer, but don’t do what you ask until you allow it.${saved ? ' A signing key is saved.' : ''}`} action={<button type="button" className="fill" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show how'}</button>}>
      <Unfold open={open}><p className="text-muted">There are two ways. You only need one of them.</p>
        <h3 className="mt-5 text-[17px]">Allow local communication</h3><Steps>{['Open the WiZ app on your phone and go to Settings, then Security.', 'Turn on Allow local communication. If it offers a choice, pick Allow all controls.', 'Wait a moment, then try the light here again.']}</Steps><p className="mt-2 max-w-[36em] text-pretty text-sm text-muted">Anything on your network can then control these bulbs, so keep your Wi-Fi password private.</p>
        <h3 className="mt-7 text-[17px]">Or use a signing key</h3><p className="max-w-[36em] text-pretty text-muted">The bulbs stay locked for everyone without the key.</p><Steps>{['In the WiZ app, open the settings of your home, then Integrations, then Local integrations.', 'Export your home, and choose that file here. Or paste the key, or everything in the file.']}</Steps>
        <form className="mt-4 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; void keep(String(new FormData(f).get('key')), f); }}><Field label={saved ? 'New key, replaces the saved one' : 'Signing key'} className="flex-1"><input name="key" type="password" required autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" className="field" /></Field><button type="submit" className="fill solid">Save</button></form>
        <div className="mt-3 flex flex-wrap gap-2"><Pick label="Choose the exported file" accept=".json,.txt,application/json,text/plain" onPick={(f) => void f.text().then((t) => keep(t))} />{saved && <Ask trigger="Remove the key" title="Remove the signing key?" text="Bulbs that only listen to signed messages will refuse changes again. To use it later you need the key from the WiZ app once more." yes="Remove it" no="Keep it" onYes={() => void setKey(null)} />}</div>
        <p className="mt-3 text-sm text-muted">The key stays on {thisDevice} and is never shown again.</p>
      </Unfold>
    </Section>
  );
}
const Pick = ({ label, accept, onPick }: { label: string; accept: string; onPick: (f: File) => void }) => <label className="fill cursor-pointer focus-within:outline-2 focus-within:outline-offset-3 focus-within:outline-ink">{label}<input type="file" accept={accept} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} /></label>;
function Location({ place, used }: { place: Place | null; used: boolean }) {
  const [changing, setChanging] = useState(false), [wrong, setWrong] = useState(false), open = !place || changing;
  const save = async (p?: Place) => { setWrong(!p); if (p && await setPlace(p, place)) setChanging(false); };
  return (
    <Section title="Location" text={`For routines at sunrise and sunset. Rounded to about 10 km, and kept only on ${thisDevice}.${place && used ? ' A routine uses it, so it can be changed but not removed.' : ''}`}>
      {place && <div className="flex flex-wrap items-center gap-2"><span className="mr-2 tabular-nums">{Math.abs(place.lat)}° {place.lat < 0 ? 'S' : 'N'}, {Math.abs(place.lon)}° {place.lon < 0 ? 'W' : 'E'}</span><button type="button" className="fill" aria-expanded={changing} onClick={() => { setChanging(!changing); setWrong(false); }}>Change it</button>{!used && <button type="button" className="fill" onClick={() => void setPlace(null, place)}>Remove it</button>}</div>}
      <Unfold open={open}><div className={place ? 'pt-4' : ''}><button type="button" className="fill" onClick={() => void findPlace(place).then((ok) => { if (ok) setChanging(false); })}>Use my location</button>
        <form className="mt-3 flex max-w-[26rem] items-end gap-2" onSubmit={(e) => { e.preventDefault(); void save(placeOf(String(new FormData(e.currentTarget).get('place')))); }}><Field label="Or type latitude and longitude" className="flex-1"><input name="place" required autoComplete="off" className="field" placeholder="28.6, 77.2" aria-invalid={wrong} aria-describedby="place-help" /></Field><button type="submit" className="fill solid">Save</button>{place && <button type="button" className="fill" onClick={() => { setChanging(false); setWrong(false); }}>Cancel</button>}</form>
        <p id="place-help" role="status" className={`mt-2 text-sm ${wrong ? 'text-danger' : 'text-muted'}`}>{wrong ? 'Two numbers with a comma between them, like 28.6, 77.2' : 'Press and hold your town in a maps app to see these two numbers.'}</p></div></Unfold>
    </Section>
  );
}
function Backups() {
  const [chosen, setChosen] = useState<Backup>(), [open, setOpen] = useState(false);
  return (
    <Section title="Backup" text="Names, rooms, looks, scenes, routines, day/night, warm dimming, scene defaults and vacation hours in one file. Keys, addresses and your location are left out."><div className="flex flex-wrap gap-2"><button type="button" className="fill" onClick={() => void downloadBackup()}>Download a backup</button><Pick label="Restore from a file" accept="application/json,.json" onPick={(f) => void readBackup(f).then((b) => { if (b) { setChosen(b); setOpen(true); } })} /></div>
      {chosen && <Ask open={open} onOpenChange={setOpen} title="Restore this backup?" text={<>{chosen.saved ? `Saved on ${chosen.saved.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. ` : ''}It has {chosen.inside}.<br /><br />They replace what you have now. Your lights stay.</>} yes="Restore" onYes={() => void restoreBackup(chosen)} />}
    </Section>
  );
}
const Facts = ({ children }: { children: [string, ReactNode][] }) => <dl className="mb-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1">{children.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>;

export function Settings() {
  const { devices = [], automation } = useHome(), { info, demo } = useConnection();
  if (!info || !automation) return null;
  const { favourites, scenes, place, timers } = automation;
  const copyPath = async () => { try { await navigator.clipboard.writeText(info.dataFile); say('Path copied'); } catch { complain('Could not copy path'); } };
  const openFolder = async () => { try { const { invoke } = await import('@tauri-apps/api/core'); await invoke('open_data_folder'); } catch (e) { complain(e instanceof Error ? e.message : 'Could not open folder'); } };
  return (
    <Page title="Settings" text={demo ? 'This is the demo home. Nothing here changes a real light.' : `Bulbhouse runs on ${thisDevice}${info.wifi ? `, on the Wi-Fi ${info.wifi}` : ''}.`} aside={demo && isApp && <button type="button" className="fill solid" onClick={leaveDemo}>Leave the demo and connect my lights</button>}><datalist id="rooms-known">{[...new Set(devices.map((d) => d.room).filter(Boolean))].map((r) => <option key={r} value={r} />)}</datalist>
      <Section title="Home"><Name value={info.home} label="Name of your home" placeholder="Name your home" onSave={(v) => nameHome(v)} /></Section>
      <Section title="Appearance" action={!isPhone && <button type="button" className="fill" onClick={showShortcuts}>Keyboard shortcuts</button>}><ThemePicker /></Section>
      <Section title="Lights" action={<Link to="/add" className="fill">Add lights</Link>}>{devices.length ? <><ul className="flex flex-col gap-2">{devices.map((d) => <LightLine key={d.key} d={d} />)}</ul><div className="mt-5 flex flex-wrap gap-2">{devices.some((d) => !d.online && !d.needsKey) && <button type="button" className="fill" onClick={() => void lookAgain()}>Look for missing lights</button>}{devices.length > 1 && <Ask trigger="Forget all lights" title="Forget all lights?" text="Your routines, looks and scenes stay. Searching finds WiZ and Hue lights again, but not their names and rooms. Tuya lights need their keys again." yes="Forget all" no="Keep them" onYes={() => void forgetAll()} />}</div></> : <p className="text-muted">No lights yet.</p>}</Section>
      <Section title="Looks" text="Saved with the plus on the Lights page. The first 4 show there (or 3 plus More once you save 5 or more). Update one, and it becomes how your lights are now.">{favourites.length > 0 && <ul className="flex flex-col gap-2 max-wide:gap-4">{favourites.map((f, i) => <LookLine key={f.id} f={f} index={i} all={favourites} used={timers.some((t) => t.action.type === 'favourite' && t.action.favourite === f.id)} />)}</ul>}{favourites.length >= 40 && <p className="mt-3 text-sm text-muted">{favourites.length} of 50 looks saved.</p>}</Section>
      {scenes.length > 0 && <Section title="Your scenes"><ul className="flex flex-col gap-1">{scenes.map((s) => <li key={s.id} className="flex items-center gap-3"><Swatch colours={s.colours.slice(0, 3)} /><span className="min-w-0 flex-1 truncate text-[17px]">{s.name}</span><SceneMaker scene={s} /><Remove what={s.name} onClick={() => void deleteScene(s)} /></li>)}</ul>{scenes.length >= 24 && <p className="mt-3 text-sm text-muted">{scenes.length} of 30 scenes saved.</p>}</Section>}
      <Location place={place} used={timers.some((t) => t.when.type === 'weekly' && !!t.when.sun)} />
      {(devices.some((d) => d.driver === 'wiz') || info.wizKey) && <Refusing saved={info.wizKey} />}
      <Backups />
      {info.autostart !== null && <Section title="Start with the computer" text="Bulbhouse opens minimised when the computer starts, so your routines run. Closing it stops them." action={<Toggle on={info.autostart} label="Start with the computer" onChange={(on) => void setAutostart(on)} />} />}
      <Section title="This app">
        {!demo && <><Facts>{[['Lights saved', devices.length], ['Version', info.version], ...(isPhone ? [] : [['Your data', info.dataFile] as [string, ReactNode]])]}</Facts>{info.dataFile && !isPhone && <div className="mb-5 flex flex-wrap gap-2"><button type="button" className="fill" onClick={() => void copyPath()}>Copy path</button>{isApp && <button type="button" className="fill" onClick={() => void openFolder()}>Open folder</button>}</div>}</>}
        <div className="flex flex-wrap gap-2">
          <Ask trigger="Start over" title="Delete everything?" text="All lights, looks, scenes, routines, your home name, WiZ signing key, Hue Bridge pairing and location are removed from Bulbhouse. This can’t be undone. Backups save names, looks, scenes, routines, day/night and vacation settings, but not keys, addresses or your location." yes="Delete everything" no="Keep it all" onYes={() => void startOver()} />
        </div>
      </Section>
    </Page>
  );
}
