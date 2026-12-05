import type { ToolName } from "../tools.ts";
import type { GateId } from "./index.ts";

export type Location =
  | { readonly kind: "line"; readonly file: string; readonly line: number }
  | { readonly kind: "file"; readonly file: string }
  | {
      readonly kind: "commit";
      readonly commit: string;
      readonly file: string;
      readonly line: number;
    };

export interface Violation {
  readonly at: Location;
  readonly rule: string;
  readonly message: string;
}

export type Outcome =
  | { readonly kind: "clean"; readonly warnings: readonly string[] }
  | {
      readonly kind: "violations";
      readonly violations: readonly [Violation, ...Violation[]];
      readonly warnings: readonly string[];
    }
  | { readonly kind: "cannot-run"; readonly cause: string }
  | {
      readonly kind: "rejected";
      /** One line, printed after "<title> gate FAILED: ". */
      readonly reason: string;
    }
  | {
      readonly kind: "skipped";
      /** One line, printed after "<title> gate SKIPPED: ". Exit code 0. */
      readonly reason: string;
    };

export type SkippedOutcome = Extract<Outcome, { kind: "skipped" }>;

export interface ToolRun {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface GateContext<Tool extends ToolName = ToolName> {
  readonly cwd: string;
  readonly repoRoot: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** True when the tool resolves, at the path `exec` spawns: the tree's package bin for a package tool, the first executable file of that name in a `PATH` directory for a system tool. */
  hasTool(tool: ToolName): boolean;
  treeFile(name: string): string | null;
  files(patterns: readonly string[]): Promise<readonly string[]>;
  /** Runs the tool at the path its kind resolves (the tree's package bin, or the first match on `PATH` for a system tool) without a shell; resolves whatever the exit code, rejects when the process cannot start or dies on a signal. */
  exec(options: {
    tool: Tool;
    args: readonly string[];
    env?: Readonly<Record<string, string>>;
  }): Promise<ToolRun>;
}

export interface Gate<
  Id extends GateId = GateId,
  Tool extends ToolName = ToolName,
> {
  readonly id: Id;
  readonly title: string;
  readonly requires: readonly Tool[];
  check(ctx: GateContext<Tool>): Promise<Outcome>;
}
