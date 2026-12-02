/** 1234 -> "1.2k", 2_500_000 -> "2.5M"; small counts as they are. */
export function formatTokens(count: number): string {
  if (count < 1000) return String(count);
  if (count < 1_000_000) return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`;
  return `${(count / 1_000_000).toFixed(count < 10_000_000 ? 2 : 1)}M`;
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
