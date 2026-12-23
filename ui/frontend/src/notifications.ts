import { activityEvents } from "./activity";
import { issueDone, itemKey, newlyMatching, readyToMerge } from "./boardState";
import { Item, Pipelines } from "./types";

/** What a row of the inbox is about: every sound of `useAlerts` and `ActivityToasts` has one (decision 124). */
export type InboxKind = "blocked" | "waiting" | "ready" | "approved" | "done" | "issue_done";

/**
 * One row of the inbox. `dir` is the item's folder; a create session's row (`waiting`) has none and names its `session` instead.
 * `at` is milliseconds since the epoch, `tab` the open page that recorded it.
 */
export type InboxEntry = { id: string; kind: InboxKind; workspace: string; dir: string; session?: string; title: string; text: string; at: number; read: boolean; tab?: string };

/** An entry before it is stored: no id, time or read flag yet. */
export type InboxEvent = Omit<InboxEntry, "id" | "at" | "read" | "tab">;

/** Entries kept; older ones fall off. */
export const CAP = 200;
/** Two events with the same key this close together are one: the other open tab saw it too. */
export const DEDUPE_MS = 60_000;
/**
 * The same for a blocked row already read that this tab recorded: its item was viewed, so a later block with the same reason is a new one.
 * Another tab's row keeps `DEDUPE_MS`, since a hidden tab polls up to a minute late and would report the block already seen.
 */
export const READ_DEDUPE_MS = 10_000;
export const INBOX_KEY = "workload.inbox";

/** The same thing happened: same kind, same item or session, same text (a blocked row's text carries its reason). */
const key = (e: InboxEvent) => `${e.kind}|${e.workspace}/${e.dir || e.session}|${e.text}`;

/** This open page, in the entries it records. */
const TAB = Math.random().toString(36).slice(2);

let counter = 0;

/** `fresh` added to `entries` at `now`, newest first, skipping any an entry with the same key already recorded within `DEDUPE_MS` (`READ_DEDUPE_MS` for a read blocked row of this `tab`), capped at `CAP`. */
export function addEntries(entries: InboxEntry[], fresh: InboxEvent[], now: number, tab = TAB): InboxEntry[] {
  const recent = new Set(entries.filter((e) => now - e.at < (e.read && e.kind === "blocked" && e.tab === tab ? READ_DEDUPE_MS : DEDUPE_MS)).map(key));
  const added: InboxEntry[] = [];
  for (const event of fresh) {
    if (recent.has(key(event))) continue;
    recent.add(key(event));
    added.unshift({ ...event, id: `${now}-${counter++}-${Math.random().toString(36).slice(2, 8)}`, at: now, read: false, tab });
  }
  return added.length === 0 ? entries : [...added, ...entries].slice(0, CAP);
}

export const markAllRead = (entries: InboxEntry[]): InboxEntry[] => (entries.some((e) => !e.read) ? entries.map((e) => (e.read ? e : { ...e, read: true })) : entries);

/** The blocked rows of the item `key` (an `itemKey`) marked read: it was viewed. They stay in the history. */
export function markBlockedRead(entries: InboxEntry[], key: string): InboxEntry[] {
  const seen = (e: InboxEntry) => !e.read && e.kind === "blocked" && `${e.workspace}/${e.dir}` === key;
  return entries.some(seen) ? entries.map((e) => (seen(e) ? { ...e, read: true } : e)) : entries;
}

export const unreadCount = (entries: InboxEntry[]) => entries.filter((e) => !e.read).length;

const KINDS: InboxKind[] = ["blocked", "waiting", "ready", "approved", "done", "issue_done"];

const isEntry = (e: unknown): e is InboxEntry => {
  if (!e || typeof e !== "object") return false;
  const o = e as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    KINDS.includes(o.kind as InboxKind) &&
    typeof o.workspace === "string" &&
    typeof o.dir === "string" &&
    typeof o.title === "string" &&
    typeof o.text === "string" &&
    typeof o.at === "number" &&
    typeof o.read === "boolean"
  );
};

/** The stored entries in `raw`; anything that does not parse is dropped. */
export function parseInbox(raw: string | null): InboxEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isEntry).slice(0, CAP) : [];
  } catch {
    return [];
  }
}

/** The inbox in localStorage; undefined when storage cannot be read, so the caller keeps what it has in memory. */
export function loadInbox(): InboxEntry[] | undefined {
  try {
    return parseInbox(localStorage.getItem(INBOX_KEY));
  } catch {
    return undefined;
  }
}

/** Writes the inbox to localStorage; false when it cannot (no storage, quota), and the inbox lives only as long as the page. */
export function saveInbox(entries: InboxEntry[]): boolean {
  try {
    localStorage.setItem(INBOX_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

const event = (kind: InboxKind, item: Item, text: string): InboxEvent => ({ kind, workspace: item.workspace, dir: item.dir, title: item.title, text });

/**
 * Every item row the change from `before` to `after` (two polls) brings: the toasts' events (`activityEvents`: done, PR approved, blocked)
 * plus a PR that became ready to merge and an issue that became done, as `useAlerts` chimes for them. Nothing on the first poll. Unlike the
 * toast, a block of the item open in the detail panel counts too: the inbox is the history.
 */
export function inboxEvents(before: Item[] | undefined, after: Item[], pipelines: Pipelines | undefined): InboxEvent[] {
  if (!before) return [];
  const events = activityEvents(before, after, pipelines).map((e) => event(e.kind, e.item, e.text));
  const was = (matches: (item: Item) => boolean) => new Set(before.filter(matches).map(itemKey));
  for (const item of newlyMatching(was(readyToMerge), after, readyToMerge)) events.push(event("ready", item, "PR ready to merge"));
  for (const item of newlyMatching(was(issueDone), after, issueDone)) events.push(event("issue_done", item, "Issue done"));
  return events;
}

/** "just now", "3 min ago", "2 h ago", "5 d ago". */
export function timeAgo(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

/** The tab title with the unread count in front: `(3) Workload`. */
export const inboxTitle = (base: string, unread: number) => (unread > 0 ? `(${unread}) ${base}` : base);

/** The tab title without an unread count in front, so a remounted page does not count twice: `(3) Workload` → `Workload`. */
export const baseTitle = (title: string) => title.replace(/^\(\d+\) /, "");
