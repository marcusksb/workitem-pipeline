import { useEffect, useState } from "react";
import { api } from "./api";
import { toggleTask, stripFrontmatter } from "./boardState";
import { addFollowUp, editFollowUp, parseFollowUps, removeFollowUp } from "./followUpList";
import { IconCheck, IconPencil, IconPlus, IconTrash, IconX } from "./icons";
import { ErrorText, Muted } from "./parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Item } from "./types";

type Props = { item: Item; content: string; onSaved: () => void; onDirtyChange: (dirty: boolean) => void };

/** The `## Follow-ups` tasks of a workitem: tick, add, edit and remove. Each change saves at once through the brief
 * endpoint, so it is refused if the file changed since `content` was read, like the brief editor. */
export function FollowUps({ item, content, onSaved, onDirtyChange }: Props) {
  const body = stripFrontmatter(content);
  const followUps = parseFollowUps(body);
  const [adding, setAdding] = useState("");
  /** The follow-up being edited, by bullet offset, with its draft text. */
  const [editing, setEditing] = useState<{ offset: number; text: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const editingFrom = editing && followUps.find((f) => f.offset === editing.offset)?.text;
  const dirty = adding.trim() !== "" || (editing !== undefined && editing.text !== editingFrom);
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  // The tab may go away while App still thinks it is dirty.
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const save = async (next: string | undefined, then?: () => void) => {
    if (next === undefined) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.editBrief(item, body, next);
      then?.();
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const add = () => adding.trim() && void save(addFollowUp(body, adding.trim()), () => setAdding(""));
  const saveEdit = () => editing?.text.trim() && void save(editFollowUp(body, editing.offset, editing.text.trim()), () => setEditing(undefined));
  const cancelEdit = () => setEditing(undefined);

  return (
    <div
      className="grid gap-3"
      onKeyDown={(e) => {
        // Escape drops an edit instead of closing the panel; it asks when the text changed.
        if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing || !editing) return;
        e.stopPropagation();
        if (!busy && (editing.text === editingFrom || confirm("Discard your changes?"))) cancelEdit();
      }}
    >
      {error && <ErrorText>{error}</ErrorText>}
      {followUps.length === 0 && <Muted className="italic">No follow-ups.</Muted>}
      <ul className="grid gap-1">
        {followUps.map((f) => (
          <li key={f.offset} className="flex items-center gap-2 text-[15px]">
            <input type="checkbox" checked={f.done} disabled={busy} aria-label={f.done ? "Reopen" : "Mark done"} onChange={() => void save(toggleTask(body, f.offset))} />
            {editing?.offset === f.offset ? (
              <>
                <Input
                  autoFocus
                  className="h-7 min-w-0 flex-1 px-1.5"
                  value={editing.text}
                  aria-label="Follow-up text"
                  onChange={(e) => setEditing({ offset: f.offset, text: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && saveEdit()}
                />
                <Button variant="ghost" size="icon" aria-label="Save" disabled={busy || !editing.text.trim()} onClick={saveEdit}>
                  <IconCheck />
                </Button>
                <Button variant="ghost" size="icon" aria-label="Cancel" disabled={busy} onClick={cancelEdit}>
                  <IconX />
                </Button>
              </>
            ) : (
              <>
                <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", f.done && "text-muted-foreground line-through")}>{f.text}</span>
                <Button variant="ghost" size="icon" aria-label="Edit" disabled={busy} onClick={() => setEditing({ offset: f.offset, text: f.text })}>
                  <IconPencil />
                </Button>
                <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" aria-label="Remove" disabled={busy} onClick={() => void save(removeFollowUp(body, f.offset))}>
                  <IconTrash />
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <Input
          className="h-8 min-w-0 flex-1"
          value={adding}
          placeholder="New follow-up"
          aria-label="New follow-up"
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()}
        />
        <Button variant="primary" disabled={busy || !adding.trim()} onClick={add}>
          <IconPlus />
          Add
        </Button>
      </div>
    </div>
  );
}
