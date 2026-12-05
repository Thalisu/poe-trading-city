import type { Gate, Violation } from "./types.ts";

export const gate: Gate<"format", "prettier"> = {
  id: "format",
  title: "Format",
  requires: ["prettier"],
  async check(ctx) {
    const { code, stdout, stderr } = await ctx.exec({
      tool: "prettier",
      args: ["--list-different", "."],
    });
    if (code === 0) return { kind: "clean", warnings: [] };
    const files = stdout.split(/\r?\n/).filter((line) => line.trim() !== "");
    const [first, ...rest] = files.map(
      (file): Violation => ({
        at: { kind: "file", file },
        rule: "prettier",
        message: `${file} is not formatted; run prettier --write ${file}`,
      }),
    );
    if (code !== 1 || first === undefined) {
      throw new Error(`prettier exited with code ${code}: ${stderr.trim()}`);
    }
    return { kind: "violations", violations: [first, ...rest], warnings: [] };
  },
};
