import { jsx as _jsx } from "react/jsx-runtime";
import { issueCategory } from "./boardState";
import { ISSUE_BADGE } from "./tone";
import { Badge } from "@/components/ui/badge";
/** The issue status of a workitem, coloured by its status category; nothing when unknown. */
export function IssueStatusChip({ status, category }) {
    if (!status)
        return null;
    const group = issueCategory(category);
    return _jsx(Badge, { variant: group ? ISSUE_BADGE[group] : "outline", children: status });
}
