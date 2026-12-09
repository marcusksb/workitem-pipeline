import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { api } from "./api";
import { isBlocked } from "./boardState";
import { resumable } from "./runStats";
import { useRun } from "./useRun";
import { IconBot, IconHistory, IconPlay, IconStop, IconUnlock } from "./icons";
import { ActionBar } from "./parts";
import { Button } from "@/components/ui/button";
/** Agent controls shown above the terminal; the backend enforces the same rules. */
export function AgentActions({ item, onDone }) {
    const { busy, message, error, run } = useRun(onDone);
    // The newest run is what Resume continues; only an item without a session can resume.
    const [last, setLast] = useState();
    // Bumped after each resume attempt: a refused one may mean a newer run to offer.
    const [reload, setReload] = useState(0);
    useEffect(() => {
        setLast(undefined);
        if (item.session)
            return;
        let stale = false;
        api.runs(item).then((report) => !stale && setLast(resumable(report.runs, item.stage)), () => { });
        return () => {
            stale = true;
        };
    }, [item.workspace, item.dir, item.stage, item.session, reload]);
    const canStart = item.approved && item.develops && !item.session && !isBlocked(item);
    return (_jsxs(ActionBar, { className: "empty:hidden", children: [canStart && (_jsxs(Button, { variant: "primary", disabled: busy, onClick: () => run("Start development", () => api.start(item)), children: [_jsx(IconPlay, {}), "Start development"] })), !item.session && (_jsxs(Button, { disabled: busy, onClick: () => run("Start session", () => api.startSession(item)), children: [_jsx(IconBot, {}), "Start agent session"] })), last && !item.session && (_jsxs(Button, { disabled: busy, title: `Continue the conversation started ${new Date(last.started * 1000).toLocaleString()}`, onClick: () => run("Resume session", () => api.resumeSession(item, last.session_id).finally(() => setReload((n) => n + 1))), children: [_jsx(IconHistory, {}), "Resume last session"] })), isBlocked(item) && (_jsxs(Button, { disabled: busy, onClick: () => run("Clear blocked", () => api.clearBlocked(item)), children: [_jsx(IconUnlock, {}), "Clear blocked"] })), item.session && (_jsxs(Button, { variant: "danger", disabled: busy, onClick: () => run("Kill session", () => api.killSession(item), `Kill the agent session for "${item.title}"? The dispatcher may retry it.`), children: [_jsx(IconStop, {}), "Kill session"] })), message && _jsx("span", { children: message }), error && _jsx("span", { className: "text-destructive", children: error })] }));
}
