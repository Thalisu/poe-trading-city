import { pathToFileURL } from "node:url";

import { createContext, findRepoRoot } from "./context.ts";
import { GATES } from "./gates/index.ts";
import { report, usage } from "./report.ts";
import {
  exitCodeOf,
  parseInvocation,
  runGate,
  type ExitCode,
} from "./runner.ts";

export type Io = {
  stdout(text: string): void;
  stderr(text: string): void;
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
};

export async function main(argv: readonly string[], io: Io): Promise<ExitCode> {
  const invocation = parseInvocation(argv, io.cwd);
  if (invocation.kind === "usage-error") {
    io.stderr(`${usage(invocation.message)}\n`);
    return 64;
  }
  const gate = GATES[invocation.id];
  const ctx = createContext({
    cwd: invocation.cwd,
    repoRoot: findRepoRoot(invocation.cwd),
    env: io.env,
  });
  const outcome = await runGate(gate, ctx);
  io.stdout(`${report(gate, outcome)}\n`);
  return exitCodeOf(outcome);
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await main(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    cwd: process.cwd(),
    env: process.env,
  });
}
