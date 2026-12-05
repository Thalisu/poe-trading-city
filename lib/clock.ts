/** Time source; `now` is epoch milliseconds. */
export type Clock = { now(): number; sleep(ms: number): Promise<void> };
