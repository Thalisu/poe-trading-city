import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

import ts from "typescript";

import type { Gate, Location } from "./types.ts";

type TscDiagnostic =
  | { kind: "located"; at: Location; code: string; message: string }
  | { kind: "global"; code: string; message: string };

const LOCATED = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/;
const GLOBAL = /^error (TS\d+): (.*)$/;

function parseDiagnostics(stdout: string): TscDiagnostic[] {
  const diagnostics: TscDiagnostic[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const located = LOCATED.exec(line);
    if (located !== null) {
      const [, file = "", lineNumber = "1", code = "", message = ""] = located;
      diagnostics.push({
        kind: "located",
        at: {
          kind: "line",
          file: file.replaceAll("\\", "/"),
          line: Number(lineNumber),
        },
        code,
        message,
      });
      continue;
    }
    const global = GLOBAL.exec(line);
    if (global !== null) {
      const [, code = "", message = ""] = global;
      diagnostics.push({ kind: "global", code, message });
    }
  }
  return diagnostics;
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}

function resolvedFileNames(configPath: string): readonly string[] {
  const parsed = ts.getParsedCommandLineOfConfigFile(configPath, undefined, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(diagnostic) {
      throw new Error(
        `cannot read ${configPath}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`,
      );
    },
  });
  if (parsed === undefined) throw new Error(`cannot read ${configPath}`);
  return parsed.fileNames;
}

export const gate: Gate<"typecheck", "tsc"> = {
  id: "typecheck",
  title: "Typecheck",
  requires: ["tsc"],
  async check(ctx) {
    const configPath = join(ctx.cwd, "tsconfig.json");
    const committable = new Set(
      (await ctx.files(["*"]))
        .filter((file) => existsSync(join(ctx.cwd, file)))
        .map((file) => toPosix(resolve(ctx.cwd, file))),
    );
    const roots = resolvedFileNames(configPath).filter((file) =>
      committable.has(toPosix(resolve(file))),
    );
    if (roots.length === 0) return { kind: "clean", warnings: [] };
    const projectDir = await mkdtemp(join(tmpdir(), "gate-typecheck-"));
    let run;
    try {
      const projectPath = join(projectDir, "tsconfig.json");
      await writeFile(
        projectPath,
        JSON.stringify({ extends: configPath, files: roots, include: [] }),
      );
      run = await ctx.exec({
        tool: "tsc",
        args: ["--noEmit", "--pretty", "false", "-p", projectPath],
      });
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
    const { code, stdout, stderr } = run;
    if (code === 0) return { kind: "clean", warnings: [] };
    const diagnostics = parseDiagnostics(stdout);
    const violations: { at: Location; rule: string; message: string }[] = [];
    for (const diagnostic of diagnostics) {
      if (diagnostic.kind === "global") {
        throw new Error(
          `tsc reported ${diagnostic.code} without a location: ${diagnostic.message}`,
        );
      }
      violations.push({
        at: diagnostic.at,
        rule: diagnostic.code,
        message: diagnostic.message,
      });
    }
    const [first, ...rest] = violations;
    if (first === undefined) {
      throw new Error(
        `tsc exited with code ${code} and no diagnostics: ${stdout.trim()} ${stderr.trim()}`.trim(),
      );
    }
    return { kind: "violations", violations: [first, ...rest], warnings: [] };
  },
};
