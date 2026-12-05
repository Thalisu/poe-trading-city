/**
 * How a gate tool is found: a "package" tool lives at `<cwd>/node_modules/.bin/<tool>`,
 * a "system" tool is the first executable file of that name in a directory of `PATH`.
 */
export type ToolKind = "package" | "system";

export const TOOLS = {
  prettier: "package",
  eslint: "package",
  tsc: "package",
  knip: "package",
  jscpd: "package",
  playwright: "package",
  semgrep: "system",
  pnpm: "system",
  gitleaks: "system",
  zizmor: "system",
  git: "system",
} satisfies Readonly<Record<string, ToolKind>>;

export type ToolName = keyof typeof TOOLS;

export type SystemToolName = {
  [K in ToolName]: (typeof TOOLS)[K] extends "system" ? K : never;
}[ToolName];
