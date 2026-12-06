import "./controls-bar.css";
import "./ranking-table.css";
import "./ranking-skeleton.css";

export function RankingSkeleton() {
  return (
    <div className="skeleton" aria-busy="true" aria-label="Loading the ranking">
      <div className="controls skeleton-bar" />
      <div className="tables">
        {["Risers", "Fallers"].map((title) => (
          <section key={title} className="ranking">
            <header className="ranking-head">
              <h2 className="ranking-title">{title}</h2>
            </header>
            <div className="skeleton-rows">
              {Array.from({ length: 8 }, (_, index) => (
                <span key={index} className="skeleton-row" />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
