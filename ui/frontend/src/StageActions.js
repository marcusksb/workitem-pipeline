import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { api } from "./api";
import { useRun } from "./useRun";
import { Button } from "@/components/ui/button";
/** Why a session-starting action cannot run now: the backend starts a session only for an idle item that is `ok`. */
const sessionBlock = (item, action) => !action.starts_session ? undefined : item.session ? "The agent is already running" : item.agent_status !== "ok" ? `The item is ${item.agent_status}` : undefined;
/** The buttons of `item.actions`, with what the last one reported. `onSession` follows a skill action into its session. */
export function StageActionBar({ item, runner: { busy, message, error, run }, onSession }) {
    return (_jsxs("div", { className: "flex flex-wrap items-center gap-2 text-[15px]", children: [item.actions.map((action) => {
                const blocked = sessionBlock(item, action);
                return (_jsx(Button, { variant: "primary", disabled: busy || blocked !== undefined, title: blocked, onClick: () => run(action.label, async () => {
                        if (await api.runAction(item, action.id))
                            onSession();
                    }, action.confirm ?? undefined), children: action.label }, action.id));
            }), message && _jsx("span", { children: message }), error && _jsx("span", { className: "text-destructive", children: error })] }));
}
/** The actions the item's stage offers it now (decision 87); the backend decides which, and checks again on a click.
 * The bar stays while it has something to report, so an action that changed which ones match still shows its outcome. */
export function StageActions({ item, onDone, onSession }) {
    const runner = useRun(onDone);
    return item.actions.length > 0 || runner.message || runner.error ? _jsx(StageActionBar, { item: item, runner: runner, onSession: onSession }) : null;
}
