import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { api } from "./api";
import { boardLabel, isBlocked, isWaiting, openDependencies, shownBoard, stageTitle } from "./boardState";
import { IconX } from "./icons";
import { WaitingChip } from "./WaitingChip";
import { ErrorText, Muted } from "./parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/input";
/** The items this one waits for (`depends_on`): where each stands, whether it is merged, and a
 * picker over the other items of its workspace. A stage that requires it holds the item back
 * until they are merged. */
export function Dependencies({ item, items, pipelines, onSelect, onSaved }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState();
    const open = openDependencies(item, items, pipelines);
    const others = items.filter((i) => i.workspace === item.workspace && i.dir !== item.dir && !item.depends_on.includes(i.dir));
    const save = async (next) => {
        setBusy(true);
        setError(undefined);
        try {
            await api.editFrontmatter(item, { depends_on: next.join(", ") });
            onSaved();
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        setBusy(false);
    };
    return (_jsxs("div", { className: "dependencies grid content-start gap-3", children: [item.depends_on.length === 0 && _jsx(Muted, { className: "italic", children: "Depends on nothing." }), _jsx("ul", { className: "empty:hidden", children: item.depends_on.map((dir) => {
                    const other = items.find((i) => i.workspace === item.workspace && i.dir === dir);
                    return (_jsxs("li", { className: "flex flex-col gap-1 border-b border-border py-2.5", children: [_jsxs("div", { className: "child-head flex items-center justify-between gap-2", children: [other ? (_jsx("button", { className: "link cursor-pointer text-left text-[15px] font-semibold text-primary hover:underline", onClick: () => onSelect(other), children: other.title })) : (_jsx("span", { className: "font-mono text-[14px]", children: dir })), _jsx(Button, { variant: "ghost", size: "icon", disabled: busy, "aria-label": `Remove ${dir}`, onClick: () => void save(item.depends_on.filter((d) => d !== dir)), children: _jsx(IconX, {}) })] }), _jsx("div", { className: "flex flex-wrap items-center gap-1.5", children: other ? (_jsxs(_Fragment, { children: [_jsx(Badge, { children: boardLabel(pipelines, other.workspace, shownBoard(other, pipelines)) }), _jsx(Badge, { children: stageTitle(other, pipelines) }), open.includes(other) ? _jsx(Badge, { variant: "wait", children: "not merged" }) : _jsx(Badge, { variant: "good", children: "merged" }), isBlocked(other) && _jsx(Badge, { variant: "danger", children: "blocked" }), isWaiting(other) && _jsx(WaitingChip, { item: other })] })) : (_jsx("span", { className: "text-[15px] text-muted-foreground italic", children: "gone, counts as merged" })) }), other && isBlocked(other) && _jsx("p", { className: "text-[15px] whitespace-pre-wrap text-destructive", children: other.agent_status.replace(/^blocked:\s*/, "") })] }, dir));
                }) }), others.length > 0 && (_jsxs(NativeSelect, { className: "w-auto max-w-full", value: "", disabled: busy, "aria-label": "Add a dependency", onChange: (e) => e.target.value && void save([...item.depends_on, e.target.value]), children: [_jsx("option", { value: "", children: "Add a dependency\u2026" }), others.map((other) => (_jsxs("option", { value: other.dir, children: [other.dir, " (", boardLabel(pipelines, other.workspace, other.board), ")"] }, other.dir)))] })), error && _jsx(ErrorText, { children: error })] }));
}
