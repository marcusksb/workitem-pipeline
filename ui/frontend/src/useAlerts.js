import { useEffect, useRef } from "react";
import { alertsFor, blockedKey, isBlocked, issueDone, itemKey, newlyBlocked, newlyMatching, readyToMerge } from "./boardState";
let audio;
/** Browsers only allow sound and the permission prompt after a click, so arm both on the first one. */
function arm() {
    audio ??= new AudioContext();
    void audio.resume();
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
        void Notification.requestPermission();
    }
}
/** Plays `notes` (Hz) one after another, `step` seconds apart. */
function play(notes, step = 0.4) {
    const ctx = audio;
    if (!ctx || ctx.state !== "running")
        return;
    notes.forEach((frequency, i) => {
        const start = ctx.currentTime + i * step;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0.2, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.4);
    });
}
export const beep = () => play([880]);
/** Rising fourth: a PR waits only for the merge button. */
const chime = () => play([659, 880], 0.12);
/** Major arpeggio: the issue is done. */
const fanfare = () => play([523, 659, 784, 1047], 0.1);
const matching = (items, matches) => new Set(items.filter(matches).map(itemKey));
/**
 * Beep, plus a notification while the page is not focused, when an item becomes blocked; a chime when its PR becomes ready to merge, a fanfare
 * when its issue becomes done. Items already in that state on first load stay quiet, and so does the item open in the detail panel
 * (`openKey`) while the page has focus. Clicking a notification calls `onOpen` with the item.
 */
export function useAlerts(items, onOpen, openKey) {
    // A notification is clicked long after it is shown, so it must call the latest `onOpen`, not the one of its render.
    const openRef = useRef(onOpen);
    openRef.current = onOpen;
    // Read when a poll arrives, so opening another item does not rerun the effects.
    const openKeyRef = useRef(openKey);
    openKeyRef.current = openKey;
    const seen = useRef(undefined);
    const ready = useRef(undefined);
    const done = useRef(undefined);
    useEffect(() => {
        window.addEventListener("pointerdown", arm, { once: true });
        window.addEventListener("keydown", arm, { once: true });
        return () => {
            window.removeEventListener("pointerdown", arm);
            window.removeEventListener("keydown", arm);
        };
    }, []);
    useEffect(() => {
        if (!items)
            return;
        if (ready.current && newlyMatching(ready.current, items, readyToMerge).length > 0)
            chime();
        if (done.current && newlyMatching(done.current, items, issueDone).length > 0)
            fanfare();
        ready.current = matching(items, readyToMerge);
        done.current = matching(items, issueDone);
    }, [items]);
    useEffect(() => {
        if (!items)
            return;
        const focused = document.hasFocus();
        const fresh = seen.current ? newlyBlocked(seen.current, items).filter(alertsFor(openKeyRef.current, focused)) : [];
        seen.current = new Set(items.filter(isBlocked).map(blockedKey));
        if (fresh.length === 0)
            return;
        beep();
        // While the page has focus, the toasts show it already.
        if (focused)
            return;
        if (typeof Notification === "undefined" || Notification.permission !== "granted")
            return;
        for (const item of fresh) {
            const note = new Notification(`Workitem blocked (${item.workspace})`, { body: `${item.dir}: ${item.agent_status}` });
            note.onclick = () => {
                window.focus();
                openRef.current(item);
            };
        }
    }, [items]);
}
