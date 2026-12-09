import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api } from "./api";
import { Dialog } from "./Dialog";
import { IconCheck, IconX } from "./icons";
import { markdownLinks } from "./markdownLinks";
import { ActionBar, ErrorText, Muted, prose } from "./parts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
const NEW_FILE = "# Learnings\n\n";
/** A board's `learnings.md`: the rules review fixers wrote down, and the human adds or prunes.
 * Saving sends the text the editor started from; the backend refuses if a fixer changed it since. */
export function Learnings({ workspace, board, label, onClose }) {
    const [data, setData] = useState();
    const [error, setError] = useState();
    const [text, setText] = useState();
    const [busy, setBusy] = useState(false);
    const load = () => api.learnings(workspace, board).then(setData, (e) => setError(e instanceof Error ? e.message : String(e)));
    useEffect(() => {
        void load();
    }, [workspace, board]);
    const editing = text !== undefined && data !== undefined;
    const changed = editing && text !== (data.content || NEW_FILE);
    const save = async () => {
        if (!editing)
            return;
        setBusy(true);
        setError(undefined);
        try {
            await api.saveLearnings(workspace, board, data.content, text);
            setText(undefined);
            await load();
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        setBusy(false);
    };
    const close = () => {
        if (!changed || confirm("Discard your changes to the learnings?"))
            onClose();
    };
    const title = `Learnings in ${workspace} · ${label}`;
    return (_jsx(Dialog, { title: title, onClose: close, className: "max-w-[760px]", children: _jsxs("div", { className: "grid gap-2", children: [data && (_jsx("p", { className: "source-path", children: _jsx("code", { className: "font-mono text-[14px] [overflow-wrap:anywhere] text-muted-foreground", title: data.path, children: data.path }) })), data && (_jsxs(ActionBar, { className: "bg-popover pb-1", children: [editing ? (_jsxs(_Fragment, { children: [_jsxs(Button, { variant: "primary", disabled: busy || !changed, onClick: () => void save(), children: [_jsx(IconCheck, {}), "Save"] }), _jsxs(Button, { disabled: busy, onClick: () => (!changed || confirm("Discard your changes?")) && setText(undefined), children: [_jsx(IconX, {}), "Cancel"] })] })) : (_jsx(Button, { onClick: () => setText(data.content || NEW_FILE), children: "Edit" })), error && _jsx("span", { className: "text-destructive", children: error })] })), !data && !error && _jsx(Muted, { children: "Loading\u2026" }), !data && error && _jsx(ErrorText, { children: error }), editing ? (_jsx(Textarea, { className: "h-[55vh] resize-y font-mono leading-normal", value: text, onChange: (e) => setText(e.target.value), onKeyDown: (e) => {
                        if (e.key === "s" && (e.metaKey || e.ctrlKey)) {
                            e.preventDefault();
                            if (!busy && changed)
                                void save();
                        }
                    }, "aria-label": "Learnings", spellCheck: true, autoFocus: true })) : data && !data.content.trim() ? (_jsx(Muted, { children: "No learnings yet. Review fixers add them, or add your own with Edit." })) : (data && (_jsx("div", { className: cn(prose, "max-h-[60vh] overflow-auto border-t border-border pt-2"), children: _jsx(Markdown, { remarkPlugins: [remarkGfm], components: markdownLinks, children: data.content }) })))] }) }));
}
