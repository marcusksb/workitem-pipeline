import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { api } from "./api";
import { ComposerCard, ComposerSelect, ComposerSend, ComposerText } from "./Composer";
import { ErrorText } from "./parts";
import { canSend, composerWorkspace } from "./composerState";
/** Starts a planning session (decisions 36, 105): a card floating centered over the main area with
 * one text area that grows with its content. Open while mounted; Escape or a click outside
 * closes it, except while a start is in flight, and the draft lives in App until a session starts. */
export function PlanComposer({ workspaces, container, drafts, onDraft, onClose, onStarted }) {
    const [picked, setPicked] = useState();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState();
    const workspace = composerWorkspace(picked, workspaces);
    const input = (workspace && drafts[workspace]) ?? "";
    const setInput = (draft) => workspace && onDraft(workspace, draft);
    const submit = async (event) => {
        event.preventDefault();
        if (!canSend(input, busy) || !workspace)
            return;
        setBusy(true);
        setError(undefined);
        try {
            const { id } = await api.createPlan(workspace, input);
            onStarted(workspace, id);
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            setBusy(false);
        }
    };
    return (_jsx(ComposerCard, { title: "New planning session", container: container, busy: busy, onClose: onClose, children: _jsxs("form", { onSubmit: submit, className: "flex flex-col gap-1 p-3", children: [_jsx(ComposerText, { value: input, onChange: setInput, placeholder: "What do you want to plan?", container: container, readOnly: busy }), _jsxs("div", { className: "flex items-center gap-2", children: [_jsx("p", { className: "flex-1 px-1.5 text-[13px] leading-snug text-muted-foreground", children: "The agent can read everything and create workitems, but cannot change code." }), workspaces.length > 1 && (_jsx(ComposerSelect, { label: "Workspace", value: workspace, onChange: (e) => setPicked(e.target.value), children: workspaces.map((name) => (_jsx("option", { value: name, children: name }, name))) })), _jsx(ComposerSend, { label: "Start planning session", disabled: !canSend(input, busy) })] }), error && _jsx(ErrorText, { className: "px-1.5 pb-1", children: error })] }) }));
}
