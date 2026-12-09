import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, planTerminal } from "./api";
import { Children } from "./Children";
import { IconFileText, IconListTree, IconPanelRightClose, IconTerminalSquare, IconTrash } from "./icons";
import { ErrorText, Muted, prose, scroll, SidePanel } from "./parts";
import { planLabel, planStatus } from "./planState";
import { Terminal } from "./Terminal";
import { usePolling } from "./usePolling";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
/** Right panel for one planning session: its terminal (or Resume), the saved plan and the workitems made from it. */
export function PlanPanel({ plan, workitems, onSelect, onItemsChanged, onClose, onChanged, onUnauthorized }) {
    const key = `${plan.workspace}/${plan.id}`;
    const { data: detail, error: loadError, reload } = usePolling(() => api.plan(plan.workspace, plan.id), 3000, key, onUnauthorized);
    const live = detail ?? plan;
    const status = planStatus(live);
    const [tab, setTab] = useState();
    const gone = (tab === "plan" && !detail?.text) || (tab === "workitems" && !workitems.length);
    const shown = gone ? "terminal" : tab ?? (live.live || !detail?.text ? "terminal" : "plan");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState();
    const path = planTerminal(live);
    /** Runs a button's request; returns whether it worked. */
    const act = async (action) => {
        setBusy(true);
        setError(undefined);
        try {
            await action();
            onChanged();
            return true;
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            return false;
        }
        finally {
            setBusy(false);
        }
    };
    const resume = async () => {
        if (await act(() => api.resumePlan(live)))
            void reload();
    };
    const remove = async () => {
        const what = live.live ? "Stop the session and delete" : "Delete";
        if (!confirm(`${what} the plan "${live.topic}"? Its agent conversation can no longer be resumed from the UI.`))
            return;
        if (await act(() => api.deletePlan(live)))
            onClose();
    };
    return (_jsx(SidePanel, { "aria-label": "Plan", children: _jsxs("div", { className: "flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pt-5", children: [_jsxs("div", { className: "grid gap-2.5", children: [_jsxs("div", { className: "flex items-start gap-2", children: [_jsxs("h2", { className: "min-w-0 flex-1 text-[22px] leading-[1.3] font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]", children: [_jsx("span", { className: "mr-2 inline-flex align-[-0.1em] text-muted-foreground [&>svg]:size-[18px]", children: _jsx(IconFileText, {}) }), live.topic || live.id] }), _jsx(Button, { variant: "ghost", size: "icon", className: "-mt-0.5 -mr-2 shrink-0", "aria-label": "Close", onClick: onClose, children: _jsx(IconPanelRightClose, {}) })] }), live.summary && _jsx(Muted, { children: live.summary }), _jsx("div", { className: "flex flex-wrap items-center gap-1.5", children: _jsx(Badge, { variant: status === "working" ? "good" : status === "waiting" ? "wait" : "outline", children: planLabel(status) }) }), (error ?? loadError) && _jsx(ErrorText, { children: error ?? loadError })] }), _jsxs(Tabs, { value: shown, activationMode: "manual", onValueChange: (value) => setTab(value), className: "min-h-[420px] flex-1 gap-3", children: [_jsxs("div", { className: "flex items-end gap-2 border-b border-border", children: [_jsxs(TabsList, { className: "min-w-0 flex-1 border-b-0", children: [_jsxs(TabsTrigger, { value: "terminal", children: [_jsx(IconTerminalSquare, {}), "Terminal"] }), detail?.text && (_jsxs(TabsTrigger, { value: "plan", children: [_jsx(IconFileText, {}), "Plan"] })), workitems.length > 0 && (_jsxs(TabsTrigger, { value: "workitems", children: [_jsx(IconListTree, {}), "Workitems", _jsx(Badge, { children: workitems.length })] }))] }), _jsxs(Button, { variant: "ghost", className: "mb-1.5 shrink-0 text-destructive hover:text-destructive", onClick: () => void remove(), disabled: busy, children: [_jsx(IconTrash, {}), "Delete"] })] }), _jsx(TabsContent, { value: "terminal", className: "flex min-h-0 flex-col pb-4", children: live.live ? (_jsx(Terminal, { path: path }, path)) : (_jsxs("div", { className: cn("brief", scroll, prose), children: [_jsx("p", { children: "The session has ended. Resume continues the same agent conversation in the repo." }), _jsx(Button, { variant: "primary", className: "mb-3", onClick: () => void resume(), disabled: busy, children: "Resume" }), detail?.prompt && (_jsxs(_Fragment, { children: [_jsx("h3", { children: "Started with" }), _jsx(Markdown, { remarkPlugins: [remarkGfm], children: detail.prompt })] }))] })) }), detail?.text && (_jsx(TabsContent, { value: "plan", className: cn("brief", scroll, prose), children: _jsx(Markdown, { remarkPlugins: [remarkGfm], children: detail.text }) })), workitems.length > 0 && (_jsx(TabsContent, { value: "workitems", className: scroll, children: _jsx(Children, { items: workitems, onSelect: onSelect, onDone: onItemsChanged }) }))] })] }) }));
}
