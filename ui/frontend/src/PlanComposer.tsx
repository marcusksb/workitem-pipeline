import { ClipboardEvent, DragEvent, FormEvent, useLayoutEffect, useRef, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { api } from "./api";
import { cn } from "@/lib/utils";
import { submitOnEnter } from "./Dialog";
import { DialogContent } from "@/components/ui/dialog";
import { IconArrowUp, IconChevronDown, IconPaperclip, IconX } from "./icons";
import { ErrorText } from "./parts";
import { PlanDraft, addFiles, attachmentError, canSend, composerHeight, composerWorkspace, emptyDraft, formatSize } from "./composerState";

/** The text area's height with one line, in px; it grows from here. */
const MIN_HEIGHT = 48;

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

/** Starts a planning session (decisions 36, 105, 109): a card floating centered over the main area with
 * one text area that grows with its content, and files to send with it (paperclip, paste or drop).
 * Open while mounted; Escape or a click outside closes it, except while a start is in flight, and
 * the draft lives in App until a session starts. */
export function PlanComposer({ workspaces, container, drafts, onDraft, onClose, onStarted }: Props) {
  const [picked, setPicked] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const text = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const workspace = composerWorkspace(picked, workspaces);
  const draft = (workspace && drafts[workspace]) || emptyDraft;
  const input = draft.text;
  const files = draft.files;
  const setInput = (text: string) => workspace && onDraft(workspace, { ...draft, text });
  const setFiles = (files: File[]) => workspace && onDraft(workspace, { ...draft, files });
  const attach = (added: File[]) => !busy && added.length > 0 && setFiles(addFiles(files, added));
  const tooLarge = attachmentError(files);

  const onPaste = (e: ClipboardEvent) => {
    const pasted = Array.from(e.clipboardData.files);
    if (pasted.length === 0) return;
    // A pasted screenshot is a file; pasted text stays text.
    e.preventDefault();
    attach(pasted);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    attach(Array.from(e.dataTransfer.files));
  };
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  useLayoutEffect(() => {
    const el = text.current;
    if (!el) return;
    el.style.height = "auto";
    const { height, scrolls } = composerHeight(el.scrollHeight, container?.clientHeight ?? window.innerHeight, MIN_HEIGHT);
    el.style.height = `${height}px`;
    el.style.overflowY = scrolls ? "auto" : "hidden";
  }, [input, container]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSend(input, busy, files) || !workspace) return;
    setBusy(true);
    setError(undefined);
    try {
      const { id } = await api.createPlan(workspace, input, files);
      onStarted(workspace, id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    // Closing while a start is in flight would let a reopened composer start the same plan again.
    <DialogPrimitive.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        container={container}
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          // Focus the text with the cursor at the end, once on open, so a reopened draft continues.
          const el = text.current;
          if (!el) return;
          e.preventDefault();
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }}
        overlayClassName={cn(container && "absolute", "bg-black/15 backdrop-blur-none")}
        className={cn(
          container && "absolute max-h-[calc(100%-3rem)]",
          "plan-composer max-w-[640px] gap-0 rounded-2xl p-0 data-[state=open]:zoom-in-[0.98] shadow-[0_12px_40px_-8px_rgb(0_0_0/0.3),0_2px_8px_-2px_rgb(0_0_0/0.08)]",
        )}
      >
        <DialogPrimitive.Title className="sr-only">New planning session</DialogPrimitive.Title>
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
          <textarea
            ref={text}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={submitOnEnter}
            onPaste={onPaste}
            placeholder="What do you want to plan?"
            aria-label="What do you want to plan?"
            rows={1}
            className="w-full resize-none bg-transparent px-1.5 py-1 text-[16px] leading-normal text-foreground outline-none placeholder:text-muted-foreground"
          />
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
              <label className="relative flex items-center rounded-md text-[14px] text-muted-foreground hover:bg-foreground/5 hover:text-foreground">
                <span className="sr-only">Workspace</span>
                <select
                  value={workspace}
                  onChange={(e) => setPicked(e.target.value)}
                  className="h-8 max-w-[12rem] cursor-pointer appearance-none truncate bg-transparent py-0 pr-6 pl-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 rounded-md"
                >
                  {workspaces.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-1.5" aria-hidden="true">
                  <IconChevronDown />
                </span>
              </label>
            )}
            <button
              type="submit"
              aria-label="Start planning session"
              title="Start (Enter)"
              disabled={!canSend(input, busy, files)}
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-primary text-primary-foreground transition-opacity outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconArrowUp />
            </button>
          </div>
          {(tooLarge ?? error) && <ErrorText className="px-1.5 pb-1">{tooLarge ?? error}</ErrorText>}
        </form>
      </DialogContent>
    </DialogPrimitive.Root>
  );
}
