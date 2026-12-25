/* What the engine and the screens say to each other. Both import these, so they can't drift apart. */

/** What a light is doing, as the engine reports it. */
export type Summary = {
  on: boolean;
  brightness?: number;
  mode: 'color' | 'white' | 'scene' | 'plug' | 'unknown';
  r?: number; g?: number; b?: number; c?: number; w?: number;
  temp?: number;
  sceneId?: number; scene?: string; speed?: number;
};
/** Anything the engine accepts as a change to a light. */
export type Params = { state?: boolean; dimming?: number; temp?: number; r?: number; g?: number; b?: number; c?: number; w?: number; sceneId?: number; speed?: number };

export type Driver = 'wiz' | 'tuya' | 'hue';
export type Kind = 'bulb' | 'strip' | 'plug';
export type Caps = { color: boolean; tunableWhite: boolean; dimmable: boolean; effects: boolean };
export type Limits = { minDimming: number; tempMin: number; tempMax: number; defaultDimming?: number; warmCurve?: [number, number][] };
export type Fade = { kind: 'sleep' | 'wake'; start: number; end: number; from: number; to: number };
export type SceneDefault = { dimming: number; speed?: number };
export type Device = Partial<Caps> & {
  key: string; name: string; room?: string; driver: Driver; kind: Kind; ip?: string; model?: string; firmware?: string; signal?: number;
  online: boolean; offline?: string; needsKey?: boolean; summary: Summary | null; limits?: Limits;
  fade?: Fade | null; play?: { id: string; name: string } | null;
  auto?: { paused: boolean } | null; warmDim?: boolean; sceneDefaults?: Record<string, SceneDefault>;
};

export type Action =
  | { type: 'on' | 'off' }
  | { type: 'set'; dimming: number; ifOn?: boolean }
  | { type: 'wake'; minutes: number; dimming?: number; temp?: number }
  | { type: 'sleep'; minutes: number }
  | { type: 'favourite'; favourite: string };
type Weekly = { type: 'weekly'; time?: string; sun?: 'sunrise' | 'sunset'; offset?: number; days: number[] };
export type When = { type: 'once'; at: number } | Weekly;
export type Timer = { id: string; name: string; enabled: boolean; target: string; action: Action; when: When; next: number | null; skipped?: number; missed?: number };
export type Favourite = { id: string; name: string; states: Record<string, Params> };
export type OwnScene = { id: string; name: string; colours: string[]; seconds: number };
type DayStep = { time: string; dimming: number; temp: number };
export type Daylight = { wake: string; bed: string; dayTemp: number; dayDimming: number; nightTemp: number; nightDimming: number; custom: boolean; steps: DayStep[] };
export type Holiday = { on: boolean; from: string; to: string };
export type Place = { lat: number; lon: number };
export type Automation = { favourites: Favourite[]; timers: Timer[]; daylight: Daylight; scenes: OwnScene[]; holiday: Holiday; place: Place | null };

/** What a WiZ bulb does when the wall switch is flicked once, or twice quickly. */
export type SwitchLook = { scene?: string; temp?: number; colour?: true; brightness?: number };
export type WallSwitch = { once: SwitchLook | null; twice: SwitchLook | null; lastLight: boolean; fadeIn?: number; fadeOut?: number };
export type Scene = { id: number; name: string; dynamic: boolean };
export type History = Record<string, (Summary & { t: number })[]>;
/** Something found while adding lights, not saved yet. */
export type Found = { driver: 'tuya'; id: string; ip: string; version: string; saved: boolean } | { driver: 'hue'; ip: string; saved: boolean };
export type Restored = { favourites: number; scenes: number; timers: number; left: number; leftReasons?: { noPlace?: number; noLight?: number; passed?: number } };
export type Info = {
  version: string; wifi: string; wizKey: boolean; dataFile: string; home: string;
  /** Does Bulbhouse start with the computer? Null where that can't be switched. */
  autostart: boolean | null;
};
