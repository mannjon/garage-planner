import Planner from "@/components/Planner";

export const dynamic = "force-dynamic";

// No sign-in: the Garage Planner has no login and no accounts
// (Jonathan's order, 2026-12-06) — the root opens straight into
// the planner.
export default function Home() {
  return <Planner />;
}
