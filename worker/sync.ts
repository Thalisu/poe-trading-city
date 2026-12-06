import { systemClock } from "@/lib/clock";
import { runSync } from "@/worker/run-sync";

// No top-level await: tsx runs this package as CommonJS, which cannot load one.
void runSync({ env: process.env, fetch, clock: systemClock });
