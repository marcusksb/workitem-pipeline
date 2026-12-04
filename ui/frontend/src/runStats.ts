import { Run } from "./types";

/** 1234 -> "1.2k", 2_500_000 -> "2.5M"; small counts as they are. */
export function formatTokens(count: number): string {
  if (count < 1000) return String(count);
  // Each bound is where the shorter form would round up into the next one ("10.0k", "1000k").
  const k = count / 1000;
  if (k < 9.95) return `${k.toFixed(1)}k`;
  if (k < 999.5) return `${k.toFixed(0)}k`;
  const m = count / 1_000_000;
  return `${m.toFixed(m < 9.995 ? 2 : 1)}M`;
}

/** USD with the cents; below a cent, "<$0.01". A cost that leaves a model out is a lower bound, shown "≥". */
export function formatCost(cost: number | null, lowerBound = false): string {
  if (cost === null) return "no price";
  const text = cost > 0 && cost < 0.01 ? "<$0.01" : `$${cost.toFixed(2)}`;
  return lowerBound ? `≥ ${text}` : text;
}

/** Seconds as "45s", "12m" or "2h 5m". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** The run the terminal tab may resume: the newest, over, and of the stage the item is in now. */
export function resumable(runs: Run[], stage: string): Run | undefined {
  const last = runs[0];
  return last && !last.live && last.stage === stage ? last : undefined;
}
