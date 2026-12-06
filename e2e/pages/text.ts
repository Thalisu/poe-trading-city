/** Escapes `text` so a `RegExp` built from it matches it literally. */
export const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
