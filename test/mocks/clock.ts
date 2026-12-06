export type FakeClock = {
  now(): number;
  sleep(ms: number): Promise<void>;
};

/** A clock whose `sleep` advances its own time by `ms` and resolves at once. */
export function fakeClock(
  start: number = Date.parse("2026-12-05T12:00:00Z"),
): FakeClock {
  let current = start;
  return {
    now: () => current,
    sleep: async (ms: number) => {
      current += ms;
    },
  };
}
