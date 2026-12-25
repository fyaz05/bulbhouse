import { QueryClient, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { call, localEngine, useConnection } from './connection';
import { live } from './live';
import type { Automation, Device, History, Scene } from '@core/types';

export const queries = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 2000, refetchOnWindowFocus: true } } });
const DEVICES = ['devices'], AUTOMATION = ['automation'], HISTORY = ['history'];

/** Everything about the home, kept fresh while the page is visible. */
export function useHome() {
  const { status } = useConnection(), enabled = status === 'on';
  const devices = useQuery({ queryKey: DEVICES, queryFn: () => call<Device[]>('GET', '/api/devices'), enabled, refetchInterval: 3000 });
  const automation = useQuery({ queryKey: AUTOMATION, queryFn: () => call<Automation>('GET', '/api/automation'), enabled, refetchInterval: 20_000 });
  const history = useQuery({ queryKey: HISTORY, queryFn: () => call<History>('GET', '/api/history'), enabled, refetchInterval: 60_000 });
  const scenes = useQuery({ queryKey: ['scenes'], queryFn: () => call<Scene[]>('GET', '/api/scenes'), enabled, staleTime: Infinity });
  return { devices: devices.data, automation: automation.data, history: history.data ?? {}, scenes: scenes.data ?? [], loading: enabled && !devices.data, error: devices.error };
}
/** Feeds the live engine. Used once, by the page frame. */
export function useLiveFeed() {
  const { devices, automation } = useHome(), { status, demo } = useConnection();
  useEffect(() => { if (devices) live.sync(devices); }, [devices]);
  useEffect(() => { if (automation) live.schedule(automation); }, [automation]);
  // the schedule moves with the clock
  useEffect(() => { const t = setInterval(() => live.schedule(live.automation), 30_000); return () => clearInterval(t); }, []);
  // changes made elsewhere, such as in the WiZ app, arrive straight away
  useEffect(() => {
    if (status !== 'on' || demo) return;
    const heard = (d: Device) => { queries.setQueryData<Device[]>(DEVICES, (list) => list?.map((x) => (x.key === d.key ? d : x))); };
    return localEngine()?.onLight((d) => heard(structuredClone(d)));
  }, [status, demo]);
}
export const refresh = {
  devices: () => queries.invalidateQueries({ queryKey: DEVICES }),
  automation: () => queries.invalidateQueries({ queryKey: AUTOMATION }),
  all: () => queries.invalidateQueries(),
};
export const setDevices = (list: Device[]) => queries.setQueryData(DEVICES, list);
