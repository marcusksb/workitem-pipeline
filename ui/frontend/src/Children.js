import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { api } from "./api";
import { isBlocked, isWaiting, stageLabel } from "./boardState";
import { useRun } from "./useRun";
import { WaitingChip } from "./WaitingChip";
import { ErrorText } from "./parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconBot, IconTerminalSquare } from "./icons";
/** A list of items (an item's children, a plan's workitems): where each stands, why it is blocked, and a way into
 * its session (starting one first when it has none, which a blocked item allows). Blocked ones
 * come first. */
export function Children({ items, onSelect, onDone }) {
    const { busy, error, run } = useRun(onDone);
    const rows = [...items].sort((a, b) => Number(isBlocked(b)) - Number(isBlocked(a)));
    return (_jsxs("div", { children: [error && _jsx(ErrorText, { children: error }), _jsx("ul", { children: rows.map((child) => (_jsxs("li", { className: "flex flex-col gap-1 border-b border-border py-2.5", children: [_jsxs("div", { className: "child-head flex items-center justify-between gap-2", children: [_jsx("button", { className: "link cursor-pointer text-left text-[15px] font-semibold text-primary hover:underline", onClick: () => onSelect(child), children: child.title }), child.session ? (_jsxs(Button, { disabled: busy, onClick: () => onSelect(child, "terminal"), children: [_jsx(IconTerminalSquare, {}), "Open session"] })) : (isBlocked(child) && (_jsxs(Button, { disabled: busy, onClick: () => run("Start session", async () => {
                                        await api.startSession(child);
                                        onSelect(child, "terminal");
                                    }), children: [_jsx(IconBot, {}), "Start session"] })))] }), _jsxs("div", { className: "flex flex-wrap items-center gap-1.5", children: [_jsx(Badge, { children: child.board }), _jsx(Badge, { children: stageLabel(child.stage) }), isBlocked(child) && _jsx(Badge, { variant: "danger", children: "blocked" }), isWaiting(child) && _jsx(WaitingChip, { item: child }), child.agent_status === "working" && _jsx(Badge, { variant: "wait", children: "working" })] }), isBlocked(child) && _jsx("p", { className: "text-[15px] whitespace-pre-wrap text-destructive", children: child.agent_status.replace(/^blocked:\s*/, "") })] }, child.dir))) })] }));
}
