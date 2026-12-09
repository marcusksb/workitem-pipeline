import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { agentTerminal, api } from "./api";
import { IconAlert, IconBot, IconExternal } from "./icons";
import { ErrorText } from "./parts";
/** The problems of a board above its columns, with a button that starts an agent to fix them (decision 85). */
export function BoardProblemsPanel({ found, board, boardLabel, sessions, showWorkspace }) {
    const [starting, setStarting] = useState(false);
    const [error, setError] = useState();
    const { workspace, problems } = found;
    const fixing = sessions.find((s) => s.workspace === workspace && s.purpose === "fix" && !s.dead);
    const fix = async () => {
        setStarting(true);
        setError(undefined);
        try {
            await api.fixBoard(workspace, board);
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        finally {
            setStarting(false);
        }
    };
    return (_jsxs("section", { role: "alert", "aria-label": `${boardLabel} board problems`, className: "board-problems mb-3 rounded-lg border border-destructive/25 bg-destructive/[0.04] p-3", children: [_jsxs("header", { className: "flex flex-wrap items-center gap-x-3 gap-y-2", children: [_jsx("span", { className: "flex size-8 flex-none items-center justify-center rounded-full bg-destructive/10 text-destructive [&_svg]:size-4", "aria-hidden": true, children: _jsx(IconAlert, {}) }), _jsxs("div", { className: "min-w-0 flex-1", children: [_jsxs("h2", { className: "text-[15px] font-semibold", children: [showWorkspace && _jsxs("span", { className: "text-muted-foreground", children: [workspace, " \u00B7 "] }), boardLabel, " has ", problems.length === 1 ? "a problem" : `${problems.length} problems`] }), _jsx("p", { className: "text-[13.5px] text-muted-foreground", children: "Fix them yourself, or let an agent find the cause and fix it." })] }), fixing ? (_jsxs("span", { className: "flex items-center gap-2 text-[13.5px] text-muted-foreground", children: [_jsx("span", { className: "toast-spinner !size-4", "aria-hidden": true }), fixing.waiting ? "The agent needs your answer" : "An agent is fixing this", _jsxs("a", { className: "inline-flex items-center gap-1 text-primary hover:underline", href: `/?terminal=${encodeURIComponent(agentTerminal(workspace, fixing.name))}`, target: "_blank", rel: "noreferrer", children: ["Open terminal ", _jsx(IconExternal, {})] })] })) : (_jsxs(Button, { variant: "primary", onClick: fix, disabled: starting, children: [_jsx(IconBot, {}), starting ? "Starting…" : "Fix with agent"] }))] }), _jsx("ul", { className: "mt-3 divide-y divide-destructive/15 overflow-hidden rounded-md border border-destructive/15 bg-card", children: problems.map(({ stage, title, detail, places }) => (_jsxs("li", { className: "flex items-start gap-3 px-3 py-2", children: [_jsx(Badge, { variant: stage ? "outline" : "danger", className: "mt-0.5 min-w-20 justify-center", children: stage ? stage.label : "Board file" }), _jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-[14px] font-medium", children: title }), detail && _jsx("p", { className: "font-mono text-xs break-all text-muted-foreground", children: detail }), places.length > 0 && (_jsxs("details", { className: "text-xs text-muted-foreground", children: [_jsxs("summary", { className: "w-fit cursor-pointer select-none hover:text-foreground", children: ["Looked in ", places.length === 1 ? "1 place" : `${places.length} places`] }), _jsx("ol", { className: "mt-1 list-decimal space-y-0.5 pl-5 font-mono break-all", children: places.map((place) => (_jsx("li", { children: place }, place))) })] }))] })] }, `${stage?.name ?? ""}|${title}|${detail}`))) }), error && _jsx(ErrorText, { className: "mt-2", children: error })] }));
}
