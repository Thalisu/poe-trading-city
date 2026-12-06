import type { CSSProperties } from "react";

/**
 * The store keeps no item art yet, so the icon is the item's monogram on a tile whose hue is fixed by its name:
 * the same item wears the same tile in every table and League.
 */
export function ItemIcon(props: { name: string }) {
  const { name } = props;
  const words = name.split(/\s+/).filter((word) => /^[A-Za-z0-9]/.test(word));
  const monogram = (
    words.length > 1
      ? `${words[0]?.[0] ?? ""}${words.at(-1)?.[0] ?? ""}`
      : name.slice(0, 2)
  ).toUpperCase();
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (
    <span
      className="item-icon"
      role="img"
      aria-label={`${name} icon`}
      style={{ "--icon-hue": hash % 360 } as CSSProperties}
    >
      {monogram}
    </span>
  );
}
