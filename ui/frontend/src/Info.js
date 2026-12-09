import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { api } from "./api";
import { frontmatterFields } from "./boardState";
import { IssueStatusChip } from "./IssueStatusChip";
import { IconCheck, IconPencil, IconX } from "./icons";
import { ActionBar, ErrorText, Muted } from "./parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
/** Fields only a stage move may change; the backend refuses them too. */
const READ_ONLY = ["stage", "board"];
const isUrl = (value) => /^https?:\/\/\S+$/.test(value);
function Value({ name, value, category }) {
    if (!value)
        return _jsx("span", { className: "text-muted-foreground italic", children: "empty" });
    if (isUrl(value))
        return (_jsxs("a", { className: "text-primary no-underline hover:underline", href: value, target: "_blank", rel: "noreferrer", children: [value, " \u2197"] }));
    if (name === "agent_status")
        return _jsx(Badge, { className: "h-auto whitespace-normal", variant: value.startsWith("blocked") ? "danger" : value.startsWith("waiting") ? "outline" : "info", children: value });
    if (name === "issue_status")
        return _jsx(IssueStatusChip, { status: value, category: category });
    if (name === "stage")
        return _jsx(Badge, { children: value });
    return _jsx(_Fragment, { children: value });
}
/** The frontmatter of a workitem as labelled fields; Edit turns the values into inputs. Only
 * the changed fields are saved, so an agent's edit to another field is never overwritten. */
export function Info({ item, content, onSaved, onDirtyChange }) {
    const fields = frontmatterFields(content);
    const category = fields.find(([name]) => name === "issue_status_category")?.[1] ?? "";
    const [draft, setDraft] = useState();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState();
    const changed = draft ? Object.fromEntries(fields.filter(([name, value]) => name in draft && draft[name] !== value).map(([name]) => [name, draft[name]])) : {};
    const dirty = Object.keys(changed).length > 0;
    useEffect(() => {
        onDirtyChange(dirty);
    }, [dirty, onDirtyChange]);
    // The editor may go away while App still thinks it is dirty.
    useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
    if (fields.length === 0)
        return _jsx(Muted, { className: "italic", children: "No frontmatter." });
    const close = () => {
        setDraft(undefined);
        setError(undefined);
    };
    const save = async () => {
        setBusy(true);
        setError(undefined);
        try {
            await api.editFrontmatter(item, changed);
            close();
            onSaved();
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        setBusy(false);
    };
    return (_jsxs("div", { className: "contents", onKeyDown: (e) => {
            // Escape drops the draft instead of closing the panel; unlike Cancel, it asks when fields changed.
            if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing || !draft)
                return;
            e.stopPropagation();
            // A save is not interruptible, like the disabled Cancel button.
            if (!busy && (!dirty || confirm("Discard your changes?")))
                close();
        }, children: [_jsxs(ActionBar, { children: [draft ? (_jsxs(_Fragment, { children: [_jsxs(Button, { variant: "primary", disabled: busy || !dirty, onClick: () => void save(), children: [_jsx(IconCheck, {}), "Save"] }), _jsxs(Button, { disabled: busy, onClick: close, children: [_jsx(IconX, {}), "Cancel"] })] })) : (_jsxs(Button, { onClick: () => setDraft(Object.fromEntries(fields)), children: [_jsx(IconPencil, {}), "Edit"] })), error && _jsx(ErrorText, { children: error })] }), _jsx("dl", { className: "grid text-[15px]", children: fields.map(([name, value], i) => (_jsxs("div", { className: "grid grid-cols-[minmax(110px,160px)_1fr] items-baseline gap-3 py-1.5", children: [_jsx("dt", { className: "font-mono text-[14px] text-muted-foreground", children: name }), _jsx("dd", { className: "min-w-0 [overflow-wrap:anywhere]", children: draft && !READ_ONLY.includes(name) ? (_jsx(Input, { className: "h-7 px-1.5", value: draft[name] ?? value, onChange: (e) => setDraft({ ...draft, [name]: e.target.value }), onKeyDown: (e) => e.key === "Enter" && dirty && void save(), spellCheck: false })) : (_jsx(Value, { name: name, value: value, category: category })) })] }, `${name}-${i}`))) })] }));
}
