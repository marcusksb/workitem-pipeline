import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { api } from "./api";
import { formatCost, formatDuration, formatTokens } from "./runStats";
import { usePolling } from "./usePolling";
import { ErrorText, Muted } from "./parts";
import { Badge } from "@/components/ui/badge";
const cell = "px-2 py-1 text-right tabular-nums";
const head = "px-2 py-1 font-medium text-muted-foreground";
/** The token total of a run or model, with the split behind it as a hover title. */
function TokenCell({ t }) {
    const write = t.cache_write_5m + t.cache_write_1h;
    const split = `input ${formatTokens(t.input)} · output ${formatTokens(t.output)} · cache write ${formatTokens(write)} · cache read ${formatTokens(t.cache_read)}`;
    return (_jsx("td", { className: cell, title: split, children: formatTokens(t.input + t.output + write + t.cache_read) }));
}
function Row({ run }) {
    const when = new Date(run.started * 1000).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
    const took = run.ended && run.ended > run.started ? formatDuration(run.ended - run.started) : undefined;
    const used = run.models.length > 0;
    return (_jsxs(_Fragment, { children: [_jsxs("tr", { className: "border-t border-border", children: [_jsxs("td", { className: "px-2 py-1 text-left", children: [when, _jsxs("span", { className: "text-muted-foreground", children: [" · ", run.stage, took && ` (${took})`] }), run.live && _jsx(Badge, { variant: "wait", className: "ml-2", children: "running" })] }), used ? _jsx(TokenCell, { t: run.total }) : _jsx("td", { className: cell + " text-muted-foreground", children: run.live ? "no usage yet" : "no usage" }), _jsx("td", { className: cell, children: used && formatCost(run.total.cost, run.total.unpriced) })] }), run.models.map((m) => (_jsxs("tr", { className: "text-[13px] text-muted-foreground", children: [_jsx("td", { className: "px-2 py-0.5 pl-6 text-left", children: m.model }), run.models.length > 1 ? (_jsxs(_Fragment, { children: [_jsx(TokenCell, { t: m }), _jsx("td", { className: cell, children: formatCost(m.cost) })] })) : (_jsx("td", { colSpan: 2 }))] }, m.model)))] }));
}
/** The Costs tab: one row per agent session of the item, with tokens and estimated cost. */
export function Runs({ item, onUnauthorized }) {
    const { data, error } = usePolling(() => api.runs(item), 3000, `${item.workspace}/${item.dir}`, onUnauthorized);
    return (_jsxs("div", { className: "grid content-start gap-3", children: [error && _jsx(ErrorText, { children: error }), !data && !error && _jsx(Muted, { children: "Loading\u2026" }), data && data.runs.length === 0 && _jsx(Muted, { children: "No recorded runs; only Claude sessions started after this feature are counted." }), data && data.runs.length > 0 && (_jsxs(_Fragment, { children: [_jsxs("p", { className: "text-[15px]", children: [data.runs.length, " ", data.runs.length === 1 ? "run" : "runs", " \u00B7 ", _jsx("strong", { children: formatCost(data.total.cost, data.total.unpriced) }), " estimated \u00B7 ", formatTokens(data.total.input + data.total.output), " input and output tokens"] }), _jsxs("table", { className: "w-full border-collapse text-[14px]", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: head + " text-left", children: "Run" }), _jsx("th", { className: head + " text-right", children: "Tokens" }), _jsx("th", { className: head + " text-right", children: "Cost" })] }) }), _jsx("tbody", { children: data.runs.map((run) => (_jsx(Row, { run: run }, run.session_id))) })] }), _jsx(Muted, { children: "Cost is an estimate from list prices (config.toml [prices] overrides them); a model without a price counts tokens only." })] }))] }));
}
