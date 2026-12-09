import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { api } from "./api";
import { toggleTask, stripFrontmatter } from "./boardState";
import { parseFollowUps, removeFollowUp } from "./followUpList";
import { IconTrash } from "./icons";
import { ErrorText, Muted } from "./parts";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
/** The `## Follow-ups` tasks of a workitem: tick and remove. Each change saves at once through the brief endpoint,
 * so it is refused if the file changed since `content` was read, like the brief editor. */
export function FollowUps({ item, content, onSaved }) {
    const body = stripFrontmatter(content);
    const followUps = parseFollowUps(body);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState();
    const save = async (next) => {
        if (next === undefined)
            return;
        setBusy(true);
        setError(undefined);
        try {
            await api.editBrief(item, body, next);
            onSaved();
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        setBusy(false);
    };
    return (_jsxs("div", { className: "grid gap-3", children: [error && _jsx(ErrorText, { children: error }), followUps.length === 0 && _jsx(Muted, { className: "italic", children: "No follow-ups." }), _jsx("ul", { className: "grid gap-1", children: followUps.map((f) => (_jsxs("li", { className: "flex items-start gap-2 text-[15px]", children: [_jsx("input", { type: "checkbox", className: "mt-[7px]", checked: f.done, disabled: busy, "aria-label": f.done ? "Reopen" : "Mark done", onChange: () => void save(toggleTask(body, f.offset)) }), _jsx("span", { className: cn("min-w-0 flex-1 py-[3px] [overflow-wrap:anywhere]", f.done && "text-muted-foreground line-through"), children: f.text }), _jsx(Button, { variant: "ghost", size: "icon", className: "text-destructive hover:text-destructive", "aria-label": "Remove", disabled: busy, onClick: () => void save(removeFollowUp(body, f.offset)), children: _jsx(IconTrash, {}) })] }, f.offset))) })] }));
}
