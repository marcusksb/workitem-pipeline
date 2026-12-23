import { ActivityEvent } from "./activity";
import { itemKey } from "./boardState";
import { quipFor } from "./quips";

export type Toast = { id: number; events: ActivityEvent[]; quip: string; sticky: boolean; leaving: boolean };

/**
 * The toasts once the item `key` (an `itemKey`) is viewed: its blocked lines go, since its question is on screen. A toast left without lines
 * slides out; one behind the `shown` newest is not rendered and so never ends its animation, and is removed here. The same array when
 * nothing changes.
 */
export function dismissBlocked(toasts: Toast[], key: string, shown: number): Toast[] {
  let changed = false;
  const next = toasts.flatMap((toast, i) => {
    const events = toast.events.filter((e) => !(e.kind === "blocked" && itemKey(e.item) === key));
    if (toast.leaving || events.length === toast.events.length) return [toast];
    changed = true;
    if (events.length === 0) return i < toasts.length - shown ? [] : [{ ...toast, leaving: true }];
    const quip = events.length === 1 ? quipFor(events[0].kind) : toast.quip;
    return [{ ...toast, events, quip, sticky: events.some((e) => e.kind === "blocked") }];
  });
  return changed ? next : toasts;
}
