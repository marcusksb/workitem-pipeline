import { useEffect, useState } from "react";
import { api } from "./api";
import { isBlocked, waitsForNextMessage } from "./boardState";
import { resumable } from "./runStats";
import { Item, Run } from "./types";
import { useRun } from "./useRun";
import { IconBot, IconHistory, IconPlay, IconStop, IconUnlock } from "./icons";
import { ActionBar } from "./parts";
import { Button } from "@/components/ui/button";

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

  const canStart = item.approved && item.develops && !item.session && !isBlocked(item);

  return (
    <ActionBar className="empty:hidden">
      {canStart && (
        <Button variant="primary" disabled={busy} onClick={() => run("Start development", () => api.start(item))}>
          <IconPlay />
          Start development
        </Button>
      )}
      {!item.session && (
        <Button disabled={busy} onClick={() => run("Start session", () => api.startSession(item))}>
          <IconBot />
          Start agent session
        </Button>
      )}
      {last && !item.session && (
        <Button disabled={busy} title={`Continue the conversation started ${new Date(last.started * 1000).toLocaleString()}`} onClick={() => run("Resume session", () => api.resumeSession(item, last.session_id).finally(() => setReload((n) => n + 1)))}>
          <IconHistory />
          Resume last session
        </Button>
      )}
      {isBlocked(item) && !waitsForNextMessage(item) && (
        <Button disabled={busy} onClick={() => run("Clear blocked", () => api.clearBlocked(item))}>
          <IconUnlock />
          Clear blocked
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
  );
}
