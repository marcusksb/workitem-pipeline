import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { issueCategory, prNumber, ticket } from "./boardState";
import { IconArrowUp } from "./icons";
import { ISSUE_BADGE } from "./tone";
import { Badge } from "@/components/ui/badge";
// Clicking a badge must not also select the card it sits in.
const stop = (event) => event.stopPropagation();
/** The item's issue as a clickable badge (key and status), coloured by the status category. Nothing without an issue. */
export function IssueBadge({ item }) {
    const issue = ticket(item.issue);
    if (!issue)
        return null;
    const group = issueCategory(item.issue_status_category);
    const variant = group ? ISSUE_BADGE[group] : "outline";
    const label = item.issue_status ? `${issue.key} · ${item.issue_status}` : issue.key;
    return issue.url ? (_jsx(Badge, { asChild: true, variant: variant, children: _jsx("a", { className: "no-underline hover:underline", href: issue.url, target: "_blank", rel: "noreferrer", title: issue.url, onClick: stop, children: _jsx("span", { className: "truncate", children: label }) }) })) : (_jsx(Badge, { variant: variant, title: label, children: _jsx("span", { className: "truncate", children: label }) }));
}
/** The item's parent as a short "parent" badge; `onOpen` (absent when the parent is not loaded) makes it open the parent. */
function ParentBadge({ parent, onOpen }) {
    const title = `split from ${parent}`;
    return onOpen ? (_jsx(Badge, { asChild: true, className: "cursor-pointer hover:underline", children: _jsxs("button", { type: "button", title: title, "aria-label": `Open parent ${parent}`, onClick: (event) => {
                event.stopPropagation();
                onOpen();
            }, children: [_jsx(IconArrowUp, {}), "parent"] }) })) : (_jsxs(Badge, { title: title, children: [_jsx(IconArrowUp, {}), "parent"] }));
}
/** Clickable issue (key and status), parent and, unless `pr` is false, PR badges of an item. */
export function LinkBadges({ item, pr = true, onParent }) {
    return (_jsxs(_Fragment, { children: [_jsx(IssueBadge, { item: item }), item.parent && _jsx(ParentBadge, { parent: item.parent, onOpen: onParent }), pr && item.pr && (_jsx(Badge, { asChild: true, variant: "info", children: _jsxs("a", { className: "no-underline hover:underline", href: item.pr, target: "_blank", rel: "noreferrer", title: item.pr, onClick: stop, children: ["PR #", prNumber(item.pr) ?? "?", " \u2197"] }) }))] }));
}
