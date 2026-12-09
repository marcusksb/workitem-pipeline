import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from "react";
import { api, itemTerminal } from "./api";
import { AgentStatus } from "./AgentStatus";
import { boardLabel, boardOfWorkspace, isBlocked, KIND_ICONS, openDependencies, shownBoard, stageLabel, stageTitle, stripFrontmatter } from "./boardState";
import { AgentActions } from "./AgentActions";
import { BriefEditor } from "./BriefEditor";
import { BriefView } from "./BriefView";
import { Children } from "./Children";
import { Dependencies } from "./Dependencies";
import { PrActions } from "./PrActions";
import { PrConversation } from "./PrConversation";
import { PrStatus } from "./PrStatus";
import { StageActions } from "./StageActions";
import { Files } from "./Files";
import { Runs } from "./Runs";
import { FollowUps } from "./FollowUps";
import { FollowUpsChip } from "./FollowUpsChip";
import { Info } from "./Info";
import { IssueBadge } from "./LinkBadges";
import { ActionBar, ErrorText, Muted, prose, scroll, SidePanel } from "./parts";
import { STAGE_DOT } from "./tone";
import { Terminal } from "./Terminal";
import { usePolling } from "./usePolling";
import { useRun } from "./useRun";
import { IconBoard, IconBot, IconCheck, IconFileText, IconFolder, IconGitPullRequest, IconInfo, IconListChecks, IconLink, IconListTree, IconMessage, IconPanelRightClose, IconPencil, IconTerminalSquare, IconTrash, IconUnlock, IconDollar, } from "./icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
/** Shown while the item waits at a gate: discuss the brief, or approve it. */
function GateBar({ item, gate, runner: { busy, run }, onDiscuss }) {
    return (_jsxs("div", { className: "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-[15px]", children: [_jsx("span", { className: "text-primary", children: _jsx(IconInfo, {}) }), _jsxs("span", { className: "min-w-0 flex-1", children: ["Waiting for your decision. Approve moves it to ", stageLabel(gate.approve_to), "."] }), onDiscuss && (_jsxs(Button, { disabled: busy, onClick: onDiscuss, children: [_jsx(IconMessage, {}), "Discuss brief"] })), _jsxs(Button, { variant: "primary", disabled: busy, onClick: () => run(gate.label, () => api.approve(item)), children: [_jsx(IconCheck, {}), gate.label] })] }));
}
/** Shown while the item is blocked: why, a button that clears it, and one that starts an agent session when none runs. */
function BlockedBar({ item, runner: { busy, run }, onStartAgent }) {
    const reason = item.agent_status.replace(/^blocked:?\s*/, "");
    return (_jsxs("div", { className: "flex flex-wrap items-start gap-x-3 gap-y-2 rounded-lg border border-blocked/30 bg-blocked/5 px-3 py-2.5 text-[15px]", children: [_jsx("span", { className: "flex h-7 items-center text-blocked", children: _jsx(IconInfo, {}) }), _jsxs("span", { className: "min-w-0 flex-1 py-1 leading-5 [overflow-wrap:anywhere]", children: [_jsx("span", { className: "font-medium text-blocked", children: "Blocked" }), reason && _jsxs(_Fragment, { children: [" \u00B7 ", reason] })] }), onStartAgent && (_jsxs(Button, { disabled: busy, onClick: onStartAgent, children: [_jsx(IconBot, {}), "Start agent"] })), _jsxs(Button, { disabled: busy, onClick: () => run("Clear blocked", () => api.clearBlocked(item)), children: [_jsx(IconUnlock, {}), "Clear"] })] }));
}
/** Stage, board (click to show it), issue and PR of the item, as the pills the card uses, then the agent status unless blocked, then `children`. */
function Properties({ item, pipelines, onBoard, children }) {
    return (_jsxs("div", { className: "flex min-w-0 flex-wrap items-center gap-1.5 *:max-w-full", children: [_jsxs(Badge, { children: [_jsx("span", { className: cn("size-2 shrink-0 rounded-full", STAGE_DOT[item.stage] ?? "bg-muted-foreground"), "aria-hidden": "true" }), _jsx("span", { className: "truncate capitalize", children: stageTitle(item, pipelines) })] }), _jsx(Badge, { asChild: true, children: _jsxs("button", { type: "button", className: "cursor-pointer hover:underline", title: boardOfWorkspace(pipelines, item.workspace, item.board)?.pipeline?.repo ?? undefined, onClick: () => onBoard(shownBoard(item, pipelines)), children: [_jsx(IconBoard, {}), _jsx("span", { className: "truncate", children: boardLabel(pipelines, item.workspace, item.board) })] }) }), _jsx(IssueBadge, { item: item }), _jsx(PrStatus, { item: item }), !isBlocked(item) && _jsx(AgentStatus, { item: { agent_status: item.agent_status, gate: null, approved: item.approved, review: item.review } }), children] }));
}
export function DetailPanel({ item, items, pipelines, onSelect, tab: routeTab, onTab, onBoard, onClose, onEditingChange, onUnauthorized }) {
    const key = `${item.workspace}/${item.dir}`;
    const { data: detail, error, reload, } = usePolling(() => api.detail(item.workspace, item.dir), 3000, key, onUnauthorized);
    const live = detail ?? item;
    const runner = useRun(() => void reload());
    /** The body the editor started from; set while the brief is being edited. */
    const [editing, setEditing] = useState();
    /** False once the panel is gone; App keys it per item, so switching items unmounts it. */
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    const family = items.filter((i) => i.workspace === item.workspace);
    const children = family.filter((i) => i.parent === item.dir);
    const blockedChildren = children.filter(isBlocked).length;
    const waitsOn = openDependencies(live, items, pipelines).length;
    /** A blocked parent without a session is most likely held up by its children (the features board's watcher blocks it for them). */
    const tab = routeTab ?? (!live.session && isBlocked(live) && blockedChildren > 0 ? "children" : live.session || isBlocked(live) ? "terminal" : "brief");
    const kindIcon = KIND_ICONS[live.kind.trim().toLowerCase()];
    const path = itemTerminal(item.workspace, item.dir);
    const edit = () => {
        if (!detail)
            return;
        setEditing(stripFrontmatter(detail.content));
    };
    const remove = () => runner.run("Remove", async () => {
        const { worktree_left } = await api.remove(live);
        if (worktree_left)
            throw new Error(`Workitem removed, but the worktree stays: ${worktree_left}`);
    }, `Remove workitem "${live.title}"?\nThe agent session is stopped, and the worktree and workitem folder are deleted. This cannot be recovered. Branch and PR stay.`);
    const startAgent = () => runner.run("Start session", async () => {
        await api.startSession(live);
        if (mounted.current)
            onTab("terminal");
    });
    const discuss = () => runner.run("Discuss brief", async () => {
        await api.discussBrief(live);
        if (mounted.current)
            onTab("terminal");
    });
    return (_jsx(SidePanel, { "aria-label": "Workitem", children: _jsxs("div", { className: "flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pt-5", children: [_jsxs("div", { className: "grid gap-2.5", children: [_jsxs("div", { className: "flex items-start gap-2", children: [_jsxs("h2", { className: "min-w-0 flex-1 text-[22px] leading-[1.3] font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]", children: [kindIcon && (_jsx("span", { className: "mr-2", "aria-hidden": "true", children: kindIcon })), live.title] }), _jsx(Button, { variant: "ghost", size: "icon", className: "-mt-0.5 -mr-2 shrink-0", "aria-label": "Close", onClick: onClose, children: _jsx(IconPanelRightClose, {}) })] }), _jsx(Properties, { item: live, pipelines: pipelines, onBoard: onBoard, children: _jsx(FollowUpsChip, { followUps: live.follow_ups, onClick: () => onTab("follow-ups") }) }), isBlocked(live) && _jsx(BlockedBar, { item: live, runner: runner, onStartAgent: live.session ? undefined : startAgent }), live.gate && _jsx(GateBar, { item: live, gate: live.gate, runner: runner, onDiscuss: live.session ? undefined : discuss }), _jsx(StageActions, { item: live, onDone: () => void reload(), onSession: () => mounted.current && onTab("terminal") }), runner.error && _jsx(ErrorText, { children: runner.error }), error && _jsx(ErrorText, { children: error })] }), _jsxs(Tabs, { value: tab, activationMode: "manual", onValueChange: (value) => onTab(value), className: "min-h-[420px] flex-1 gap-3", children: [_jsxs("div", { className: "flex items-end gap-2 border-b border-border", children: [_jsxs(TabsList, { className: "min-w-0 flex-1 flex-wrap border-b-0", children: [_jsxs(TabsTrigger, { value: "brief", children: [_jsx(IconFileText, {}), "Brief"] }), _jsxs(TabsTrigger, { value: "info", children: [_jsx(IconInfo, {}), "Info"] }), _jsxs(TabsTrigger, { value: "follow-ups", children: [_jsx(IconListChecks, {}), "Follow-ups", live.follow_ups.length > 0 && _jsx(Badge, { variant: "wait", children: live.follow_ups.length })] }), _jsxs(TabsTrigger, { value: "files", children: [_jsx(IconFolder, {}), "Files"] }), live.pr && (_jsxs(TabsTrigger, { value: "pr", children: [_jsx(IconGitPullRequest, {}), "PR"] })), _jsxs(TabsTrigger, { value: "dependencies", children: [_jsx(IconLink, {}), "Depends on", waitsOn > 0 && _jsx(Badge, { variant: "wait", children: waitsOn })] }), children.length > 0 && (_jsxs(TabsTrigger, { value: "children", children: [_jsx(IconListTree, {}), "Children", blockedChildren > 0 && _jsx(Badge, { variant: "danger", children: blockedChildren })] })), _jsxs(TabsTrigger, { value: "terminal", children: [_jsx(IconTerminalSquare, {}), "Terminal"] }), _jsxs(TabsTrigger, { value: "costs", children: [_jsx(IconDollar, {}), "Costs"] })] }), _jsxs("div", { className: "mb-1.5 flex shrink-0", children: [!live.session && (_jsx(Button, { variant: "ghost", size: "icon", className: "[&_svg:not([class*='size-'])]:size-4", "aria-label": "Start agent session", title: "Start agent session", disabled: runner.busy, onClick: startAgent, children: _jsx(IconBot, {}) })), _jsx(Button, { variant: "ghost", size: "icon", className: "text-destructive hover:text-destructive [&_svg:not([class*='size-'])]:size-4", "aria-label": "Remove", title: "Remove workitem", disabled: runner.busy, onClick: remove, children: _jsx(IconTrash, {}) })] })] }), _jsx(TabsContent, { value: "brief", className: "flex min-h-0 flex-col", children: editing !== undefined ? (_jsx(BriefEditor, { item: live, base: editing, onDirtyChange: onEditingChange, onClose: (saved) => {
                                    setEditing(undefined);
                                    if (saved)
                                        void reload();
                                } })) : (_jsxs("div", { className: cn("brief", scroll, prose), children: [_jsxs(ActionBar, { children: [!live.session && (_jsxs(Button, { disabled: runner.busy, onClick: discuss, children: [_jsx(IconMessage, {}), "Discuss brief"] })), _jsxs(Button, { disabled: runner.busy || !detail, onClick: edit, children: [_jsx(IconPencil, {}), "Edit"] })] }), detail ? _jsx(BriefView, { item: live, body: stripFrontmatter(detail.content), onSaved: () => void reload() }) : _jsx(Muted, { children: "Loading\u2026" })] })) }), _jsx(TabsContent, { value: "follow-ups", className: scroll, children: detail ? _jsx(FollowUps, { item: live, content: detail.content, onSaved: () => void reload() }) : _jsx(Muted, { children: "Loading\u2026" }) }), _jsx(TabsContent, { value: "info", className: scroll, children: detail ? _jsx(Info, { item: live, content: detail.content, onSaved: () => void reload(), onDirtyChange: onEditingChange }) : _jsx(Muted, { children: "Loading\u2026" }) }), _jsx(TabsContent, { value: "costs", className: scroll, children: _jsx(Runs, { item: live, onUnauthorized: onUnauthorized }) }), _jsx(TabsContent, { value: "files", className: "flex min-h-0 flex-col", children: _jsx(Files, { item: live, onUnauthorized: onUnauthorized }) }), live.pr && (_jsxs(TabsContent, { value: "pr", className: cn("brief", scroll, prose), children: [_jsx(PrActions, { item: live }), live.review?.state === "open" && live.review.failed.length > 0 && (_jsxs("div", { className: "mb-3", children: [_jsx("strong", { children: "Failing checks" }), _jsx("ul", { className: "mt-1 text-destructive", children: live.review.failed.map((name) => (_jsx("li", { children: _jsxs("a", { href: `${live.pr}/checks`, target: "_blank", rel: "noreferrer", children: [name, " \u2197"] }) }, name))) })] })), _jsx(PrConversation, { item: live, onUnauthorized: onUnauthorized })] })), _jsx(TabsContent, { value: "dependencies", className: scroll, children: _jsx(Dependencies, { item: live, items: items, pipelines: pipelines, onSelect: onSelect, onSaved: () => void reload() }) }), children.length > 0 && (_jsx(TabsContent, { value: "children", className: scroll, children: _jsx(Children, { items: children, onSelect: onSelect, onDone: () => void reload() }) })), _jsxs(TabsContent, { value: "terminal", className: "flex min-h-0 flex-col pb-4", children: [_jsx(AgentActions, { item: live, onDone: () => void reload() }), live.session && _jsx(Terminal, { path: path })] })] })] }) }));
}
