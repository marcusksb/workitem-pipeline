import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { api } from "./api";
import { Dialog, DialogForm, Field } from "./Dialog";
import { ComposerCard, ComposerSelect, ComposerSend, ComposerText } from "./Composer";
import { canSend } from "./composerState";
import { boardLabel } from "./boardState";
import { ErrorText, Muted } from "./parts";
import { AGENT_KINDS } from "./types";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
/** The dialogs of a workspace: the sidebar and the top bar open them. */
export const trackerName = (tracker) => (tracker === "github" ? "GitHub Issues" : "Jira");
const message = (e) => (e instanceof Error ? e.message : String(e));
export function AddWorkspaceDialog({ onClose, onAdded }) {
    const [name, setName] = useState("");
    const [error, setError] = useState();
    const add = async (event) => {
        event.preventDefault();
        try {
            const workspace = await api.addWorkspace(name);
            onAdded(workspace.name);
        }
        catch (e) {
            setError(message(e));
        }
    };
    return (_jsx(Dialog, { title: "Add workspace", onClose: onClose, children: _jsxs(DialogForm, { onSubmit: add, children: [_jsx(Field, { label: "Name", children: _jsx(Input, { value: name, onChange: (e) => setName(e.target.value), placeholder: "content-delivery", pattern: "[A-Za-z0-9_-]+", required: true, autoFocus: true }) }), _jsxs(Muted, { children: ["Creates ~/.workitems-pipeline/workspaces/", name || "<name>", ". Add a board per repository next."] }), _jsx(Button, { type: "submit", variant: "primary", children: "Add" }), error && _jsx(ErrorText, { children: error })] }) }));
}
export const agentLabel = (agent) => (agent.command ? `${agent.kind} (${agent.command})` : agent.kind);
/** `kind` and `command` as the API takes them; an empty kind is none. */
const agentOf = (kind, command) => (kind ? { kind, command: command.trim() || undefined } : null);
/** Kind and executable of an agent (decision 56). With `fallback`, an empty kind means that default. */
function AgentFields(props) {
    const installed = (kind) => props.settings?.kinds.find((k) => k.kind === kind)?.installed;
    return (_jsxs(_Fragment, { children: [_jsx(Field, { label: "Agent", children: _jsxs(NativeSelect, { value: props.kind, onChange: (e) => {
                        // An executable belongs to its kind; another kind starts with its own CLI.
                        props.onCommand("");
                        props.onKind(e.target.value);
                    }, autoFocus: true, children: [props.fallback !== undefined && _jsxs("option", { value: "", children: ["Default (", props.fallback, ")"] }), AGENT_KINDS.map((kind) => (_jsx("option", { value: kind, children: installed(kind) === false ? `${kind} (not found on PATH)` : kind }, kind)))] }) }), props.kind && (_jsx(Field, { label: "Executable", children: _jsx(Input, { value: props.command, onChange: (e) => props.onCommand(e.target.value), placeholder: props.kind }) }))] }));
}
export function SettingsDialog({ workspace, onClose, onSaved }) {
    const [kind, setKind] = useState(workspace.agent?.kind ?? "");
    const [command, setCommand] = useState(workspace.agent?.command ?? "");
    const [settings, setSettings] = useState();
    const [editingDefault, setEditingDefault] = useState(false);
    const [tracker, setTracker] = useState(workspace.issue_tracker);
    const [account, setAccount] = useState(workspace.github_account ?? "");
    const [context, setContext] = useState(workspace.bkt_context ?? "");
    const [error, setError] = useState();
    useEffect(() => {
        if (!editingDefault)
            api.agentSettings().then(setSettings, (e) => setError(message(e)));
    }, [editingDefault]);
    const save = async (event) => {
        event.preventDefault();
        try {
            await api.updateWorkspace(workspace.name, { agent: agentOf(kind, command), issue_tracker: tracker, github_account: account, bkt_context: context });
            onSaved();
        }
        catch (e) {
            setError(message(e));
        }
    };
    if (editingDefault && settings)
        return _jsx(DefaultAgentDialog, { settings: settings, onClose: () => setEditingDefault(false) });
    return (_jsx(Dialog, { title: `Settings of ${workspace.name}`, onClose: onClose, children: _jsxs(DialogForm, { onSubmit: save, children: [workspace.account_error && _jsxs(ErrorText, { children: [workspace.account_error, ". No sessions or watchers run until it is fixed."] }), _jsx(AgentFields, { kind: kind, command: command, onKind: setKind, onCommand: setCommand, settings: settings, fallback: settings?.agent ? agentLabel(settings.agent) : "claude" }), _jsxs(Muted, { children: ["The CLI that runs this workspace's sessions, planning included. The executable is one name on PATH or an absolute path, for example a wrapper script that adds flags; empty runs the kind's own CLI. Applies to sessions started from now on.", " ", _jsx("button", { type: "button", className: "underline underline-offset-2 hover:text-foreground", onClick: () => setEditingDefault(true), disabled: !settings, children: "Edit the default of all workspaces" })] }), _jsx(Field, { label: "Issue tracker", children: _jsxs(NativeSelect, { value: tracker, onChange: (e) => setTracker(e.target.value), children: [_jsx("option", { value: "jira", children: "Jira" }), _jsx("option", { value: "github", children: "GitHub Issues" })] }) }), _jsx(Muted, { children: "Where items link their issue. Boards hold tracker-specific issue states, so pick it before adding boards." }), _jsx(Field, { label: "GitHub account", children: _jsx(Input, { value: account, onChange: (e) => setAccount(e.target.value), placeholder: "gh's active account" }) }), _jsx(Muted, { children: "A login gh is signed in to (gh auth login). Its token goes to this workspace's sessions, watchers and PR actions. Empty uses gh's active account." }), _jsx(Field, { label: "bkt context", children: _jsx(Input, { value: context, onChange: (e) => setContext(e.target.value), placeholder: "bkt's active context" }) }), _jsxs(Muted, { children: ["The bkt context (from ", _jsx("code", { children: "bkt context create" }), ") this workspace's Bitbucket calls run with, checked against bkt when saved. Empty uses bkt's active context; only for boards whose PRs live on Bitbucket."] }), _jsx(Button, { type: "submit", variant: "primary", children: "Save" }), error && _jsx(ErrorText, { children: error })] }) }));
}
/** The agent of every workspace without its own (`config.toml`). */
function DefaultAgentDialog({ settings, onClose }) {
    const [kind, setKind] = useState(settings.agent?.kind ?? "claude");
    const [command, setCommand] = useState(settings.agent?.command ?? "");
    const [error, setError] = useState();
    const save = async (event) => {
        event.preventDefault();
        try {
            await api.setDefaultAgent(agentOf(kind, command));
            onClose();
        }
        catch (e) {
            setError(message(e));
        }
    };
    return (_jsx(Dialog, { title: "Default agent of all workspaces", onClose: onClose, children: _jsxs(DialogForm, { onSubmit: save, children: [_jsx(AgentFields, { kind: kind, command: command, onKind: setKind, onCommand: setCommand, settings: settings }), _jsx(Muted, { children: "Runs the sessions of every workspace without an agent of its own, from now on." }), _jsx(Button, { type: "submit", variant: "primary", children: "Save" }), error && _jsx(ErrorText, { children: error })] }) }));
}
export function WatchersDialog({ workspace, onClose }) {
    return (_jsx(Dialog, { title: `Watchers of ${workspace.name}`, onClose: onClose, children: _jsxs("div", { className: "grid gap-3 text-[15px]", children: [workspace.error && _jsxs(ErrorText, { children: [workspace.error, ". The last valid version is in use."] }), workspace.watch?.length ? (_jsx("ul", { className: "grid list-disc gap-1 pl-5", children: workspace.watch.map((watch, index) => (_jsxs("li", { children: [_jsx("code", { className: "font-mono text-[14px]", children: [watch.command, ...watch.args].join(" ") }), " every ", watch.every, watch.implicit && _jsx("span", { className: "text-muted-foreground", children: " (implicit: a board reads PRs)" })] }, index))) })) : (_jsx(Muted, { children: "None." })), _jsxs(Muted, { className: "[&_code]:font-mono [&_code]:text-[14px]", children: ["Edit ", workspace.dir, "/workspace.toml to change them, e.g. ", _jsx("code", { children: "[[watch]]" }), " with ", _jsx("code", { children: "every = \"5m\"" }), " and", " ", _jsx("code", { children: "command = \"issue-status\"" }), ". They get every item of the workspace on stdin and run in the workspace folder."] })] }) }));
}
/** Adds a board for a repo to the workspace: a copy of the bundled board with that repo, where its
 * new issues go and the team that reviews its PRs. */
export function AddBoardDialog({ workspace, onClose, onAdded }) {
    const [name, setName] = useState("");
    const [repo, setRepo] = useState("");
    const [issueProject, setIssueProject] = useState("");
    const [reviewers, setReviewers] = useState("");
    const [error, setError] = useState();
    const add = async (event) => {
        event.preventDefault();
        try {
            await api.addBoard(workspace, { name, repo, issue_project: issueProject, reviewers });
            onAdded();
        }
        catch (e) {
            setError(message(e));
        }
    };
    return (_jsx(Dialog, { title: `Add a board to ${workspace}`, onClose: onClose, children: _jsxs(DialogForm, { onSubmit: add, children: [_jsx(Field, { label: "Name", children: _jsx(Input, { value: name, onChange: (e) => setName(e.target.value), placeholder: "backend", pattern: "[A-Za-z0-9_-]+", required: true, autoFocus: true }) }), _jsx(Field, { label: "Repository path", children: _jsx(Input, { value: repo, onChange: (e) => setRepo(e.target.value), placeholder: "/absolute/path/to/repo", required: true }) }), _jsx(Field, { label: "Issue project", children: _jsx(Input, { value: issueProject, onChange: (e) => setIssueProject(e.target.value), placeholder: "GitHub owner/repo or Jira project key (optional)" }) }), _jsx(Field, { label: "Reviewers", children: _jsx(Input, { value: reviewers, onChange: (e) => setReviewers(e.target.value), placeholder: "org/team (optional)" }) }), _jsxs(Muted, { children: ["Starts with the bundled stages and the issue states of the workspace's tracker. On GitHub an empty issue project means the repo's own issues; on Jira it is needed to create issues. Edit boards/", name || "<name>", ".json in the workspace folder to change any of it."] }), _jsx(Button, { type: "submit", variant: "primary", children: "Add" }), error && _jsx(ErrorText, { children: error })] }) }));
}
export function NewWorkitemDialog({ workspace, pipelines, board: onScreen, input, onInput, container, onClose, onCreated }) {
    const [picked, setBoard] = useState(onScreen);
    const [error, setError] = useState();
    const [busy, setBusy] = useState(false);
    const boards = (pipelines?.[workspace.name] ?? []).map((b) => b.name);
    // A workspace switch (the palette works with the card open) leaves a pick of the old workspace's boards.
    const board = boards.includes(picked) ? picked : onScreen;
    const create = async (event) => {
        event.preventDefault();
        if (!canSend(input, busy))
            return;
        setBusy(true);
        setError(undefined);
        try {
            await api.create(workspace.name, input, board);
            onCreated();
        }
        catch (e) {
            setError(message(e));
            setBusy(false);
        }
    };
    return (_jsx(ComposerCard, { title: `New workitem in ${workspace.name}`, container: container, busy: busy, onClose: onClose, children: _jsxs("form", { onSubmit: create, className: "flex flex-col gap-1 p-3", children: [_jsx(ComposerText, { value: input, onChange: onInput, label: "Task", placeholder: `${workspace.issue_tracker === "github" ? "GitHub issue" : "Jira key"}, Sentry URL or task description`, container: container, readOnly: busy }), _jsxs("div", { className: "flex items-center gap-2", children: [_jsx("p", { className: "flex-1 px-1.5 text-[13px] leading-snug text-muted-foreground", children: "Enter creates, Shift+Enter adds a line. A task that needs changes in the repos of several boards becomes one linked item per board." }), boards.length > 1 && (_jsx(ComposerSelect, { label: "Board", value: board, onChange: (e) => setBoard(e.target.value), children: boards.map((name) => (_jsx("option", { value: name, children: boardLabel(pipelines, workspace.name, name) }, name))) })), _jsx(ComposerSend, { label: "Create workitem", disabled: !canSend(input, busy) })] }), error && _jsx(ErrorText, { className: "px-1.5 pb-1", children: error })] }) }));
}
