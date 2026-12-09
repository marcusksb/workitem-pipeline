import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import confetti from "canvas-confetti";
import { useEffect, useRef, useState } from "react";
import { activityEvents } from "./activity";
import { agentTerminal, api } from "./api";
import { alertsFor } from "./boardState";
import { killsOnClose, nextCreateToasts } from "./createToasts";
import { QUIPS, quipFor } from "./quips";
import { beep } from "./useAlerts";
/** Toasts on screen at once; older ones wait behind "+N more". */
const SHOWN = 4;
/** A poll with more events than this becomes one summary toast. */
const BURST = 4;
const tone = (kind) => (kind === "blocked" ? "tone-bad" : "tone-good");
const sessionKey = (session) => `${session.workspace}/${session.name}`;
/**
 * A toast for each item done, PR approved or item newly blocked between two polls (see `activityEvents`), bottom left of the board, clear of the detail panel,
 * newest on top, with confetti when an item is done. Toasts leave when their countdown bar runs out (paused while hovered); blocked ones stay. Clicking one calls `onOpen`.
 * The item open in the detail panel (`openKey`) gets no blocked toast while the page has focus.
 * Above them, outside the "+N more" count, one toast per `wi-new-*` create session (decision 75, see `nextCreateToasts`); × on the toast of a dead one kills it (`killsOnClose`).
 */
export function ActivityToasts({ items, sessions, pipelines, onOpen, openKey }) {
    const before = useRef(undefined);
    const nextId = useRef(0);
    const [toasts, setToasts] = useState([]);
    // Read when a poll arrives, so opening another item does not rerun the effect.
    const openKeyRef = useRef(openKey);
    openKeyRef.current = openKey;
    useEffect(() => {
        if (!items)
            return;
        const alerts = alertsFor(openKeyRef.current, document.hasFocus());
        const events = activityEvents(before.current, items, pipelines).filter((e) => e.kind !== "blocked" || alerts(e.item));
        if (events.some((e) => e.kind === "done")) {
            void confetti({ particleCount: 160, spread: 100, startVelocity: 60, origin: { x: 0.5, y: 1 }, disableForReducedMotion: true });
        }
        before.current = items;
        if (events.length === 0)
            return;
        const groups = events.length > BURST ? [events] : events.map((e) => [e]);
        const fresh = groups.map((group) => ({
            id: nextId.current++,
            events: group,
            quip: group.length === 1 ? quipFor(group[0].kind) : "A lot happened while you blinked.",
            sticky: group.some((e) => e.kind === "blocked"),
            leaving: false,
        }));
        setToasts((shown) => [...shown, ...fresh]);
    }, [items, pipelines]);
    const [creates, setCreates] = useState([]);
    const createsRef = useRef([]);
    const leftCreates = useRef(new Set());
    const [leavingCreates, setLeavingCreates] = useState([]);
    const polledItems = useRef(undefined);
    useEffect(() => {
        if (!sessions)
            return;
        const itemsPolled = items !== polledItems.current;
        polledItems.current = items;
        const previous = createsRef.current;
        const next = nextCreateToasts(previous, sessions.filter((s) => !leftCreates.current.has(sessionKey(s))), items, itemsPolled);
        const startsWaiting = (toast) => toast.state === "waiting" && previous.find((p) => sessionKey(p.session) === sessionKey(toast.session))?.state !== "waiting";
        if (next.some(startsWaiting))
            beep();
        createsRef.current = next;
        setCreates(next);
    }, [sessions, items]);
    const dismissCreate = (key) => setLeavingCreates((leaving) => (leaving.includes(key) ? leaving : [...leaving, key]));
    const closeCreate = (toast) => {
        dismissCreate(sessionKey(toast.session));
        if (killsOnClose(toast))
            api.killAgentSession(toast.session).catch((e) => console.error("killing the create session failed", e));
    };
    const createEnded = (key) => (e) => {
        if (e.animationName === "toast-countdown")
            dismissCreate(key);
        if (e.animationName !== "toast-out")
            return;
        leftCreates.current.add(key);
        createsRef.current = createsRef.current.filter((t) => sessionKey(t.session) !== key);
        setCreates(createsRef.current);
        setLeavingCreates((leaving) => leaving.filter((k) => k !== key));
    };
    const dismiss = (id) => setToasts((shown) => shown.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    const ended = (id) => (e) => {
        if (e.animationName === "toast-countdown")
            dismiss(id);
        if (e.animationName === "toast-out")
            setToasts((shown) => shown.filter((t) => t.id !== id));
    };
    const open = (toast, item) => {
        dismiss(toast.id);
        onOpen(item);
    };
    if (toasts.length === 0 && creates.length === 0)
        return null;
    const hidden = toasts.length - SHOWN;
    return (_jsxs("div", { className: "activity-toasts", "aria-live": "polite", children: [creates.map((toast) => {
                const key = sessionKey(toast.session);
                return (_jsx("div", { className: `toast-wrap${leavingCreates.includes(key) ? " leaving" : ""}`, onAnimationEnd: createEnded(key), children: _jsx(CreateToastView, { toast: toast, leaving: leavingCreates.includes(key), onDismiss: () => closeCreate(toast), onOpen: (item) => {
                            dismissCreate(key);
                            onOpen(item);
                        } }) }, key));
            }), toasts.slice(-SHOWN).reverse().map((toast) => {
                const [first] = toast.events;
                const single = toast.events.length === 1;
                return (_jsx("div", { className: `toast-wrap${toast.leaving ? " leaving" : ""}`, onAnimationEnd: ended(toast.id), children: _jsxs("div", { className: `toast ${single ? tone(first.kind) : ""}`, role: "status", children: [_jsxs("div", { className: "toast-inner", children: [_jsx("span", { className: `toast-icon icon-${single ? first.kind : "burst"}`, "aria-hidden": true, children: single ? QUIPS[first.kind].icon : "🌪️" }), single ? (_jsx(ToastBody, { event: first, quip: toast.quip, onOpen: () => open(toast, first.item) })) : (_jsxs("div", { className: "toast-body", children: [_jsxs("span", { className: "toast-text", children: [toast.events.length, " things happened"] }), _jsx("span", { className: "toast-quip", children: toast.quip }), _jsx("ul", { className: "toast-list", children: toast.events.map((event, i) => (_jsx("li", { children: _jsxs("button", { type: "button", onClick: () => open(toast, event.item), children: [QUIPS[event.kind].icon, " ", event.text, " \u00B7 ", event.item.title] }) }, i))) })] })), _jsx("button", { type: "button", className: "toast-close", "aria-label": "Dismiss", onClick: () => dismiss(toast.id), children: "\u00D7" })] }), !toast.sticky && !toast.leaving && _jsx("span", { className: "toast-countdown" })] }) }, toast.id));
            }), hidden > 0 && _jsxs("div", { className: "toast-more", children: ["+", hidden, " more"] })] }));
}
const CREATE_TONES = { running: "", waiting: "tone-wait", created: "tone-good", ended: "" };
/** A create session's toast: running and waiting ones stay (they are the only way to its terminal), created and ended ones count down. */
function CreateToastView({ toast, leaving, onDismiss, onOpen }) {
    const { session, state, items } = toast;
    const live = state === "running" || state === "waiting";
    const fixes = session.purpose === "fix";
    const terminal = (_jsx("a", { className: "toast-link", href: `/?terminal=${encodeURIComponent(agentTerminal(session.workspace, session.name))}`, target: "_blank", rel: "noreferrer", children: "Open terminal \u2197" }));
    return (_jsxs("div", { className: `toast ${CREATE_TONES[state]}`, role: "status", children: [_jsxs("div", { className: "toast-inner", children: [state === "running" ? _jsx("span", { className: "toast-spinner", "aria-hidden": true }) : _jsx("span", { className: "toast-icon", "aria-hidden": true, children: state === "waiting" ? "✋" : state === "created" ? "✨" : "💤" }), _jsxs("div", { className: "toast-body", children: [state === "running" && _jsx("span", { className: "toast-text", children: fixes ? "Fixing board…" : "Creating workitem…" }), state === "waiting" && _jsx("span", { className: "toast-text", children: "Needs your answer" }), state === "ended" && _jsx("span", { className: "toast-text", children: fixes ? "Board fix ended" : "Ended without a workitem" }), state === "created" ? (_jsx("ul", { className: "toast-list", children: items.map((item) => (_jsx("li", { children: _jsxs("button", { type: "button", onClick: () => onOpen(item), children: ["Created: ", item.title] }) }, item.dir))) })) : (_jsx("span", { className: "toast-item", children: _jsx("span", { className: "toast-workspace", children: session.workspace }) })), state === "ended" && _jsxs("span", { className: "toast-quip", children: ["Check the board", session.dead ? " or the terminal" : "", "."] }), (live || session.dead) && terminal] }), !live && (_jsx("button", { type: "button", className: "toast-close", "aria-label": "Dismiss", onClick: onDismiss, children: "\u00D7" }))] }), !live && !leaving && _jsx("span", { className: "toast-countdown" })] }));
}
function ToastBody({ event, quip, onOpen }) {
    const lines = (_jsxs(_Fragment, { children: [_jsx("span", { className: "toast-text", children: event.text }), _jsxs("span", { className: "toast-item", children: [event.item.title, " ", _jsxs("span", { className: "toast-workspace", children: ["\u00B7 ", event.item.workspace] })] }), _jsx("span", { className: "toast-quip", children: quip })] }));
    return onOpen ? (_jsx("button", { type: "button", className: "toast-body", onClick: onOpen, children: lines })) : (_jsx("div", { className: "toast-body", children: lines }));
}
