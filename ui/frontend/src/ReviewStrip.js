import { jsx as _jsx } from "react/jsx-runtime";
import { IconCircleCheck, IconGitMerge, IconGitPullRequest, IconUserCheck } from "./icons";
// One fixed glyph per dimension; the tone (color) carries the state.
export const APPROVAL = {
    approved: { glyph: _jsx(IconUserCheck, {}), tone: "good", label: "PR approved" },
    changes_requested: { glyph: _jsx(IconUserCheck, {}), tone: "bad", label: "changes requested" },
    review_required: { glyph: _jsx(IconUserCheck, {}), tone: "wait", label: "awaiting review" },
    none: { glyph: _jsx(IconUserCheck, {}), tone: "idle", label: "no review needed" },
};
export const MERGE = {
    mergeable: { glyph: _jsx(IconGitMerge, {}), tone: "good", label: "no conflicts" },
    blocked: { glyph: _jsx(IconGitMerge, {}), tone: "wait", label: "no conflicts, merge blocked" },
    conflicting: { glyph: _jsx(IconGitMerge, {}), tone: "bad", label: "merge conflict" },
    unknown: { glyph: _jsx(IconGitMerge, {}), tone: "wait", label: "merge unknown" },
};
export function ci(failedCount) {
    return {
        passing: { glyph: _jsx(IconCircleCheck, {}), tone: "good", label: "CI passing" },
        failing: { glyph: _jsx(IconCircleCheck, {}), tone: "bad", label: `CI failing — ${failedCount} ${failedCount === 1 ? "check" : "checks"}` },
        pending: { glyph: _jsx(IconCircleCheck, {}), tone: "wait", label: "CI running", spin: true },
        none: { glyph: _jsx(IconCircleCheck, {}), tone: "idle", label: "no CI" },
    };
}
export const DONE = {
    merged: { glyph: _jsx(IconGitMerge, {}), tone: "merged", label: "PR merged" },
    closed: { glyph: _jsx(IconGitPullRequest, {}), tone: "idle", label: "PR closed without merge" },
};
