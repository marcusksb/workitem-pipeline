import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { api } from "./api";
import { Dialog, DialogForm, Field } from "./Dialog";
import { ErrorText, Muted } from "./parts";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
/** The dialog's fields, prefilled from the board: `order` is one entry per line. */
export const formOf = (pipeline) => ({
    label: pipeline.label ?? "",
    entry: pipeline.entry,
    order: pipeline.order.join("\n"),
    issue_project: pipeline.issue_project ?? "",
    reviewers: pipeline.reviewers ?? "",
});
/** What is sent: `order` split into lines, blank ones dropped. */
export const settingsOf = (form) => ({
    ...form,
    order: form.order.split("\n").map((line) => line.trim()).filter(Boolean),
});
/** "1 workitem", "3 workitems". */
export const workitemCount = (n) => `${n} workitem${n === 1 ? "" : "s"}`;
/** A board's top-level settings (decision 73). `repo` is shown but fixed; stages and watchers are
 * edited in the board file. The backend checks the result before it writes. */
export function BoardSettings({ workspace, board, pipeline, items, onClose, onChanged, onDeleted }) {
    const [form, setForm] = useState(() => formOf(pipeline));
    const [error, setError] = useState();
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const field = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
    const save = async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(undefined);
        try {
            await api.updateBoard(workspace, board, settingsOf(form));
            onChanged();
            onClose();
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        setBusy(false);
    };
    /** Deletes the board with its items (decision 77). A worktree git refused to remove is reported
     * after the board is gone, so the dialog stays open to show it. */
    const remove = async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(undefined);
        try {
            const { worktrees_left } = await api.deleteBoard(workspace, board);
            onDeleted();
            if (worktrees_left.length === 0) {
                onClose();
                return;
            }
            setError(`The board is deleted, but these worktrees stay:\n${worktrees_left.join("\n")}`);
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        setBusy(false);
    };
    if (deleting) {
        return (_jsx(Dialog, { title: `Delete ${workspace} · ${pipeline.label || board}`, onClose: onClose, children: _jsxs(DialogForm, { onSubmit: remove, children: [_jsxs(Muted, { children: ["Deletes the board and its ", workitemCount(items), ": their agent sessions are stopped, and their worktrees and workitem folders are deleted, as are boards/", board, ".json and boards/", board, "/ (skills, watchers, learnings). This cannot be recovered. Branches and PRs stay."] }), _jsxs(Button, { type: "submit", variant: "danger", disabled: busy, children: ["Delete board and ", workitemCount(items)] }), error && _jsx(ErrorText, { children: error })] }) }));
    }
    return (_jsx(Dialog, { title: `Settings of ${workspace} · ${pipeline.label || board}`, onClose: onClose, children: _jsxs(DialogForm, { onSubmit: save, children: [_jsx(Field, { label: "Repository", children: _jsx(Input, { value: pipeline.repo ?? "none", readOnly: true, disabled: true }) }), _jsx(Field, { label: "Label", children: _jsx(Input, { ...field("label"), placeholder: board, autoFocus: true }) }), _jsx(Field, { label: "Entry stage", children: _jsx(NativeSelect, { ...field("entry"), children: pipeline.stages.map((stage) => (_jsx("option", { value: stage.name, children: stage.label || stage.name }, stage.name))) }) }), _jsx(Field, { label: "Workitem Sort Order", children: _jsx(Textarea, { ...field("order"), rows: 3, placeholder: "issue_status desc\ntitle", spellCheck: false }) }), _jsx(Field, { label: "Issue project", children: _jsx(Input, { ...field("issue_project"), placeholder: "GitHub owner/repo or Jira project key (optional)" }) }), _jsx(Field, { label: "Reviewers", children: _jsx(Input, { ...field("reviewers"), placeholder: "org/team (optional)" }) }), _jsxs(Muted, { children: ["Workitem Sort Order: one item field per line, optionally followed by asc or desc; title breaks ties. A stage's model and issue requirement are set in its column's stage settings; the rest of the stages and the watchers are edited in boards/", board, ".json in the workspace folder."] }), _jsx(Button, { type: "submit", variant: "primary", disabled: busy, children: "Save" }), error && _jsx(ErrorText, { children: error }), _jsx(Button, { type: "button", variant: "danger", disabled: busy, onClick: () => {
                        setError(undefined);
                        setDeleting(true);
                    }, children: "Delete board" })] }) }));
}
