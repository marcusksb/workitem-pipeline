import { useState } from "react";
import { api } from "./api";
import { toggleTask, stripFrontmatter } from "./boardState";
import { parseFollowUps, removeFollowUp } from "./followUpList";
import { IconTrash } from "./icons";
import { ErrorText, Muted } from "./parts";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Item } from "./types";

type Props = { item: Item; content: string; onSaved: () => void };

/** The `## Follow-ups` tasks of a workitem: tick and remove. Each change saves at once through the brief endpoint,
 * so it is refused if the file changed since `content` was read, like the brief editor. */
export function FollowUps({ item, content, onSaved }: Props) {
  const body = stripFrontmatter(content);
  const followUps = parseFollowUps(body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async (next: string | undefined) => {
    if (next === undefined) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.editBrief(item, body, next);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  return (
    <div className="grid gap-3">
      {error && <ErrorText>{error}</ErrorText>}
      {followUps.length === 0 && <Muted className="italic">No follow-ups.</Muted>}
      <ul className="grid gap-1">
        {followUps.map((f) => (
          <li key={f.offset} className="flex items-start gap-2 text-[15px]">
            {/* Top-aligned: the box sits on the first line of a wrapped text, centred in the 28px row of the button. */}
            <input type="checkbox" className="mt-[7px]" checked={f.done} disabled={busy} aria-label={f.done ? "Reopen" : "Mark done"} onChange={() => void save(toggleTask(body, f.offset))} />
            <span className={cn("min-w-0 flex-1 py-[3px] [overflow-wrap:anywhere]", f.done && "text-muted-foreground line-through")}>{f.text}</span>
            <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" aria-label="Remove" disabled={busy} onClick={() => void save(removeFollowUp(body, f.offset))}>
              <IconTrash />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
