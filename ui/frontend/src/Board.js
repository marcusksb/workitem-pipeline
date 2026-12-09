import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { api } from "./api";
import { AgentStatus } from "./AgentStatus";
import { boardNames, boardProblems, byStage, cardChildren, stageTitle, columnsFor, isBlocked, isWaiting, isWorking, itemKey, KIND_ICONS, needsApproval, boardLabel, openDependencies, orderFor, pauseState, stageProblems, treeOrder, UNKNOWN_STAGE } from "./boardState";
import { BoardProblemsPanel } from "./BoardProblems";
import { Choice, Dialog, DialogForm } from "./Dialog";
import { FollowUpsChip } from "./FollowUpsChip";
import { LinkBadges } from "./LinkBadges";
import { PrStatus } from "./PrStatus";
import { IconAlert, IconBoard, IconPause, IconPlay, IconSettings, IconTrash } from "./icons";
import { ErrorText, Muted } from "./parts";
import { StageSource } from "./StageSource";
import { STAGE_DOT } from "./tone";
import { useRun } from "./useRun";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
/** Removes the items of a final column, one by one, the same way as "Remove workitem". A dialog
 * picks which: by default only those without open follow-ups, so the ones with work left stay. */
function ClearColumn({ items, runner: { busy, run } }) {
    const [open, setOpen] = useState(false);
    const [all, setAll] = useState(false);
    const withoutFollowUps = items.filter((item) => item.follow_ups.length === 0);
    const chosen = all ? items : withoutFollowUps;
    const clear = async () => {
        const problems = [];
        for (const item of chosen) {
            try {
                const { worktree_left } = await api.remove(item);
                if (worktree_left)
                    problems.push(`${item.title}: worktree stays: ${worktree_left}`);
            }
            catch (e) {
                problems.push(`${item.title}: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
        if (problems.length)
            throw new Error(problems.join("\n"));
    };
    const submit = (event) => {
        event.preventDefault();
        setOpen(false);
        run("Clear", clear);
    };
    return (_jsxs(_Fragment, { children: [_jsx(Button, { variant: "ghost", size: "icon", className: "size-6", disabled: busy, title: "Remove workitems in this column", "aria-label": "Clear", onClick: () => {
                    setAll(false);
                    setOpen(true);
                }, children: _jsx(IconTrash, {}) }), open && (_jsx(Dialog, { title: "Clear column", onClose: () => setOpen(false), children: _jsxs(DialogForm, { onSubmit: submit, children: [_jsxs(Choice, { children: [_jsx("input", { type: "radio", name: "clear", checked: !all, onChange: () => setAll(false) }), "Only workitems without follow-ups (", withoutFollowUps.length, ")"] }), _jsxs(Choice, { children: [_jsx("input", { type: "radio", name: "clear", checked: all, onChange: () => setAll(true) }), "All workitems (", items.length, ")"] }), _jsx(Muted, { children: "Their agent sessions are stopped, and their worktrees and workitem folders are deleted. This cannot be recovered. Branches and PRs stay." }), _jsxs(Button, { type: "submit", variant: "danger", disabled: chosen.length === 0, children: ["Remove ", chosen.length, " workitem", chosen.length === 1 ? "" : "s"] })] }) }))] }));
}
/** Pauses or resumes the watchers of a column in every workspace that has them. Running scripts and sessions go on. */
function PauseColumn({ workspaces, board, stage, label, paused, runner: { busy, run } }) {
    const toggle = () => run(paused ? "Resume" : "Pause", () => Promise.all(workspaces.map((workspace) => api.pauseStage(workspace, board, stage, !paused))));
    return (_jsx(Button, { variant: "ghost", size: "icon", className: "size-6", disabled: busy, title: paused ? "Resume this column's watchers" : "Pause this column's watchers: nothing new starts here until you resume", "aria-label": `${paused ? "Resume" : "Pause"} ${label}`, onClick: toggle, children: paused ? _jsx(IconPlay, {}) : _jsx(IconPause, {}) }));
}
/** How many dependencies are not merged yet; a click opens the item's Depends on tab. */
function DependencyBadge({ count, onOpen }) {
    return (_jsx(Badge, { asChild: true, className: "chip waits-on cursor-pointer border-dashed hover:text-foreground", children: _jsxs("button", { title: `Waits until ${count === 1 ? "1 dependency is" : `${count} dependencies are`} merged`, onClick: (event) => {
                event.stopPropagation();
                onOpen();
            }, children: ["depends on ", count] }) }));
}
/** `where`: board and stage of a child shown under its parent outside its own column. `boardHeader`: a header section naming the
 * board, for cards shown away from their board. */
export function Card({ item, selected, onSelect, showWorkspace, waitsOn, onDependencies, onFollowUps, onParent, where, boardHeader, depth = 0 }) {
    const icon = KIND_ICONS[item.kind.trim().toLowerCase()];
    return (_jsxs("div", { style: depth ? { marginLeft: depth * 16 } : undefined, className: cn("card flex w-full cursor-pointer flex-col gap-2 rounded-lg border border-border bg-card px-3 py-2.5 text-left shadow-[0_1px_2px_rgb(16_24_40/0.04)] outline-none hover:border-primary/35 focus-visible:ring-[3px] focus-visible:ring-ring/30", "group-data-[view=list]/board:flex-row group-data-[view=list]/board:flex-wrap group-data-[view=list]/board:items-center group-data-[view=list]/board:gap-x-3 group-data-[view=list]/board:gap-y-1 group-data-[view=list]/board:py-2", depth > 0 && "w-auto border-l-[3px]", isBlocked(item) ? "blocked border-blocked/75 inset-ring inset-ring-blocked/75 bg-[color-mix(in_srgb,var(--blocked)_3%,var(--card))]" : isWaiting(item) ? "waiting border-waiting/75 inset-ring inset-ring-waiting/75" : needsApproval(item) && "border-gate/35 inset-ring inset-ring-gate/35", isWorking(item) && "working", selected && "selected bg-[color-mix(in_srgb,var(--primary)_12%,var(--card))]"), role: "button", tabIndex: 0, onClick: onSelect, onKeyDown: (event) => {
            if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                onSelect();
            }
        }, children: [boardHeader && (_jsxs("div", { className: "-mx-3 -mt-2.5 flex min-w-0 items-center gap-1.5 border-b border-border px-3 py-1.5 text-xs text-muted-foreground group-data-[view=list]/board:-mt-2 group-data-[view=list]/board:basis-[calc(100%+1.5rem)]", children: [_jsx("span", { className: "flex size-4 flex-none items-center justify-center rounded-[4px]", style: { color: boardHeader.color, backgroundColor: `color-mix(in srgb, ${boardHeader.color} 16%, transparent)` }, children: _jsx(IconBoard, {}) }), _jsx("span", { className: "truncate", title: boardHeader.label, children: boardHeader.label })] })), _jsxs("div", { className: "text-[15.5px] leading-[1.4] font-medium [overflow-wrap:anywhere] group-data-[view=list]/board:order-1 group-data-[view=list]/board:min-w-0 group-data-[view=list]/board:flex-[1_1_240px]", children: [icon && _jsx("span", { className: "mr-1.5 text-sm leading-none", title: item.kind, children: icon }), item.title] }), _jsxs("div", { className: "flex min-w-0 flex-wrap gap-1 *:max-w-full group-data-[view=list]/board:order-2", children: [_jsx(Badge, { children: item.kind }), showWorkspace && (_jsx(Badge, { title: item.workspace, children: _jsx("span", { className: "truncate", children: item.workspace }) })), where && (_jsx(Badge, { title: where, children: _jsx("span", { className: "truncate", children: where }) })), _jsx(LinkBadges, { item: item, pr: false, onParent: onParent }), waitsOn.length > 0 && _jsx(DependencyBadge, { count: waitsOn.length, onOpen: onDependencies }), _jsx(FollowUpsChip, { followUps: item.follow_ups, onClick: onFollowUps }), !!item.unpushed && (_jsxs(Badge, { title: "Commits in the worktree that are not on any remote", children: [item.unpushed, " unpushed"] }))] }), _jsxs("div", { className: "flex min-w-0 items-center gap-2 empty:hidden group-data-[view=list]/board:contents", children: [_jsx(AgentStatus, { item: item, className: "group-data-[view=list]/board:order-4 group-data-[view=list]/board:max-w-[320px]" }), _jsx(PrStatus, { item: item, className: "ml-auto flex-none group-data-[view=list]/board:order-3 group-data-[view=list]/board:ml-0" })] })] }));
}
/**
 * A stage: header (dot, name, problems, count, info, pause, clear) and its cards.
 */
function Column({ name, label, final, items, board, pause, problems, onInspect, onChanged, children }) {
    const clear = useRun(onChanged);
    const pauser = useRun(onChanged);
    const errors = [
        ["pause", pauser.error],
        ["clear", clear.error],
    ].filter(([, error]) => error);
    return (_jsxs("section", { className: "column flex min-h-[120px] flex-col gap-1.5 rounded-[10px] bg-[color-mix(in_srgb,var(--foreground)_4%,var(--background))] p-1.5 group-data-[view=list]/board:min-h-0", "data-stage": name, children: [_jsxs("h2", { className: "sticky -top-4 z-[1] flex min-h-8 items-center gap-2 bg-inherit pl-1.5 text-[15px] font-semibold capitalize", children: [_jsx("span", { className: cn("size-2 flex-none rounded-full", name === UNKNOWN_STAGE ? "bg-blocked" : (STAGE_DOT[name] ?? "bg-muted-foreground")), "aria-hidden": "true" }), _jsx("span", { className: "min-w-0 truncate", title: label, children: label }), problems.length > 0 && (_jsx("span", { className: "flex-none text-blocked", role: "img", title: problems.join("\n"), "aria-label": `${label} problems: ${problems.join("; ")}`, children: _jsx(IconAlert, {}) })), pause.paused && _jsx(Badge, { children: "Paused" }), _jsx("span", { className: "text-xs font-normal text-muted-foreground", children: items.length }), _jsxs("span", { className: "ml-auto flex items-center", children: [name !== UNKNOWN_STAGE && (_jsx(Button, { variant: "ghost", size: "icon", className: "size-6", title: "Stage settings", "aria-label": `${label} settings`, onClick: onInspect, children: _jsx(IconSettings, {}) })), pause.workspaces.length > 0 && _jsx(PauseColumn, { workspaces: pause.workspaces, board: board, stage: name, label: label, paused: pause.paused, runner: pauser }), final && items.length > 0 && _jsx(ClearColumn, { items: items, runner: clear })] })] }), _jsxs("div", { className: cn("flex flex-col gap-1.5", pause.paused && "[&>:not(p)]:opacity-55"), children: [errors.map(([source, error]) => (_jsx(ErrorText, { className: "text-xs", children: error }, source))), children] })] }));
}
export function Board({ items, pipelines, workspaces, board, view, selected, onSelect, showWorkspace, sessions, onChanged }) {
    const names = boardNames(pipelines, workspaces);
    const active = board && names.includes(board) ? board : (names[0] ?? "");
    const columns = byStage(items, pipelines, active);
    const shown = columnsFor(pipelines, workspaces, active);
    if (pipelines && columns[UNKNOWN_STAGE].length)
        shown.push({ name: UNKNOWN_STAGE, label: UNKNOWN_STAGE, final: false });
    const problems = boardProblems(pipelines, workspaces, active, shown);
    const [inspected, setInspected] = useState();
    const card = (item, depth = 0, where) => {
        const parent = item.parent ? items.find((p) => p.workspace === item.workspace && p.dir === item.parent) : undefined;
        return (_jsx(Card, { item: item, depth: depth, where: where, selected: selected === itemKey(item), onSelect: () => onSelect(item), showWorkspace: showWorkspace, waitsOn: openDependencies(item, items, pipelines), onDependencies: () => onSelect(item, "dependencies"), onFollowUps: () => onSelect(item, "follow-ups"), onParent: parent ? () => onSelect(parent) : undefined }, itemKey(item)));
    };
    return (_jsxs(_Fragment, { children: [problems.map((found) => (_jsx(BoardProblemsPanel, { found: found, board: active, boardLabel: boardLabel(pipelines, found.workspace, active), sessions: sessions ?? [], showWorkspace: workspaces.length > 1 }, found.workspace))), _jsx("div", { "data-view": view, className: cn("board group/board gap-2.5", view === "list" ? "list flex flex-col" : "grid auto-cols-[minmax(240px,1fr)] grid-flow-col"), children: shown.map(({ name, label, final }) => {
                    const inColumn = columns[name] ?? [];
                    const pause = pauseState(pipelines, workspaces, active, name);
                    return (_jsx(Column, { name: name, label: label, final: final, items: inColumn, board: active, pause: pause, problems: stageProblems(pipelines, workspaces, active, name), onInspect: () => setInspected({ name, label }), onChanged: onChanged, children: treeOrder(inColumn, orderFor(pipelines, workspaces, active, name)).flatMap(({ item, depth }) => [
                            card(item, depth),
                            ...cardChildren(item, items).map((child) => card(child, depth + 1, `${boardLabel(pipelines, child.workspace, child.board)} · ${stageTitle(child, pipelines)}`)),
                        ]) }, name));
                }) }), inspected && _jsx(StageSource, { ...inspected, stage: inspected.name, board: active, workspaces: workspaces, onClose: () => setInspected(undefined) })] }));
}
