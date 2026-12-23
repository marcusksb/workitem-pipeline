import { expect, test } from "vitest";
import { ActivityKind } from "./activity";
import { dismissBlocked, Toast } from "./dismissBlocked";
import { item } from "./testFixtures";

const event = (kind: ActivityKind, dir: string) => ({ kind, item: item({ dir }), text: kind });
const toast = (id: number, ...events: Toast["events"]): Toast => ({ id, events, quip: "q", sticky: events.some((e) => e.kind === "blocked"), leaving: false });
const key = (dir: string) => `${item({ dir }).workspace}/${dir}`;

test("the viewed item's blocked toast leaves; other toasts stay as they are", () => {
  const toasts = [toast(1, event("blocked", "a")), toast(2, event("blocked", "b")), toast(3, event("done", "a")), toast(4, event("approved", "a"))];
  const next = dismissBlocked(toasts, key("a"), 4);
  expect(next[0]).toEqual({ ...toasts[0], leaving: true });
  expect(next.slice(1)).toEqual(toasts.slice(1));
});

test("a summary toast loses only that item's blocked line, and counts down once no blocked line is left", () => {
  const [kept] = dismissBlocked([toast(1, event("blocked", "a"), event("blocked", "b"), event("done", "c"))], key("a"), 4);
  expect(kept.events.map((e) => e.item.dir)).toEqual(["b", "c"]);
  expect(kept).toMatchObject({ sticky: true, leaving: false, quip: "q" });

  const [single] = dismissBlocked([toast(1, event("blocked", "a"), event("done", "a"))], key("a"), 4);
  expect(single.events.map((e) => e.kind)).toEqual(["done"]);
  expect(single.sticky).toBe(false);
  // It renders as a single toast now, with a quip of its own.
  expect(single.quip).not.toBe("q");
});

test("an emptied toast behind the ones on screen is removed, since it never animates out", () => {
  const toasts = [toast(1, event("blocked", "a")), toast(2, event("blocked", "b"))];
  expect(dismissBlocked(toasts, key("a"), 1)).toEqual([toasts[1]]);
});

test("returns the same array when nothing changes", () => {
  const toasts = [toast(1, event("done", "a"))];
  expect(dismissBlocked(toasts, key("a"), 4)).toBe(toasts);
});
