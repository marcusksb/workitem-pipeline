import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { IconExternal } from "./icons";
import { ActionBar } from "./parts";
import { Button } from "@/components/ui/button";
/** The link to the PR at the top of the PR tab. Merge and rebase are stage actions (decision 87). */
export function PrActions({ item }) {
    return (_jsx(ActionBar, { children: _jsx(Button, { asChild: true, children: _jsxs("a", { className: "pr-link no-underline", href: item.pr, target: "_blank", rel: "noreferrer", children: [_jsx(IconExternal, {}), "View PR"] }) }) }));
}
