import { api } from "./api";
import { formatCost, formatDuration, formatTokens } from "./runStats";
import { Item, Run, RunTokens } from "./types";
import { usePolling } from "./usePolling";
import { ErrorText, Muted } from "./parts";
import { Badge } from "@/components/ui/badge";

const cell = "px-2 py-1 text-right tabular-nums";
const head = "px-2 py-1 font-medium text-muted-foreground";

/** The token total of a run or model, with the split behind it as a hover title. */
function TokenCell({ t }: { t: RunTokens }) {
  const write = t.cache_write_5m + t.cache_write_1h;
  const split = `input ${formatTokens(t.input)} · output ${formatTokens(t.output)} · cache write ${formatTokens(write)} · cache read ${formatTokens(t.cache_read)}`;
  return (
    <td className={cell} title={split}>
      {formatTokens(t.input + t.output + write + t.cache_read)}
    </td>
  );
}

function Row({ run }: { run: Run }) {
  const when = new Date(run.started * 1000).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
  const took = run.ended && run.ended > run.started ? formatDuration(run.ended - run.started) : undefined;
  const used = run.models.length > 0;
  return (
    <>
      <tr className="border-t border-border">
        <td className="px-2 py-1 text-left">
          {when}
          <span className="text-muted-foreground">
            {" · "}
            {run.stage}
            {took && ` (${took})`}
          </span>
          {run.live && <Badge variant="wait" className="ml-2">running</Badge>}
        </td>
        {used ? <TokenCell t={run.total} /> : <td className={cell + " text-muted-foreground"}>{run.live ? "no usage yet" : "no usage"}</td>}
        <td className={cell}>{used && formatCost(run.total.cost, run.total.unpriced)}</td>
      </tr>
      {run.models.map((m) => (
        <tr key={m.model} className="text-[13px] text-muted-foreground">
          <td className="px-2 py-0.5 pl-6 text-left">{m.model}</td>
          {run.models.length > 1 ? (
            <>
              <TokenCell t={m} />
              <td className={cell}>{formatCost(m.cost)}</td>
            </>
          ) : (
            <td colSpan={2} />
          )}
        </tr>
      ))}
    </>
  );
}

/** The Costs tab: one row per agent session of the item, with tokens and estimated cost. */
export function Runs({ item, onUnauthorized }: { item: Item; onUnauthorized: () => void }) {
  const { data, error } = usePolling(() => api.runs(item), 3000, `${item.workspace}/${item.dir}`, onUnauthorized);
  return (
    <div className="grid content-start gap-3">
      {error && <ErrorText>{error}</ErrorText>}
      {!data && !error && <Muted>Loading…</Muted>}
      {data && data.runs.length === 0 && <Muted>No recorded runs; only Claude sessions started after this feature are counted.</Muted>}
      {data && data.runs.length > 0 && (
        <>
          <p className="text-[15px]">
            {data.runs.length} {data.runs.length === 1 ? "run" : "runs"} · <strong>{formatCost(data.total.cost, data.total.unpriced)}</strong> estimated · {formatTokens(data.total.input + data.total.output)} input and output tokens
          </p>
          <table className="w-full border-collapse text-[14px]">
            <thead>
              <tr>
                <th className={head + " text-left"}>Run</th>
                <th className={head + " text-right"}>Tokens</th>
                <th className={head + " text-right"}>Cost</th>
              </tr>
            </thead>
            <tbody>
              {data.runs.map((run) => (
                <Row key={run.session_id} run={run} />
              ))}
            </tbody>
          </table>
          <Muted>Cost is an estimate from list prices (config.toml [prices] overrides them); a model without a price counts tokens only.</Muted>
        </>
      )}
    </div>
  );
}
