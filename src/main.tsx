import { QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { domMax, LazyMotion, MotionConfig } from 'motion/react';
import { isApp, isPhone, start } from '~/lib/connection';
import { queries } from '~/lib/home';
import { SETTLE } from '~/lib/motion';
import { startPhone } from '~/lib/phone';
import { follow } from '~/lib/theme';
import { Lights } from '~/pages/Lights';
import { Soon } from '~/pages/Soon';
import { Shell } from '~/ui/Shell';
import { TitleBar } from '~/ui/TitleBar';
import './styles.css';

const root = createRootRoute({ component: Shell, notFoundComponent: () => <Soon title="Nobody lives here" text="This page doesn’t exist. Your lights are where you left them." /> });
const routes = [
  createRoute({ getParentRoute: () => root, path: '/', component: Lights }),
  createRoute({ getParentRoute: () => root, path: '/routines', component: lazyRouteComponent(() => import('~/pages/Routines'), 'Routines') }),
  createRoute({ getParentRoute: () => root, path: '/settings', component: lazyRouteComponent(() => import('~/pages/Settings'), 'Settings') }),
  createRoute({ getParentRoute: () => root, path: '/add', component: lazyRouteComponent(() => import('~/pages/Add'), 'Add') }),
];
const router = createRouter({ routeTree: root.addChildren(routes), defaultPreload: 'intent', scrollRestoration: true, scrollToTopSelectors: ['#page'] });
declare module '@tanstack/react-router' { interface Register { router: typeof router } }

if (isApp && !isPhone) document.documentElement.dataset.app = ''; // makes room for the title bar
startPhone(follow);
start().catch(() => {}); // what went wrong is on the screen
// the window shows only Bulbhouse: links to elsewhere open in the browser
document.addEventListener('contextmenu', (e) => { if (!(e.target as Element).closest('input, textarea')) e.preventDefault(); });
document.addEventListener('click', (e) => { const a = (e.target as Element).closest<HTMLAnchorElement>('a[target=_blank]'); if (!a) return; e.preventDefault(); void import('@tauri-apps/plugin-opener').then((o) => o.openUrl(a.href)); });
createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={queries}><LazyMotion features={domMax} strict><MotionConfig reducedMotion="user" transition={SETTLE}>{isApp && !isPhone && <TitleBar />}<RouterProvider router={router} /></MotionConfig></LazyMotion></QueryClientProvider></StrictMode>,
);
