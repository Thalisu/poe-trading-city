import { Suspense } from "react";
import type { SearchParams } from "@/lib/ranking/search";
import { RankingScreen } from "./_ranking/ranking-screen";
import { RankingSkeleton } from "./_ranking/ranking-skeleton";

export default function Page(props: { searchParams: Promise<SearchParams> }) {
  return (
    <div className="shell">
      <header className="masthead">
        <h1 className="wordmark">Trading City</h1>
        <p className="masthead-note">Change from each league&rsquo;s Day 0, ranked</p>
      </header>
      <main className="screen">
        <Suspense fallback={<RankingSkeleton />}>
          <RankingScreen searchParams={props.searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
