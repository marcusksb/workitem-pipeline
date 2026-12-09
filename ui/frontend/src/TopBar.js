import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { boardLabel, boardOfWorkspace, repoName } from "./boardState";
import { BoardSettings } from "./BoardSettings";
import { IconMoon, IconPlus, IconSearch, IconSettings, IconSun } from "./icons";
import { useTheme } from "./theme";
import { NewWorkitemDialog } from "./Workspaces";
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
/** The bar above the board: which board and repo, Search, Board or List, New workitem, Board settings, and the light/dark toggle. */
export function TopBar({ workspace, pipelines, board, activeItems, view, onView, onSearch, error, creating, onCreating, onCreated, boardItems, onBoardChanged, onBoardDeleted, container }) {
    const [editing, setEditing] = useState(false);
    const theme = useTheme();
    const themeLabel = theme.dark ? "Switch to light mode" : "Switch to dark mode";
    const [draft, setDraft] = useState("");
    const pipeline = workspace && board ? boardOfWorkspace(pipelines, workspace.name, board)?.pipeline : undefined;
    const repo = pipeline?.repo;
    return (_jsxs("header", { className: "top-bar flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-5 py-2", children: [_jsxs("div", { className: "flex min-w-0 flex-[1_1_160px] items-baseline gap-2", children: [_jsx("h1", { className: "truncate text-sm font-semibold", children: activeItems ? "Active Items" : workspace && board ? boardLabel(pipelines, workspace.name, board) : (workspace?.name ?? "Workload") }), repo && (_jsx("span", { className: "truncate font-mono text-[13.5px] text-muted-foreground", title: repo, children: repoName(repo) }))] }), error && _jsx("span", { className: "text-[15px] text-destructive", children: error }), _jsxs(Button, { variant: "secondary", className: "h-[30px] gap-2 px-2 font-normal text-muted-foreground", onClick: onSearch, title: "Find a workitem by title, issue key or PR number", children: [_jsx(IconSearch, {}), "Search", _jsxs("kbd", { className: "rounded border border-border px-1 font-sans text-[13px]", children: [isMac ? "⌘" : "Ctrl+", "K"] })] }), (board || activeItems) && (_jsx("div", { role: "group", "aria-label": "View", className: "flex rounded-[7px] bg-muted p-0.5", children: ["board", "list"].map((v) => (_jsx(Button, { variant: "ghost", "aria-pressed": view === v, className: cn("h-[26px] px-2.5 capitalize hover:bg-transparent", view === v && "bg-card text-foreground shadow-xs hover:bg-card"), onClick: () => onView(v), children: v }, v))) })), workspace && board && (_jsxs(Button, { variant: "primary", className: "h-[30px] px-3", onClick: () => onCreating(true), children: [_jsx(IconPlus, {}), "New workitem"] })), pipeline && (_jsx(Button, { variant: "secondary", className: "size-[30px] p-0 text-muted-foreground", "aria-label": "Board settings", title: "Board settings: label, entry stage, sort order, issue project and reviewers; delete the board", onClick: () => setEditing(true), children: _jsx(IconSettings, {}) })), _jsx(Button, { variant: "secondary", className: "size-[30px] p-0 text-muted-foreground", "aria-label": themeLabel, title: themeLabel, onClick: theme.toggle, children: theme.dark ? _jsx(IconSun, {}) : _jsx(IconMoon, {}) }), editing && workspace && board && pipeline && (_jsx(BoardSettings, { workspace: workspace.name, board: board, pipeline: pipeline, items: boardItems, onClose: () => setEditing(false), onChanged: onBoardChanged, onDeleted: onBoardDeleted })), creating && workspace && board && (_jsx(NewWorkitemDialog, { workspace: workspace, pipelines: pipelines, board: board, input: draft, container: container, onInput: setDraft, onClose: () => onCreating(false), onCreated: () => {
                    onCreating(false);
                    setDraft("");
                    onCreated();
                } }))] }));
}
