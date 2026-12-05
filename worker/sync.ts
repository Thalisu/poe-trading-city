import { systemClock } from "@/lib/clock";
import { runSync } from "@/worker/run-sync";

await runSync({ env: process.env, fetch, clock: systemClock });
