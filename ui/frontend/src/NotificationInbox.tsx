import { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { agentTerminal } from "./api";
import { itemKey } from "./boardState";
import { InboxEntry, InboxKind, timeAgo } from "./notifications";
import { QUIPS } from "./quips";
import { Item } from "./types";

/** The toast's icon where there is a toast (`QUIPS`, the create toast's ✋); the chime and the fanfare get their own. */
const ICONS: Record<InboxKind, string> = {
  blocked: QUIPS.blocked.icon,
  waiting: "✋",
  ready: "🚀",
  approved: QUIPS.approved.icon,
  done: QUIPS.done.icon,
  issue_done: "🏁",
};

/** "Needs you" rows in the toasts' bad and wait tones, good news in the good tone. */
const TONES: Record<InboxKind, string> = {
  blocked: "border-l-blocked",
  waiting: "border-l-working",
  ready: "border-l-good",
  approved: "border-l-good",
  done: "border-l-good",
  issue_done: "border-l-good",
};

type Props = {
  entries: InboxEntry[];
  /** Entries unread when the inbox opened (or that arrived since), highlighted until it closes. */
  highlight: Set<string>;
  /** The polled items, to open a row's item and to show a removed one; undefined before the first poll. */
  items: Item[] | undefined;
  onOpen: (item: Item) => void;
  onClose: () => void;
};

/**
 * The panel under the bell: every notification, newest first, in one list for all workspaces (decision 123). A click opens the row's item,
 * or a create session's terminal, and closes the panel.
 */
export function NotificationInbox({ entries, highlight, items, onOpen, onClose }: Props) {
  const byKey = new Map((items ?? []).map((item) => [itemKey(item), item]));
  const now = Date.now();
  return (
    <>
      <h2 className="border-b border-border px-4 py-2.5 text-[15px] font-semibold">Notifications</h2>
      {entries.length === 0 ? (
        <p className="px-4 py-6 text-[15px] text-muted-foreground">No notifications yet.</p>
      ) : (
        <ul className="grid min-h-0 gap-1 overflow-y-auto p-2">
          {entries.map((entry) => {
            const item = entry.dir ? byKey.get(`${entry.workspace}/${entry.dir}`) : undefined;
            const removed = !!entry.dir && !!items && !item;
            const lines = (
              <>
                <span className="text-lg leading-none" aria-hidden>
                  {ICONS[entry.kind]}
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="truncate text-[15px] font-medium">{entry.text}</span>
                  <span className="truncate text-[14px] text-muted-foreground">
                    {entry.title} · {entry.workspace}
                    {removed && " · removed"}
                  </span>
                </span>
                <span className="shrink-0 text-[13px] text-muted-foreground">{timeAgo(entry.at, now)}</span>
              </>
            );
            const row = cn(
              "notification flex w-full items-center gap-3 rounded-md border-l-[3px] px-3 py-2 text-left",
              TONES[entry.kind],
              highlight.has(entry.id) && "unread bg-muted",
              removed ? "opacity-60" : "hover:bg-accent",
            );
            let body: ReactNode;
            if (entry.session) {
              body = (
                <a className={row} href={`/?terminal=${encodeURIComponent(agentTerminal(entry.workspace, entry.session))}`} target="_blank" rel="noreferrer" onClick={onClose}>
                  {lines}
                </a>
              );
            } else if (item) {
              body = (
                <button
                  type="button"
                  className={row}
                  onClick={() => {
                    onClose();
                    onOpen(item);
                  }}
                >
                  {lines}
                </button>
              );
            } else {
              body = <div className={row}>{lines}</div>;
            }
            return <li key={entry.id}>{body}</li>;
          })}
        </ul>
      )}
    </>
  );
}
