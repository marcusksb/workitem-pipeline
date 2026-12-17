import { useCallback, useEffect, useRef, useState } from "react";
import { INBOX_KEY, InboxEvent, addEntries, inboxEvents, inboxTitle, loadInbox, markAllRead, saveInbox, unreadCount } from "./notifications";
import { AgentSession, Item, Pipelines } from "./types";

/**
 * The notification inbox (decision 120): its entries in localStorage, shared by every open tab through the `storage` event, fed by each
 * poll (`inboxEvents`) and by `add` (a create session that starts waiting). Opening it marks everything read; what was unread then (or
 * arrives while it is open) stays in `highlight` until it closes. The tab title carries the unread count.
 */
export function useInbox(items: Item[] | undefined, pipelines: Pipelines | undefined) {
  const [entries, setEntries] = useState(loadInbox);
  const [opened, setOpened] = useState(false);
  const [highlight, setHighlight] = useState<Set<string>>(() => new Set());
  const before = useRef<Item[]>(undefined);

  /** Read, change and write in one go, so another tab's entries written since are kept. */
  const add = useCallback((events: InboxEvent[]) => {
    if (events.length === 0) return;
    const next = addEntries(loadInbox(), events, Date.now());
    saveInbox(next);
    setEntries(next);
  }, []);

  useEffect(() => {
    if (!items) return;
    const events = inboxEvents(before.current, items, pipelines);
    before.current = items;
    add(events);
  }, [items, pipelines, add]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === INBOX_KEY || event.key === null) setEntries(loadInbox());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const unread = unreadCount(entries);

  useEffect(() => {
    if (!opened || unread === 0) return;
    const fresh = entries.filter((e) => !e.read).map((e) => e.id);
    setHighlight((shown) => new Set([...shown, ...fresh]));
    const next = markAllRead(loadInbox());
    saveInbox(next);
    setEntries(next);
  }, [opened, unread, entries]);

  const base = useRef(document.title);
  useEffect(() => {
    document.title = inboxTitle(base.current, unread);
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
