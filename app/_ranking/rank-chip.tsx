import type { RankChip as Chip } from "@/lib/ranking/contract";

function tierOf(rank: number): "top" | "near" | "far" {
  if (rank <= 3) return "top";
  if (rank <= 10) return "near";
  return "far";
}

/** The item's standing in another selected League: "▲3" third among its risers, "▼12" twelfth among its fallers, "–" unranked there. */
export function RankChip(props: { chip: Chip }) {
  const { chip } = props;
  switch (chip.kind) {
    case "not-traded":
      return (
        <span className="chip chip-none" title={`Not traded in ${chip.league}`}>
          –
        </span>
      );
    case "under-floor":
      return (
        <span className="chip chip-none" title={`Under the volume floor in ${chip.league}`}>
          –
        </span>
      );
  }
  const arrow = chip.table === "risers" ? "▲" : "▼";
  return (
    <span
      className={`chip chip-${chip.table} chip-${tierOf(chip.rank)}`}
      title={`Rank ${chip.rank} among the ${chip.table} in ${chip.league}`}
    >
      {arrow}
      {chip.rank}
    </span>
  );
}
