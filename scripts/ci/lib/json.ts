export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses JSON text, giving `null` when it is not valid JSON. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export type PinnedVersion = { readonly value: string; readonly line: number };

/** Reads `engines.node` from package.json text with the 1-based line of its `"node"` key. */
export function readEnginesNode(text: string): PinnedVersion | null {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !isRecord(parsed.engines)) return null;
  const value = parsed.engines.node;
  if (typeof value !== "string") return null;
  const enginesAt = text.indexOf('"engines"');
  const keyAt = text.indexOf('"node"', enginesAt);
  if (enginesAt === -1 || keyAt === -1) return null;
  return { value, line: text.slice(0, keyAt).split("\n").length };
}
