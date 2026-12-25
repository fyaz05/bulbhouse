/** Something the person can put right; its words are shown to them as they are. */
export class Problem extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
/** A light that stayed silent. Worth looking for at a new address, and worth trying again. */
export class NoAnswer extends Problem { constructor(message: string) { super(message, 504); } }

export const missing = (what: string) => new Problem(`Unknown ${what}`, 404);
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
