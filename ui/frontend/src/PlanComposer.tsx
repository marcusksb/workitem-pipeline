import { ClipboardEvent, DragEvent, FormEvent, useRef, useState } from "react";
import { api } from "./api";
import { cn } from "@/lib/utils";
import { Attachments, ComposerCard, ComposerSelect, ComposerSend, ComposerText } from "./Composer";
import { IconPaperclip, IconX } from "./icons";
import { ErrorText } from "./parts";
import { PlanDraft, addFiles, attachmentError, composerWorkspace, emptyDraft, formatSize } from "./composerState";
import { canSendWith, imageFiles, pastesText, useImagePaste, withImages } from "./imagePaste";

type Props = {
  /** Workspaces in view; a picker shows when there is more than one. */
  workspaces: string[];
  /** Where the composer floats (the main area); the whole page without one. */
  container?: HTMLElement | null;
  /** The text and files so far per workspace; App keeps them, so closing by accident and reopening continues. */
  drafts: Record<string, PlanDraft>;
  onDraft: (workspace: string, draft: PlanDraft) => void;
  onClose: () => void;
  onStarted: (workspace: string, id: string) => void;
};

/** Starts a planning session (decisions 36, 105, 120, 123): a card floating centered over the main area with
 * one text area that grows with its content, pasted images named in the text (120) and files to send with it (paperclip, paste or drop; 123).
 * Open while mounted; Escape or a click outside closes it, except while a start is in flight, and
 * the draft lives in App until a session starts. */
export function PlanComposer({ workspaces, container, drafts, onDraft, onClose, onStarted }: Props) {
  const [picked, setPicked] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const workspace = composerWorkspace(picked, workspaces);
  const draft = (workspace && drafts[workspace]) || emptyDraft;
  const input = draft.text;
  const files = draft.files;
  const setInput = (text: string) => workspace && onDraft(workspace, { ...draft, text });
  const setFiles = (files: File[]) => workspace && onDraft(workspace, { ...draft, files });
  const attach = (added: File[]) => !busy && added.length > 0 && setFiles(addFiles(files, added));
  const tooLarge = attachmentError(files);
  const pasted = useImagePaste(workspace);
  const sendable = canSendWith(input, pasted.images.length, busy, pasted.uploading) && !tooLarge;

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    // Pasted text stays text, even when the clipboard also holds a rendering of it as an image (120).
    if (pastesText(e.clipboardData.types)) return;
    const all = Array.from(e.clipboardData.files);
    if (all.length === 0) return;
    // Images the backend saves go the way of every input's pasted images (120); any other file is
    // attached to the request (123).
    if (imageFiles(e.clipboardData.files).length === all.length) return pasted.onPaste(e);
    e.preventDefault();
    attach(all);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    attach(Array.from(e.dataTransfer.files));
  };
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!sendable || !workspace) return;
    setBusy(true);
    setError(undefined);
    try {
      const { id } = await api.createPlan(workspace, withImages(input, pasted.paths), files);
      onStarted(workspace, id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <ComposerCard title="New planning session" container={container} busy={busy} onClose={onClose}>
      <form
        onSubmit={submit}
        onDragOver={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
        onDrop={onDrop}
        className={cn("flex flex-col gap-1 rounded-2xl p-3", dragging && "bg-primary/5 ring-2 ring-primary/40 ring-inset")}
      >
        <ComposerText value={input} onChange={setInput} placeholder="What do you want to plan?" container={container} readOnly={busy} onPaste={onPaste} />
        <Attachments images={pasted.images} error={pasted.error} onRemove={pasted.remove} disabled={busy} />
        {files.length > 0 && (
          <ul aria-label="Attached files" className="flex flex-wrap gap-1.5 px-1 pb-1">
            {files.map((file, index) => (
              <li
                key={`${file.name}-${file.size}-${file.lastModified}`}
                className="flex max-w-[16rem] items-center gap-1 rounded-md border border-border bg-muted/50 py-0.5 pr-0.5 pl-2 text-[13px]"
              >
                <span className="truncate" title={file.name}>{file.name}</span>
                <span className="shrink-0 text-muted-foreground">{formatSize(file.size)}</span>
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  disabled={busy}
                  onClick={() => setFiles(files.filter((_, i) => i !== index))}
                  className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed"
                >
                  <IconX />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-2">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            aria-label="Files to attach"
            onChange={(e) => {
              attach(Array.from(e.target.files ?? []));
              // Picking the same file again after removing it fires a change.
              e.target.value = "";
            }}
          />
          <button
            type="button"
            aria-label="Attach files"
            title="Attach files (or paste or drop them)"
            disabled={busy}
            onClick={() => picker.current?.click()}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <IconPaperclip />
          </button>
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
        {(tooLarge ?? error) && <ErrorText className="px-1.5 pb-1">{tooLarge ?? error}</ErrorText>}
      </form>
    </ComposerCard>
  );
}
