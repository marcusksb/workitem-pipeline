import { FormEvent, useState } from "react";
import { api } from "./api";
import { Attachments, ComposerCard, ComposerSelect, ComposerSend, ComposerText } from "./Composer";
import { ErrorText } from "./parts";
import { composerWorkspace } from "./composerState";
import { canSendWith, useImagePaste, withImages } from "./imagePaste";

type Props = {
  /** Workspaces in view; a picker shows when there is more than one. */
  workspaces: string[];
  /** Where the composer floats (the main area); the whole page without one. */
  container?: HTMLElement | null;
  /** The text typed so far per workspace; App keeps it, so closing by accident and reopening continues it. */
  drafts: Record<string, string>;
  onDraft: (workspace: string, draft: string) => void;
  onClose: () => void;
  onStarted: (workspace: string, id: string) => void;
};

/** Starts a planning session (decisions 36, 105): a card floating centered over the main area with
 * one text area that grows with its content. Open while mounted; Escape or a click outside
 * closes it, except while a start is in flight, and the draft lives in App until a session starts. */
export function PlanComposer({ workspaces, container, drafts, onDraft, onClose, onStarted }: Props) {
  const [picked, setPicked] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const workspace = composerWorkspace(picked, workspaces);
  const input = (workspace && drafts[workspace]) ?? "";
  const setInput = (draft: string) => workspace && onDraft(workspace, draft);
  const pasted = useImagePaste(workspace);
  const sendable = canSendWith(input, pasted.images.length, busy, pasted.uploading);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!sendable || !workspace) return;
    setBusy(true);
    setError(undefined);
    try {
      const { id } = await api.createPlan(workspace, withImages(input, pasted.paths));
      onStarted(workspace, id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <ComposerCard title="New planning session" container={container} busy={busy} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-1 p-3">
        <ComposerText value={input} onChange={setInput} placeholder="What do you want to plan?" container={container} readOnly={busy} onPaste={pasted.onPaste} />
        <Attachments images={pasted.images} error={pasted.error} onRemove={pasted.remove} disabled={busy} />
        <div className="flex items-center gap-2">
          <p className="flex-1 px-1.5 text-[13px] leading-snug text-muted-foreground">The agent can read everything and create workitems, but cannot change code.</p>
          {workspaces.length > 1 && (
            <ComposerSelect label="Workspace" value={workspace} onChange={(e) => setPicked(e.target.value)}>
              {workspaces.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </ComposerSelect>
          )}
          <ComposerSend label="Start planning session" disabled={!sendable} />
        </div>
        {error && <ErrorText className="px-1.5 pb-1">{error}</ErrorText>}
      </form>
    </ComposerCard>
  );
}
