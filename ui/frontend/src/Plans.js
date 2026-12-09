import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { IconChevronDown, IconPlus } from "./icons";
import { navExtra, navHeading, navItem, navLabel } from "./Sidebar";
import { groupPlans, planCounts, planLabel, planStatus } from "./planState";
const COLLAPSED_KEY = "workload.plans.collapsed";
function loadCollapsed() {
    try {
        return localStorage.getItem(COLLAPSED_KEY) === "1";
    }
    catch {
        return false;
    }
}
function saveCollapsed(collapsed) {
    try {
        localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
    }
    catch {
        // Not remembered; the list still works.
    }
}
/** The planning sessions of the workspaces in view, in the sidebar (decision 36). */
export function Plans({ plans, workspaces, showWorkspace, selected, onSelect, onCreating }) {
    const [collapsed, setCollapsed] = useState(loadCollapsed);
    const [showDone, setShowDone] = useState(false);
    const { open, done } = groupPlans(plans, workspaces);
    if (!workspaces.length)
        return null;
    const toggle = () => {
        setCollapsed(!collapsed);
        saveCollapsed(!collapsed);
    };
    const card = (plan) => {
        const status = planStatus(plan);
        const isSelected = selected?.workspace === plan.workspace && selected.id === plan.id;
        const summary = plan.summary || (status === "ended" ? "No summary" : "Starting…");
        return (_jsxs(Button, { variant: "ghost", className: cn(navItem, "plan-card h-auto min-h-9 items-start gap-2 py-2 whitespace-normal group-data-[collapsed=true]/sidebar:items-center", status, isSelected && "selected bg-foreground/[0.07] font-medium", status === "ended" && "text-muted-foreground"), title: `${plan.topic || plan.id}\n${planLabel(status)}: ${summary}`, "aria-current": isSelected || undefined, onClick: () => onSelect(plan), children: [_jsx("span", { className: cn("mt-[7px] size-2 shrink-0 rounded-full group-data-[collapsed=true]/sidebar:mt-0", status === "working" ? "bg-good" : status === "waiting" ? "bg-working" : "bg-muted-foreground"), "aria-hidden": "true" }), _jsx("span", { className: cn("line-clamp-2 flex-1 text-left leading-snug", navLabel), children: plan.topic || plan.id }), showWorkspace && _jsx("span", { className: cn("text-[13.5px] text-muted-foreground", navExtra), children: plan.workspace })] }, `${plan.workspace}/${plan.id}`));
    };
    return (_jsxs("section", { className: "plans flex flex-col gap-px group-data-[collapsed=true]/sidebar:border-t group-data-[collapsed=true]/sidebar:border-border group-data-[collapsed=true]/sidebar:pt-3.5", "aria-label": "Planning sessions", children: [_jsxs("div", { className: "flex items-center group-data-[collapsed=true]/sidebar:justify-center", children: [_jsxs(Button, { variant: "ghost", size: "sm", className: cn(navHeading, navExtra, "plans-toggle h-auto flex-1 justify-start hover:bg-foreground/5"), onClick: toggle, "aria-expanded": !collapsed, children: ["Plans \u00B7 ", planCounts(open), _jsx("span", { className: collapsed ? "-rotate-90" : undefined, children: _jsx(IconChevronDown, {}) })] }), _jsx(Button, { variant: "ghost", size: "icon", className: "size-[22px]", "aria-label": "New plan", title: "Start a planning session", onClick: onCreating, children: _jsx(IconPlus, {}) })] }), !collapsed && (_jsxs(_Fragment, { children: [open.map(card), done.length > 0 && (_jsxs(Button, { variant: "ghost", size: "sm", className: cn(navItem, navExtra, "h-6 text-xs text-muted-foreground"), onClick: () => setShowDone(!showDone), "aria-expanded": showDone, children: [showDone ? "Hide" : "Show", " ", done.length, " done"] })), showDone && done.map(card)] }))] }));
}
