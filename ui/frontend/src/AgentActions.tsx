import { FormEvent, useEffect, useState } from "react";
import { api } from "./api";
import { isBlocked, showsBlockedBar } from "./boardState";
import { resumable } from "./runStats";
import { Item, Run } from "./types";
import { useRun } from "./useRun";
import { IconHistory, IconMessage, IconPlay, IconStop, IconTerminalSquare, IconUnlock } from "./icons";
import { ActionBar } from "./parts";
import { Button } from "@/components/ui/button";
import { Attachments, ComposerSend, ComposerText } from "./Composer";
import { runRequest, typedCommand } from "./chatEvents";
import { canSendWith, useImagePaste, withImages } from "./imagePaste";

/** A turn runs while the item is `working` or waits on a permission request; moving the session then cuts it off. The terminal may be mid-work too. */
const switchConfirm = (item: Item) =>
  item.agent_status === "working" || item.agent_status.startsWith("blocked: permission: ") ? `The agent is working. Moving "${item.title}" to the ${item.switch_to} cuts off what it is doing. Continue?` : undefined;

/** Agent controls shown above the terminal; the backend enforces the same rules. */
export function AgentActions({ item, onDone }: { item: Item; onDone: () => void }) {
  const { busy, message, error, run } = useRun(onDone);

  // The newest run is what Resume continues; only an item without a session can resume.
  const [last, setLast] = useState<Run>();
  // Bumped after each resume attempt: a refused one may mean a newer run to offer.
  const [reload, setReload] = useState(0);
  useEffect(() => {
    setLast(undefined);
    if (item.session) return;
    let stale = false;
    api.runs(item).then((report) => !stale && setLast(resumable(report.runs, item.stage)), () => {});
    return () => {
      stale = true;
    };
  }, [item.workspace, item.dir, item.stage, item.session, reload]);

  const [text, setText] = useState("");
  const pasted = useImagePaste(item.workspace);
  const sendable = canSendWith(text, pasted.images.length, busy, pasted.uploading);
  const startSession = (e: FormEvent) => {
    e.preventDefault();
    if (!sendable) return;
    // A `!cmd` line runs through the Bash tool, as in the chat composer (decision 116); the images' lines make it more than one line, so with an image it goes out as text.
    const message = withImages(text, pasted.paths);
    const command = typedCommand(message);
    const ids = pasted.images.map((i) => i.id);
    void run("Start session", () =>
      api.startSession(item, command ? runRequest(command) : message).then(() => {
        setText("");
        pasted.remove(...ids);
      }),
    );
  };

  const canStart = item.approved && item.develops && !item.session && !isBlocked(item);

  return (
    <>
      <ActionBar className="empty:hidden">
        {canStart && (
          <Button variant="primary" disabled={busy} onClick={() => run("Start development", () => api.start(item))}>
            <IconPlay />
            Start development
          </Button>
        )}
        {last && !item.session && (
          <Button disabled={busy} title={`Continue the conversation started ${new Date(last.started * 1000).toLocaleString()}`} onClick={() => run("Resume session", () => api.resumeSession(item, last.session_id).finally(() => setReload((n) => n + 1)))}>
            <IconHistory />
            Resume last session
          </Button>
        )}
        {showsBlockedBar(item, "agent") && (
          <Button disabled={busy} onClick={() => run("Clear blocked", () => api.clearBlocked(item))}>
            <IconUnlock />
            Clear blocked
          </Button>
        )}
        {item.switch_to && (
          <Button
            disabled={busy}
            title={item.switch_to === "terminal" ? "End the chat and continue the same conversation in the terminal" : "End the terminal and continue the same conversation in the chat"}
            onClick={() => run("Switch session", () => api.switchSession(item, item.switch_to!), switchConfirm(item))}
          >
            {item.switch_to === "terminal" ? <IconTerminalSquare /> : <IconMessage />}
            {item.switch_to === "terminal" ? "Open in terminal" : "Back to chat"}
          </Button>
        )}
        {item.session && (
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => run("Kill session", () => api.killSession(item), `Kill the agent session for "${item.title}"? The dispatcher may retry it.`)}
          >
            <IconStop />
            Kill session
          </Button>
        )}
        {message && <span>{message}</span>}
        {error && <span className="text-destructive">{error}</span>}
      </ActionBar>
      {!item.session && (
        <form onSubmit={startSession} className="flex items-end gap-2 rounded-2xl border border-border bg-card p-2 shadow-sm">
          <div className="min-w-0 flex-1">
            <ComposerText value={text} onChange={setText} placeholder="Message the agent to start a session…" readOnly={busy} onPaste={pasted.onPaste} autoFocus />
            <Attachments images={pasted.images} error={pasted.error} onRemove={pasted.remove} disabled={busy} />
          </div>
          <ComposerSend label="Start agent session" disabled={!sendable} />
        </form>
      )}
    </>
  );
}
