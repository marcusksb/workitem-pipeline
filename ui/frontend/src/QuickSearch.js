import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { highlight, prNumber, searchActions, searchItems, stageLabel, ticket } from "./boardState";
import { Dialog } from "./Dialog";
import { Badge } from "@/components/ui/badge";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
const LIMIT = 20;
/** Finds a workitem by title, issue key or PR number, or runs an action. Arrows pick a result, Enter opens or runs it.
 * Workitems come first, then the actions; `searchItems` and `searchActions` match and order, cmdk's own filter is off. */
export function QuickSearch({ items, actions, showWorkspace, onOpen, onClose }) {
    const [query, setQuery] = useState("");
    const found = searchItems(items, query).slice(0, LIMIT);
    const foundActions = searchActions(actions, query);
    return (_jsx(Dialog, { title: "Search or run", onClose: onClose, className: "max-w-[520px] gap-0 p-0 [&>[data-slot=dialog-header]]:sr-only", children: _jsxs(Command, { shouldFilter: false, children: [_jsx(CommandInput, { autoFocus: true, placeholder: "Workitem, action or workspace", "aria-label": "Search workitems", className: "pr-8", value: query, onValueChange: setQuery }), _jsxs(CommandList, { className: "p-1", children: [query.trim() && _jsx(CommandEmpty, { children: "No match." }), found.map((item) => {
                            const pr = prNumber(item.pr);
                            const key = ticket(item.issue)?.key;
                            return (_jsxs(CommandItem, { value: `${item.workspace}/${item.dir}`, onSelect: () => onOpen(item), children: [_jsx("span", { className: "text-[16px]", children: _jsx(Marked, { text: item.title, query: query }) }), _jsxs("span", { className: "flex flex-wrap gap-1", children: [showWorkspace && _jsx(Badge, { children: item.workspace }), _jsx(Badge, { children: stageLabel(item.stage) }), key && (_jsx(Badge, { children: _jsx(Marked, { text: key, query: query }) })), pr && (_jsx(Badge, { children: _jsx(Marked, { text: `PR #${pr}`, query: query }) }))] })] }, `${item.workspace}/${item.dir}`));
                        }), foundActions.length > 0 && (_jsx(CommandGroup, { heading: "Actions", children: foundActions.map((action) => (_jsx(CommandItem, { value: `action:${action.label}`, onSelect: () => {
                                    onClose();
                                    action.run();
                                }, children: _jsx("span", { className: "font-semibold", children: _jsx(Marked, { text: action.label, query: query }) }) }, action.label))) }))] })] }) }));
}
/** `text` with the words of `query` marked. */
function Marked({ text, query }) {
    return highlight(text, query).map((run, i) => run.match ? (_jsx("mark", { className: "rounded-sm bg-primary/30 text-inherit", children: run.text }, i)) : (run.text));
}
