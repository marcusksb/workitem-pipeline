import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { api } from "./api";
import { Choice, Dialog, DialogForm, Field } from "./Dialog";
import { ErrorText, Muted } from "./parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
/** The "What runs" tab to show: the chosen one while the stage has it, else the first it has; undefined when it has none. */
export function shownTab(chosen, has) {
    if (chosen && has[chosen])
        return chosen;
    return ["prose", "script", "actions"].find((tab) => has[tab]);
}
function File({ source }) {
    const where = [source.origin, source.note].filter(Boolean).join(", ");
    return (_jsxs("div", { className: "grid gap-1.5", children: [_jsxs("p", { className: "flex flex-wrap items-center gap-2", children: [_jsx("strong", { className: "text-[15px]", children: source.name }), source.path && (_jsx("code", { className: "font-mono text-[14px] [overflow-wrap:anywhere] text-muted-foreground", title: source.path, children: source.path })), where && _jsx(Badge, { children: where })] }), source.error ? (_jsx(ErrorText, { children: source.error })) : (_jsx("pre", { className: "max-h-[55vh] overflow-auto rounded-md border border-border bg-muted p-2.5 font-mono text-[14px] whitespace-pre", children: source.content }))] }));
}
/** A configured stage action (decision 89): when it shows, what it asks and passes, and what it runs. */
function Action({ action }) {
    const when = Object.entries(action.when);
    return (_jsxs("section", { className: "grid gap-1.5", "aria-label": action.label, children: [_jsx("strong", { className: "text-[15px]", children: action.label }), _jsxs("p", { className: "flex flex-wrap items-center gap-2", children: [_jsx("span", { className: "text-muted-foreground", children: "Shown when" }), when.length ? when.map(([key, value]) => _jsx(Badge, { className: "font-mono", children: `${key}: ${value}` }, key)) : _jsx("span", { children: "always" })] }), action.confirm && _jsxs(Muted, { children: ["Asks first: ", action.confirm] }), action.args.length > 0 && (_jsxs(Muted, { children: ["Arguments: ", _jsx("code", { className: "font-mono", children: action.args.join(" ") })] })), action.model && _jsxs(Muted, { children: ["Model: ", action.model] }), _jsx(File, { source: action.source })] }));
}
/** A stage's model and issue requirement (decision 76); the backend checks the board before it writes. */
function Settings({ workspace, board, stage, sources, onSaved }) {
    const [model, setModel] = useState(sources.model ?? "");
    const [requireIssue, setRequireIssue] = useState(sources.require_issue);
    const [error, setError] = useState();
    const [busy, setBusy] = useState(false);
    const save = async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(undefined);
        try {
            await api.updateStage(workspace, board, stage, { model, require_issue: requireIssue });
            onSaved();
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        setBusy(false);
    };
    return (_jsxs(DialogForm, { onSubmit: save, children: [_jsx(Field, { label: "Model", children: _jsx(Input, { value: model, onChange: (e) => setModel(e.target.value), placeholder: "agent default", spellCheck: false }) }), _jsxs(Choice, { children: [_jsx("input", { type: "checkbox", checked: requireIssue, onChange: (e) => setRequireIssue(e.target.checked) }), "Require a linked issue to enter this stage"] }), _jsxs(Muted, { children: ["Other entry rules, the order of the stages, handlers and watchers are edited in boards/", board, ".json in the workspace folder."] }), _jsx(Button, { type: "submit", variant: "primary", disabled: busy, children: "Save" }), error && _jsx(ErrorText, { children: error })] }));
}
/** A stage's settings, and what it runs, read-only: its watch scripts, its handler skill (or inline prompt), on the PR stage the fixer skills, and its actions. */
export function StageSource({ label, stage, board, workspaces, onClose }) {
    const [workspace, setWorkspace] = useState(workspaces[0]);
    const [sources, setSources] = useState();
    const [error, setError] = useState();
    const [view, setView] = useState("settings");
    const [tab, setTab] = useState();
    useEffect(() => {
        setSources(undefined);
        setError(undefined);
        api.stageSource(workspace, board, stage).then(setSources, (e) => setError(e instanceof Error ? e.message : String(e)));
    }, [workspace, board, stage]);
    const hasScript = !!sources?.scripts.length;
    const hasProse = !!sources?.prose || !!sources?.fixers.length;
    const hasActions = !!sources?.actions.length;
    const shown = shownTab(tab, { prose: hasProse, script: hasScript, actions: hasActions });
    return (_jsxs(Dialog, { title: `${label}: stage`, onClose: onClose, className: "max-w-[760px]", children: [workspaces.length > 1 && (_jsx(NativeSelect, { className: "w-auto", value: workspace, onChange: (e) => setWorkspace(e.target.value), "aria-label": "Workspace", children: workspaces.map((name) => _jsx("option", { children: name }, name)) })), _jsx(Tabs, { value: view, onValueChange: (value) => setView(value), children: _jsxs(TabsList, { children: [_jsx(TabsTrigger, { value: "settings", children: "Settings" }), _jsx(TabsTrigger, { value: "runs", children: "What runs" })] }) }), error && _jsx(ErrorText, { children: error }), !sources && !error && _jsx(Muted, { children: "Loading\u2026" }), sources && view === "settings" && (_jsx(Settings, { workspace: workspace, board: board, stage: stage, sources: sources, onSaved: onClose }, workspace)), sources && view === "runs" && (_jsxs(_Fragment, { children: [_jsx(Tabs, { value: shown ?? "", onValueChange: (value) => setTab(value), children: _jsxs(TabsList, { children: [_jsx(TabsTrigger, { value: "prose", disabled: !hasProse, children: "Skill / prompt" }), _jsx(TabsTrigger, { value: "script", disabled: !hasScript, children: "Script" }), _jsx(TabsTrigger, { value: "actions", disabled: !hasActions, children: "Actions" })] }) }), shown === "prose" && sources.prose && _jsx(File, { source: sources.prose }), shown === "prose" && sources.fixers.map((fixer) => _jsx(File, { source: fixer }, fixer.name)), shown === "script" && sources.scripts.map((script, i) => _jsx(File, { source: script }, i)), shown === "actions" && (_jsxs(_Fragment, { children: [sources.actions.map((action) => _jsx(Action, { action: action }, action.label)), _jsxs(Muted, { children: ["Actions are edited in boards/", board, ".json in the workspace folder."] })] })), !shown && _jsx(Muted, { children: "This stage runs nothing." })] }))] }));
}
