import type { RankChip as Chip } from "@/lib/ranking/contract";

function tierOf(rank: number): "top" | "near" | "far" {
  if (rank <= 3) return "top";
  if (rank <= 10) return "near";
  return "far";
}

/** The item's standing in another selected League: "▲3" third among its risers, "▼12" twelfth among its fallers, "–" unranked there. */
export function RankChip(props: { chip: Chip }) {
  const { chip } = props;
  if (chip.kind !== "ranked") {
    return <span className="chip chip-none">–</span>;
  }
  const arrow = chip.table === "risers" ? "▲" : "▼";
  return (
    <span className={`chip chip-${chip.table} chip-${tierOf(chip.rank)}`}>
      {arrow}
      {chip.rank}
    </span>
  );
}
