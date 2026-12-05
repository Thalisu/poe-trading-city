import type { GateId } from "./index.ts";

export interface Location {
  readonly file: string;
  readonly line: number;
}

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
    };

export interface GateContext {
  readonly cwd: string;
  readonly repoRoot: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  treeFile(name: string): string | null;
  files(patterns: readonly string[]): Promise<readonly string[]>;
}

export interface Gate<Id extends GateId = GateId> {
  readonly id: Id;
  readonly title: string;
  check(ctx: GateContext): Promise<Outcome>;
}
