import type { SeriesPoint, Table } from "@/lib/ranking/contract";
import "./sparkline.css";

const WIDTH = 96;
const HEIGHT = 24;
const PAD = 2.5;

/** The item's rate over the Window, Day 0 at the left edge and day N at the right; days before its first data point are a dotted "no data" stretch, never a flat line. */
export function Sparkline(props: {
  series: readonly SeriesPoint[];
  upTo: number;
  table: Table;
  label: string;
}) {
  const { series, upTo, table, label } = props;
  const points = series.flatMap((point) =>
    point.kind === "rate"
      ? [{ day: point.day as number, rate: point.rate as number }]
      : [],
  );
  const rates = points.map((point) => point.rate);
  const low = Math.min(...rates);
  const high = Math.max(...rates);
  const x = (day: number) =>
    PAD + (upTo === 0 ? 0 : (day / upTo) * (WIDTH - PAD * 2));
  const y = (rate: number) =>
    high === low
      ? HEIGHT / 2
      : PAD + (1 - (rate - low) / (high - low)) * (HEIGHT - PAD * 2);
  const path = points
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"}${x(point.day).toFixed(1)},${y(point.rate).toFixed(1)}`,
    )
    .join(" ");
  const first = points[0];
  const last = points.at(-1);
  return (
    <svg
      className={`sparkline sparkline-${table}`}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width={WIDTH}
      height={HEIGHT}
      role="img"
      aria-label={label}
    >
      <line
        className="sparkline-axis"
        x1={PAD}
        x2={WIDTH - PAD}
        y1={HEIGHT - 0.5}
        y2={HEIGHT - 0.5}
      />
      {first !== undefined && first.day > 0 ? (
        <line
          className="sparkline-gap"
          x1={x(0)}
          x2={x(first.day)}
          y1={HEIGHT / 2}
          y2={HEIGHT / 2}
        />
      ) : null}
      {points.length > 1 ? <path className="sparkline-line" d={path} /> : null}
      {last !== undefined ? (
        <circle
          className="sparkline-end"
          cx={x(last.day)}
          cy={y(last.rate)}
          r={2}
        />
      ) : null}
    </svg>
  );
}
