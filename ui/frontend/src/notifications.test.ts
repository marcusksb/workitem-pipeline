import { describe, expect, it } from "vitest";
import { CAP, DEDUPE_MS, InboxEvent, addEntries, baseTitle, inboxEvents, inboxTitle, loadInbox, markAllRead, markBlockedRead, READ_DEDUPE_MS, parseInbox, saveInbox, timeAgo, unreadCount } from "./notifications";
import { item, stage } from "./testFixtures";
import { Pipelines, Review } from "./types";

const flow: Pipelines = {
  app: [{ name: "default", pipeline: { repo: "/r/app", order: [], entry: "todo", stages: [{ ...stage("todo"), next: ["done"] }, stage("done")] }, error: null, watched: [], paused: [], problems: {} }],
};

const review = (over: Partial<Review> = {}): Review => ({ state: "open", approval: "review_required", approved_by_me: false, merge: "mergeable", ci: "pending", failed: [], ...over });
const ready = review({ approval: "approved", ci: "passing" });
const kinds = (before: Parameters<typeof item>[0], after: Parameters<typeof item>[0]) =>
  inboxEvents([item(before)], [item(after)], flow).map((e) => [e.kind, e.text]);

const blocked = (reason: string, dir = "x"): InboxEvent => ({ kind: "blocked", workspace: "app", dir, title: dir, text: `Blocked: ${reason}` });

describe("inboxEvents", () => {
  it("stays quiet on the first poll and when nothing changed", () => {
    expect(inboxEvents(undefined, [item({ agent_status: "blocked: a" })], flow)).toEqual([]);
    expect(kinds({ review: ready }, { review: ready })).toEqual([]);
  });

  it("has a row for each sound: done, approved, blocked, ready to merge and issue done", () => {
    expect(kinds({ stage: "todo" }, { stage: "done" })).toEqual([["done", "Done"]]);
    expect(kinds({ review: review() }, { review: review({ approval: "approved" }) })).toEqual([["approved", "PR approved"]]);
    expect(kinds({ agent_status: "working" }, { agent_status: "blocked: why" })).toEqual([["blocked", "Blocked: why"]]);
    expect(kinds({ review: review({ approval: "approved" }) }, { review: ready })).toEqual([["ready", "PR ready to merge"]]);
    expect(kinds({ issue_status_category: "progress" }, { issue_status_category: "done" })).toEqual([["issue_done", "Issue done"]]);
  });

  it("carries the item's workspace, folder and title", () => {
    const [e] = inboxEvents([item({ dir: "d", title: "T" })], [item({ dir: "d", title: "T", agent_status: "blocked: q" })], flow);
    expect(e).toEqual({ kind: "blocked", workspace: "app", dir: "d", title: "T", text: "Blocked: q" });
  });
});

describe("addEntries", () => {
  it("adds newest first, unread, in the order they came", () => {
    const one = addEntries([], [blocked("a")], 1000);
    const two = addEntries(one, [blocked("b", "y"), blocked("c", "z")], 2000);
    expect(two.map((e) => [e.text, e.at, e.read])).toEqual([
      ["Blocked: c", 2000, false],
      ["Blocked: b", 2000, false],
      ["Blocked: a", 1000, false],
    ]);
    expect(new Set(two.map((e) => e.id)).size).toBe(3);
  });

  it("skips what another tab recorded just now, but not a new reason or a later repeat", () => {
    const one = addEntries([], [blocked("a")], 0);
    expect(addEntries(one, [blocked("a")], 3000)).toBe(one);
    expect(addEntries(one, [blocked("a"), blocked("a")], 3000)).toHaveLength(1);
    expect(addEntries(one, [blocked("b")], 3000)).toHaveLength(2);
    expect(addEntries(one, [blocked("a")], DEDUPE_MS)).toHaveLength(2);
  });

  it("records a block with the same reason again soon after the first was read", () => {
    const read = markBlockedRead(addEntries([], [blocked("a")], 0), "app/x");
    expect(addEntries(read, [blocked("a")], READ_DEDUPE_MS - 1)).toBe(read);
    expect(unreadCount(addEntries(read, [blocked("a")], READ_DEDUPE_MS))).toBe(1);
  });

  it("holds back a read block another tab recorded for the whole window, as this tab may poll late", () => {
    const read = markBlockedRead(addEntries([], [blocked("a")], 0, "other"), "app/x");
    expect(addEntries(read, [blocked("a")], DEDUPE_MS - 1, "this")).toBe(read);
    expect(unreadCount(addEntries(read, [blocked("a")], DEDUPE_MS, "this"))).toBe(1);
  });

  it("keeps the newest CAP entries", () => {
    let entries = addEntries([], [blocked("first")], 0);
    for (let i = 0; i < CAP; i++) entries = addEntries(entries, [blocked(String(i))], 1);
    expect(entries).toHaveLength(CAP);
    expect(entries.some((e) => e.text === "Blocked: first")).toBe(false);
  });
});

describe("read state", () => {
  it("counts unread entries and marks all read", () => {
    const entries = addEntries([], [blocked("a"), blocked("b")], 0);
    expect(unreadCount(entries)).toBe(2);
    const read = markAllRead(entries);
    expect(unreadCount(read)).toBe(0);
    expect(markAllRead(read)).toBe(read);
  });

  it("puts the count in the tab title", () => {
    expect(inboxTitle("Workload", 3)).toBe("(3) Workload");
    expect(inboxTitle("Workload", 0)).toBe("Workload");
  });

  it("takes the count off a title that already has one, so a remount does not count twice", () => {
    expect(baseTitle("(3) Workload")).toBe("Workload");
    expect(baseTitle("Workload")).toBe("Workload");
    expect(inboxTitle(baseTitle(inboxTitle("Workload", 3)), 2)).toBe("(2) Workload");
  });
});

describe("storage", () => {
  it("says when there is no storage instead of reading an empty inbox", () => {
    // vitest runs in node: there is no localStorage
    expect(loadInbox()).toBeUndefined();
    expect(saveInbox([])).toBe(false);
  });
});

describe("parseInbox", () => {
  it("reads what was stored and drops what does not parse", () => {
    const entries = addEntries([], [blocked("a")], 5);
    expect(parseInbox(JSON.stringify(entries))).toEqual(entries);
    expect(parseInbox(null)).toEqual([]);
    expect(parseInbox("not json")).toEqual([]);
    expect(parseInbox("{}")).toEqual([]);
    expect(parseInbox(JSON.stringify([{ id: "x" }, ...entries]))).toEqual(entries);
  });
});

describe("timeAgo", () => {
  it("says how long ago, coarsely", () => {
    expect(timeAgo(0, 30_000)).toBe("just now");
    expect(timeAgo(0, 3 * 60_000)).toBe("3 min ago");
    expect(timeAgo(0, 2 * 3_600_000)).toBe("2 h ago");
    expect(timeAgo(0, 5 * 86_400_000)).toBe("5 d ago");
  });
});

it("viewing an item marks only its blocked rows read and keeps them", () => {
  const rows = addEntries(
    [],
    [
      { kind: "blocked", workspace: "w", dir: "a", title: "A", text: "Blocked: x" },
      { kind: "done", workspace: "w", dir: "a", title: "A", text: "Done" },
      { kind: "blocked", workspace: "w", dir: "b", title: "B", text: "Blocked: y" },
    ],
    0,
  );
  const next = markBlockedRead(rows, "w/a");
  expect(next).toHaveLength(3);
  expect(next.filter((e) => e.read).map((e) => `${e.kind} ${e.dir}`)).toEqual(["blocked a"]);
  expect(markBlockedRead(next, "w/a")).toBe(next);
});
