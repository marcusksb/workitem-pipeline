import { useCallback, useEffect, useRef, useState } from "react";
import { INBOX_KEY, InboxEntry, InboxEvent, addEntries, baseTitle, inboxEvents, inboxTitle, loadInbox, markAllRead, markBlockedRead, saveInbox, unreadCount } from "./notifications";
import { AgentSession, Item, Pipelines } from "./types";

/**
 * The notification inbox (decision 124): its entries in localStorage, shared by every open tab through the `storage` event, fed by each
 * poll (`inboxEvents`) and by `add` (a create session that starts waiting). Opening it marks everything read; what was unread then (or
 * arrives while it is open) stays in `highlight` until it closes. Viewing an item (`viewedKey`) marks its blocked rows read. The tab title
 * carries the unread count.
 * Without working storage the entries live in memory: a failed read keeps them, and after a failed write (quota) storage holds less than
 * memory, so memory is read and other tabs' writes are ignored until a write succeeds again.
 */
export function useInbox(items: Item[] | undefined, pipelines: Pipelines | undefined, viewedKey: string | undefined) {
  const [entries, setEntries] = useState(() => loadInbox() ?? []);
  const latest = useRef(entries);
  const unsaved = useRef(false);
  const [opened, setOpened] = useState(false);
  const [highlight, setHighlight] = useState<Set<string>>(() => new Set());
  const before = useRef<Item[]>(undefined);

  /** Read, change and write in one go, so another tab's entries written since are kept. */
  const update = useCallback((change: (entries: InboxEntry[]) => InboxEntry[]) => {
    const stored = unsaved.current ? undefined : loadInbox();
    const next = change(stored ?? latest.current);
    unsaved.current = !saveInbox(next);
    latest.current = next;
    setEntries(next);
  }, []);

  const add = useCallback(
    (events: InboxEvent[]) => {
      if (events.length > 0) update((list) => addEntries(list, events, Date.now()));
    },
    [update],
  );

  useEffect(() => {
    if (!items) return;
    const events = inboxEvents(before.current, items, pipelines);
    before.current = items;
    add(events);
  }, [items, pipelines, add]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if ((event.key !== INBOX_KEY && event.key !== null) || unsaved.current) return;
      const stored = loadInbox();
      if (!stored) return;
      latest.current = stored;
      setEntries(stored);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const unread = unreadCount(entries);

  useEffect(() => {
    if (!opened || unread === 0) return;
    const fresh = entries.filter((e) => !e.read).map((e) => e.id);
    setHighlight((shown) => new Set([...shown, ...fresh]));
    update(markAllRead);
  }, [opened, unread, entries, update]);

  // After the effect above, so rows arriving while the inbox is open are still highlighted.
  useEffect(() => {
    if (viewedKey && markBlockedRead(entries, viewedKey) !== entries) update((list) => markBlockedRead(list, viewedKey));
  }, [viewedKey, entries, update]);

  useEffect(() => {
    const base = baseTitle(document.title);
    document.title = inboxTitle(base, unread);
    return () => {
      document.title = base;
    };
  }, [unread]);

  const addWaiting = useCallback(
    (session: AgentSession) => add([{ kind: "waiting", workspace: session.workspace, dir: "", session: session.name, title: session.purpose === "fix" ? "Board fix" : "New workitem", text: "Needs your answer" }]),
    [add],
  );

  /** The panel under the bell opens or closes; closing drops the highlight. */
  const setOpen = (open: boolean) => {
    setOpened(open);
    if (!open) setHighlight(new Set());
  };

  return { entries, unread, opened, highlight, setOpen, close: () => setOpen(false), addWaiting };
}
