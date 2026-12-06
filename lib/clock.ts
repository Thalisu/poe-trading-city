/** Time source; `now` is epoch milliseconds. */
export type Clock = { now(): number; sleep(ms: number): Promise<void> };

/** Real-time Clock: `now` is `Date.now()`, `sleep(ms)` resolves after a `setTimeout` of `ms`. */
export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};
