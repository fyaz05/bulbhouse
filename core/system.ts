/*
 * The few things the engine needs from the computer it runs on. The app gives it Tauri's version (src/lib/native.ts),
 * tests give it Node's (core/test/node.ts) or a pretend one.
 */
export type Heard = (data: Uint8Array, ip: string) => void;
export type UdpSocket = { send(data: string | Uint8Array, port: number, ip: string): Promise<void>; close(): void };
export type TcpSocket = { send(data: Uint8Array): void; close(): void };
export type Subnet = { ip: string; netmask: string };

export type System = {
  /** Opens a socket; rejects if the port is taken. `lost` tells when it stops working later. */
  udp(options: { port?: number; shared?: boolean; hear: Heard; lost?: () => void }): Promise<UdpSocket>;
  /** Connects; rejects if nobody is there. `closed` tells when the other side hangs up. */
  tcp(ip: string, port: number, options: { hear: (data: Uint8Array) => void; closed: () => void }): Promise<TcpSocket>;
  /** A web request to something at home, or to the Hue lookup service. Rejects if nobody answers in time. */
  http(url: string, options?: { method?: string; body?: string; timeout?: number }): Promise<string>;
  /** The networks this device is on right now, without virtual ones. */
  networks(): Subnet[];
  /** A steady clock, also while the window is hidden. Returns how to stop it. */
  every(ms: number, run: () => void): () => void;
};
/** Where the data file lives. */
export type Files = {
  /** Shown in Settings, so people know where their data is. */
  name: string;
  read(): string | undefined;
  /** Replaces the file in one step, so it is never half-written. */
  write(text: string): Promise<void>;
  /** Moves an unreadable file out of the way, and says where to. */
  setAside(): string;
};
