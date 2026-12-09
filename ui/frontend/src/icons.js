import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useId } from "react";
/** Minimal stroke icon set (lucide-style paths, no dependency). */
function make(path, extra) {
    return function Icon() {
        return (_jsx("svg", { width: 14, height: 14, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", ...extra, children: path }));
    };
}
export const IconThumbsUp = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M7 10v12" }), _jsx("path", { d: "M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" })] }));
export const IconCheck = make(_jsx("path", { d: "M4 12.5l5.5 5.5L20 6.5" }));
export const IconUserCheck = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" }), _jsx("circle", { cx: "9", cy: "7", r: "4" }), _jsx("path", { d: "m16 11 2 2 4-4" })] }));
export const IconCircleCheck = make(_jsxs(_Fragment, { children: [_jsx("circle", { cx: "12", cy: "12", r: "10" }), _jsx("path", { d: "m9 12 2 2 4-4" })] }));
export const IconX = make(_jsx("path", { d: "M6 6l12 12M18 6L6 18" }));
export const IconMessage = make(_jsx("path", { d: "M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12z" }));
export const IconHistory = make(_jsx("path", { d: "M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4v4.5H8M12 7.5V12l3 2" }));
export const IconPlay = make(_jsx("path", { d: "M7 4.5v15l13-7.5z" }));
export const IconPause = make(_jsx("path", { d: "M8 5v14M16 5v14" }));
/** "Zz": snoozing. */
export const IconSnooze = make(_jsx("path", { d: "M3 10h8l-8 10h8M14 3h7l-7 8h7" }));
export const IconBot = make(_jsxs(_Fragment, { children: [_jsx("rect", { x: "4", y: "8", width: "16", height: "12", rx: "3" }), _jsx("path", { d: "M12 8V4M9 14h.01M15 14h.01" })] }));
export const IconUnlock = make(_jsxs(_Fragment, { children: [_jsx("rect", { x: "4", y: "11", width: "16", height: "10", rx: "2" }), _jsx("path", { d: "M8 11V7a4 4 0 0 1 7.9-.9" })] }));
export const IconStop = make(_jsxs(_Fragment, { children: [_jsx("circle", { cx: "12", cy: "12", r: "9" }), _jsx("rect", { x: "9", y: "9", width: "6", height: "6", rx: "1", fill: "currentColor", stroke: "none" })] }));
export const IconTrash = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M4 7h16M10 11v6M14 11v6" }), _jsx("path", { d: "M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" })] }));
export const IconAlert = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" }), _jsx("path", { d: "M12 9v4M12 17h.01" })] }));
export const IconInfo = make(_jsxs(_Fragment, { children: [_jsx("circle", { cx: "12", cy: "12", r: "9" }), _jsx("path", { d: "M12 11v5M12 8h.01" })] }));
export const IconExternal = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M14 5h5v5M19 5l-8 8" }), _jsx("path", { d: "M19 14v4a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" })] }));
export const IconGitBranch = make(_jsxs(_Fragment, { children: [_jsx("circle", { cx: "6", cy: "6", r: "2.5" }), _jsx("circle", { cx: "6", cy: "18", r: "2.5" }), _jsx("circle", { cx: "18", cy: "8", r: "2.5" }), _jsx("path", { d: "M6 8.5v7M18 10.5a8 8 0 0 1-8 7" })] }));
export const IconGitMerge = make(_jsxs(_Fragment, { children: [_jsx("circle", { cx: "6", cy: "6", r: "2.5" }), _jsx("circle", { cx: "6", cy: "18", r: "2.5" }), _jsx("circle", { cx: "18", cy: "12", r: "2.5" }), _jsx("path", { d: "M6 8.5v7M8.5 6.5c4 1 6 2.5 7 4" })] }));
export const IconGitPullRequest = make(_jsxs(_Fragment, { children: [_jsx("circle", { cx: "6", cy: "6", r: "2.5" }), _jsx("circle", { cx: "6", cy: "18", r: "2.5" }), _jsx("circle", { cx: "18", cy: "18", r: "2.5" }), _jsx("path", { d: "M6 8.5v7M13 6h2a3 3 0 0 1 3 3v6.5M13 6l3-3M13 6l3 3" })] }));
export const IconFileText = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M6 3h8l4 4v14H6z" }), _jsx("path", { d: "M14 3v4h4M9 12h6M9 16h6" })] }));
export const IconTerminalSquare = make(_jsxs(_Fragment, { children: [_jsx("rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }), _jsx("path", { d: "M7 9l3.5 3L7 15M12.5 15H17" })] }));
export const IconSettings = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }), _jsx("circle", { cx: "12", cy: "12", r: "3" })] }));
export const IconSun = make(_jsxs(_Fragment, { children: [_jsx("circle", { cx: "12", cy: "12", r: "4" }), _jsx("path", { d: "M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" })] }));
export const IconMoon = make(_jsx("path", { d: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" }));
export const IconSliders = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M4 8h10M18 8h2M4 16h4M12 16h8" }), _jsx("circle", { cx: "16", cy: "8", r: "2" }), _jsx("circle", { cx: "10", cy: "16", r: "2" })] }));
export const IconFolder = make(_jsx("path", { d: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" }));
export const IconPencil = make(_jsx("path", { d: "M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" }));
export const IconListTree = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M21 12h-8" }), _jsx("path", { d: "M21 6H8" }), _jsx("path", { d: "M21 18h-8" }), _jsx("path", { d: "M3 6v4c0 1.1.9 2 2 2h3" }), _jsx("path", { d: "M3 10v6c0 1.1.9 2 2 2h3" })] }));
export const IconLink = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" }), _jsx("path", { d: "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" })] }));
export const IconSearch = make(_jsxs(_Fragment, { children: [_jsx("circle", { cx: "11", cy: "11", r: "7" }), _jsx("path", { d: "m20 20-4-4" })] }));
/** A kanban board: three columns. */
export const IconBoard = make(_jsxs(_Fragment, { children: [_jsx("rect", { x: "3", y: "3", width: "18", height: "18", rx: "2" }), _jsx("path", { d: "M9 3v18M15 3v12" })] }));
/** A window with a left panel: show or hide the sidebar. */
export const IconPanelLeft = make(_jsxs(_Fragment, { children: [_jsx("rect", { x: "3", y: "3", width: "18", height: "18", rx: "2" }), _jsx("path", { d: "M9 3v18" })] }));
/** A window with a right panel and an arrow out: close a side panel. */
export const IconPanelRightClose = make(_jsxs(_Fragment, { children: [_jsx("rect", { x: "3", y: "3", width: "18", height: "18", rx: "2" }), _jsx("path", { d: "M15 3v18M8 9l3 3-3 3" })] }), { className: "size-5" });
/** A mouse pointer: the sidebar opens on hover. */
export const IconPointer = make(_jsx("path", { d: "M4 4l7 17 2.5-7.5L21 11z" }));
export const IconListChecks = make(_jsx("path", { d: "m3 17 2 2 4-4M3 7l2 2 4-4M13 6h8M13 12h8M13 18h8" }));
export const IconPlus = make(_jsx("path", { d: "M12 5v14M5 12h14" }));
export const IconArrowUp = make(_jsx("path", { d: "M12 19V5M5 12l7-7 7 7" }));
export const IconChevronDown = make(_jsx("path", { d: "m6 9 6 6 6-6" }));
export const IconBook = make(_jsx("path", { d: "M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" }));
export const IconEye = make(_jsxs(_Fragment, { children: [_jsx("path", { d: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" }), _jsx("circle", { cx: "12", cy: "12", r: "3" })] }));
export const IconDollar = make(_jsx("path", { d: "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" }));
/** The app's favicon (`public/favicon.svg`) in the text color: the squares are cut out of the tile. */
export function IconWorkload() {
    const mask = useId();
    return (_jsxs("svg", { width: 16, height: 16, viewBox: "0 0 32 32", "aria-hidden": "true", children: [_jsxs("mask", { id: mask, children: [_jsx("rect", { width: "32", height: "32", fill: "#fff" }), _jsxs("g", { fill: "#000", children: [_jsx("rect", { x: "6", y: "21", width: "5.5", height: "5.5", rx: "1.5" }), _jsx("rect", { x: "6", y: "13.5", width: "5.5", height: "5.5", rx: "1.5" }), _jsx("rect", { x: "6", y: "6", width: "5.5", height: "5.5", rx: "1.5" }), _jsx("rect", { x: "13.5", y: "21", width: "5.5", height: "5.5", rx: "1.5" }), _jsx("rect", { x: "13.5", y: "13.5", width: "5.5", height: "5.5", rx: "1.5" }), _jsx("rect", { x: "21", y: "21", width: "5.5", height: "5.5", rx: "1.5" })] })] }), _jsx("rect", { width: "32", height: "32", rx: "7", fill: "currentColor", mask: `url(#${mask})` })] }));
}
