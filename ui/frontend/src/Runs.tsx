import { api } from "./api";
import { formatCost, formatDuration, formatTokens } from "./runStats";
import { Item, Run } from "./types";
import { usePolling } from "./usePolling";
import { ErrorText, Muted } from "./parts";
import { Badge } from "@/components/ui/badge";

const cell = "px-2 py-1 text-right tabular-nums";
const head = "px-2 py-1 text-right font-medium text-muted-foreground";

function Row({ run }: { run: Run }) {
  const when = new Date(run.started * 1000).toLocaleString();
  const took = run.ended && run.ended > run.started ? formatDuration(run.ended - run.started) : undefined;
  const cacheWrite = (t: { cache_write_5m: number; cache_write_1h: number }) => t.cache_write_5m + t.cache_write_1h;
  return (
    <>
      <tr className="border-t border-border">
        <td className="px-2 py-1 text-left">
          {when}
          {took && <span className="text-muted-foreground"> · {took}</span>}
          {run.live && <Badge variant="wait" className="ml-2">running</Badge>}
        </td>
        <td className="px-2 py-1 text-left">{run.stage}</td>
        <td className="px-2 py-1 text-left text-muted-foreground">{run.models.length === 0 ? "no usage yet" : ""}</td>
        <td className={cell}>{formatTokens(run.total.input)}</td>
        <td className={cell}>{formatTokens(run.total.output)}</td>
        <td className={cell}>{formatTokens(cacheWrite(run.total))}</td>
        <td className={cell}>{formatTokens(run.total.cache_read)}</td>
        <td className={cell}>{run.models.length > 0 && formatCost(run.total.cost, run.total.unpriced)}</td>
      </tr>
      {run.models.length > 1 &&
        run.models.map((m) => (
          <tr key={m.model} className="text-[13px] text-muted-foreground">
            <td className="px-2 py-0.5 pl-6 text-left" colSpan={3}>
              {m.model}
            </td>
            <td className={cell}>{formatTokens(m.input)}</td>
            <td className={cell}>{formatTokens(m.output)}</td>
            <td className={cell}>{formatTokens(cacheWrite(m))}</td>
            <td className={cell}>{formatTokens(m.cache_read)}</td>
            <td className={cell}>{formatCost(m.cost)}</td>
          </tr>
        ))}
      {run.models.length === 1 && (
        <tr className="text-[13px] text-muted-foreground">
          <td className="px-2 py-0.5 pl-6 text-left" colSpan={8}>
            {run.models[0].model}
          </td>
        </tr>
      )}
    </>
  );
}

/** The Runs tab: one row per agent session of the item, with tokens and estimated cost. */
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
                <th className={head + " text-left"}>Started</th>
                <th className={head + " text-left"}>Stage</th>
                <th className={head + " text-left"} />
                <th className={head}>Input</th>
                <th className={head}>Output</th>
                <th className={head}>Cache write</th>
                <th className={head}>Cache read</th>
                <th className={head}>Cost</th>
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
