import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useEffect, useRef } from 'react';
import { house, keepPlan, plan } from '~/lib/actions';
import { isApp, leaveDemo, useConnection } from '~/lib/connection';
import { useLiveFeed } from '~/lib/home';
import { live, useShape, useTime } from '~/lib/live';
import { glideTo } from '~/lib/motion';
import { useIsLight } from '~/lib/theme';
import { sky } from '~/lib/sky';
import { At, Mark } from './bits';
import { Broken } from './Broken';
import { Message } from './Message';
import { Shortcuts } from './Shortcuts';
import { Welcome } from './Welcome';

const PAGES = [['/', 'Lights'], ['/routines', 'Routines'], ['/settings', 'Settings']] as const;
/** The line under the current page slides to the next one. */
const Pages = ({ line }: { line: string }) => PAGES.map(([to, label]) => <Link key={to} to={to} className="underline-grow" activeProps={{ 'aria-current': 'page' }} activeOptions={{ exact: true, includeSearch: false }}>{({ isActive }) => <>{label}{isActive && <m.span layoutId={line} className="absolute inset-x-0 bottom-1.5 h-[3px] rounded-xs bg-mark" />}</>}</Link>);

export function Shell() {
  useLiveFeed();
  const { status, demo, info } = useConnection(), { peek, total } = useShape(), path = useRouterState({ select: (s) => s.location.pathname });
  const paint = (el: HTMLElement, at: number | null) => { const c = sky(at ?? Date.now()); el.style.backgroundColor = c; document.documentElement.style.backgroundColor = c; };
  useIsLight(); // paint the sky again when the colours change
  const page = useTime<HTMLDivElement>(paint), top = useTime<HTMLElement>(paint);
  useEffect(() => { live.look(null); }, [path]);
  useEffect(() => { document.title = info?.home ? `${info.home} · Bulbhouse` : 'Bulbhouse'; }, [info?.home]);
  // the page scrolls inside the window, below the title bar; with the focus, the keyboard can scroll it from the start
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { scroller.current?.focus({ preventScroll: true }); }, []);
  const connected = status === 'on';
  const all = (on: boolean) => { if (peek) { plan(live.devices.filter((d) => d.online && !d.needsKey).map((d) => d.key), on ? 60 : 0); void keepPlan('whole house'); } else void house(on); };
  return (
    <div ref={page} className={`h-svh pt-(--bar) transition-colors duration-300 ${peek ? 'peek' : ''}`}>
      <div ref={scroller} id="page" data-scroll-restoration-id="page" tabIndex={-1} className="relative h-full overflow-y-auto outline-none"><div className="flex min-h-full flex-col">
      <a href="#main" className="absolute -top-16 left-6 z-20 rounded-xl bg-ink px-4.5 py-3 text-dusk focus:top-4">Skip to content</a>
      <header ref={top} data-tauri-drag-region className="sticky top-0 z-10 transition-colors duration-300">
        <div data-tauri-drag-region className="mx-auto flex h-16 max-w-[1360px] items-center gap-3 px-4 max-[360px]:gap-1.5 max-[360px]:px-3 wide:h-[76px] wide:gap-9 wide:px-12">
          <Link to="/" className="flex flex-none items-center gap-2 text-[19px] font-semibold tracking-tight wide:gap-2.5"><Mark />Bulbhouse</Link>{connected && info?.home && <span className="-ml-5 max-w-44 truncate text-muted max-wide:hidden">{info.home}</span>}
          {connected && <nav aria-label="Main" className="flex gap-7 max-wide:hidden"><Pages line="top" /></nav>}
          <span className="ml-auto flex min-w-0 items-center gap-2 wide:gap-3">
            {connected && peek && path !== '/' && <button type="button" onClick={() => glideTo(null)} className="fill solid max-wide:hidden">Back to now</button>}
            {demo && isApp && <button type="button" onClick={leaveDemo} className="underline-grow max-wide:hidden">Leave the demo</button>}
            {connected && total > 0 && <span role="group" aria-label="Whole house" className="flex min-w-0 items-center rounded-xl bg-track"><span aria-hidden="true" className="whitespace-nowrap pl-3 pr-1 text-muted max-wide:text-[15px] max-[360px]:hidden wide:pl-4 wide:pr-1.5">{peek ? <><span className="max-wide:hidden"><At before="All from " /></span><span className="wide:hidden"><At before="From " /></span></> : <><span className="max-wide:hidden">Whole house</span><span className="wide:hidden">All</span></>}</span>{([true, false] as const).map((on) => <button key={String(on)} type="button" className="fill bg-transparent! px-2.5! max-wide:text-[15px] wide:px-3.5!" aria-label={peek ? `All ${on ? 'on' : 'off'} from the time you look at` : `Whole house ${on ? 'on' : 'off'}`} onClick={() => all(on)}>{on ? 'On' : 'Off'}</button>)}</span>}
          </span>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="isolate flex flex-1 flex-col outline-none">{status === 'broken' ? <Broken /> : connected ? <AnimatePresence initial={false} mode="popLayout"><m.div key={path} className="flex flex-1 flex-col" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0, transitionEnd: { transform: 'none' } }}><Outlet /></m.div></AnimatePresence> : status === 'starting' ? null : <Welcome />}</main>
      {connected && (
        <footer className="night sticky bottom-0 z-10 bg-earth wide:hidden">
          <Message className="px-3 [&:not(:empty)]:pt-2" />
          {demo && isApp && <div className="flex items-center justify-between gap-3 px-5 pt-1 text-sm text-muted"><span>Demo home</span><button type="button" onClick={leaveDemo} className="underline-grow min-h-10 text-ink!">Leave the demo</button></div>}
          {peek && <div className="flex items-center justify-between gap-3 px-5 pt-2"><At before="Planning " /><button type="button" className="fill solid" onClick={() => glideTo(null)}>Back to now</button></div>}
          <nav aria-label="Main, bottom" className="flex justify-around px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-1"><Pages line="bottom" /></nav>
        </footer>
      )}
      </div></div>
      {connected && <Shortcuts />}
    </div>
  );
}
