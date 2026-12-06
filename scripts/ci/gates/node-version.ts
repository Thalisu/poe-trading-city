import { readFile } from "node:fs/promises";

import { readEnginesNode } from "../lib/json.ts";
import { readWorkflows } from "../lib/workflows.ts";
import type { Gate, Location, Violation } from "./types.ts";

type NodePin =
  | {
      readonly source: "nvmrc";
      readonly version: string;
      readonly at: Location;
    }
  | {
      readonly source: "engines";
      readonly version: string;
      readonly at: Location;
    }
  | {
      readonly source: "setup-node-file";
      readonly file: string;
      readonly at: Location;
    }
  | {
      readonly source: "setup-node-literal";
      readonly version: string;
      readonly at: Location;
    }
  | { readonly source: "setup-node-unpinned"; readonly at: Location };

function violationOf(pin: NodePin, reference: string): Violation | null {
  switch (pin.source) {
    case "nvmrc":
      return null;
    case "engines":
      return pin.version === reference
        ? null
        : {
            at: pin.at,
            rule: "engines-node",
            message: `engines.node names Node ${pin.version} but .nvmrc names Node ${reference}`,
          };
    case "setup-node-file":
      return pin.file === ".nvmrc"
        ? null
        : {
            at: pin.at,
            rule: "setup-node-file",
            message: `node-version-file names ${pin.file} instead of .nvmrc (Node ${reference})`,
          };
    case "setup-node-literal":
      return {
        at: pin.at,
        rule: "setup-node-literal",
        message: `node-version names Node ${pin.version}; the step must read node-version-file: .nvmrc`,
      };
    case "setup-node-unpinned":
      return {
        at: pin.at,
        rule: "setup-node-unpinned",
        message:
          "the setup-node step pins no Node version; it must read node-version-file: .nvmrc",
      };
    default: {
      const _exhaustive: never = pin;
      return _exhaustive;
    }
  }
}

export const gate: Gate<"node-version"> = {
  id: "node-version",
  title: "Node version",
  requires: [],
  async check(ctx) {
    const nvmrcPath = ctx.treeFile(".nvmrc");
    if (nvmrcPath === null)
      return { kind: "cannot-run", cause: ".nvmrc is missing" };
    const reference = (await readFile(nvmrcPath, "utf8")).trim();

    const pins: NodePin[] = [
      {
        source: "nvmrc",
        version: reference,
        at: { kind: "line", file: ".nvmrc", line: 1 },
      },
    ];

    const packagePath = ctx.treeFile("package.json");
    if (packagePath !== null) {
      const packageText = await readFile(packagePath, "utf8");
      let engines: ReturnType<typeof readEnginesNode>;
      try {
        engines = readEnginesNode(packageText);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`package.json: ${reason}`, { cause: error });
      }
      if (engines !== null) {
        pins.push({
          source: "engines",
          version: engines.value,
          at: { kind: "line", file: "package.json", line: engines.line },
        });
      }
    }

    for (const workflow of await readWorkflows(ctx)) {
      for (const job of workflow.jobs) {
        for (const step of job.steps) {
          if (!step.uses?.startsWith("actions/setup-node")) continue;
          const versionFile = step.with.get("node-version-file");
          if (versionFile !== undefined) {
            pins.push({
              source: "setup-node-file",
              file: versionFile.value,
              at: { kind: "line", file: workflow.file, line: versionFile.line },
            });
            continue;
          }
          const literal = step.with.get("node-version");
          pins.push(
            literal === undefined
              ? {
                  source: "setup-node-unpinned",
                  at: { kind: "line", file: workflow.file, line: step.line },
                }
              : {
                  source: "setup-node-literal",
                  version: literal.value,
                  at: { kind: "line", file: workflow.file, line: literal.line },
                },
          );
        }
      }
    }

    const [first, ...rest] = pins.flatMap(
      (pin) => violationOf(pin, reference) ?? [],
    );
    if (first === undefined) return { kind: "clean", warnings: [] };
    return { kind: "violations", violations: [first, ...rest], warnings: [] };
  },
};
