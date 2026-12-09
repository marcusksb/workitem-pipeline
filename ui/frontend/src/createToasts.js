/** Item polls a gone session waits for its items before it counts as ended without one. */
const GRACE_POLLS = 2;
const sameSession = (a, b) => a.workspace === b.workspace && a.name === b.name;
/**
 * The create toasts after a poll. `itemsPolled` says `items` is a new item poll, which is what a gone session's grace counts. A `created` or
 * `ended` toast stays as it is; the caller removes it once it is dismissed.
 */
export function nextCreateToasts(previous, sessions, items, itemsPolled) {
    const next = previous.map((toast) => {
        if (toast.state === "created" || toast.state === "ended")
            return toast;
        const live = sessions.find((s) => sameSession(s, toast.session));
        if (live)
            return { ...toast, session: live, state: live.dead ? "ended" : live.waiting ? "waiting" : "running", misses: 0 };
        const made = (items ?? []).filter((item) => item.workspace === toast.session.workspace && item.created_by === toast.session.name);
        if (made.length > 0)
            return { ...toast, state: "created", items: made };
        const misses = toast.misses + (itemsPolled ? 1 : 0);
        return { ...toast, state: misses >= GRACE_POLLS ? "ended" : toast.state, misses };
    });
    const fresh = sessions
        .filter((s) => !previous.some((toast) => sameSession(toast.session, s)))
        .map((session) => ({ session, state: session.dead ? "ended" : session.waiting ? "waiting" : "running", items: [], misses: 0 }));
    return [...next, ...fresh];
}
/** Closing a toast with × kills its session only when it ended dead: the countdown never kills, so the terminal link to the crash output survives it. */
export const killsOnClose = (toast) => toast.state === "ended" && toast.session.dead;
