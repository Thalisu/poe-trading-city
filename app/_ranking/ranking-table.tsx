import type { RankedRow, Table } from "@/lib/ranking/contract";

const TITLES: { readonly [T in Table]: string } = { risers: "Risers", fallers: "Fallers" };

export function RankingTable(props: { table: Table; rows: readonly RankedRow[] }) {
  const { table, rows } = props;
  const titleId = `${table}-title`;
  return (
    <section className={`ranking ranking-${table}`} aria-labelledby={titleId}>
      <header className="ranking-head">
        <h2 id={titleId} className="ranking-title">
          {TITLES[table]}
        </h2>
        <span className="ranking-count">{rows.length} items</span>
      </header>
      <table className="rows" aria-labelledby={titleId}>
        <thead>
          <tr>
            <th scope="col" className="col-rank">
              #
            </th>
            <th scope="col" className="col-item">
              Item
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.item.itemId}>
              <td className="col-rank num">{row.rank}</td>
              <th scope="row" className="col-item">
                <span className="item-name">{row.item.name}</span>
              </th>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
