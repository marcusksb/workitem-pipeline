import { FormEvent, useLayoutEffect, useRef, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { api } from "./api";
import { cn } from "@/lib/utils";
import { submitOnEnter } from "./Dialog";
import { DialogContent } from "@/components/ui/dialog";
import { IconArrowUp, IconChevronDown } from "./icons";
import { ErrorText } from "./parts";
import { canSend, composerHeight, composerWorkspace } from "./composerState";

/** The text area's height with one line, in px; it grows from here. */
const MIN_HEIGHT = 48;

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

/** Starts a planning session (decisions 36, 105): a card floating at the bottom of the main area with
 * one text area that grows upward with its content. Open while mounted; Escape or a click outside
 * closes it, except while a start is in flight, and the draft lives in App until a session starts. */
export function PlanComposer({ workspaces, container, drafts, onDraft, onClose, onStarted }: Props) {
  const [picked, setPicked] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const text = useRef<HTMLTextAreaElement>(null);
  const workspace = composerWorkspace(picked, workspaces);
  const input = (workspace && drafts[workspace]) ?? "";
  const setInput = (draft: string) => workspace && onDraft(workspace, draft);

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
    if (!canSend(input, busy) || !workspace) return;
    setBusy(true);
    setError(undefined);
    try {
      const { id } = await api.createPlan(workspace, input);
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
          "plan-composer top-auto bottom-6 max-w-[640px] translate-y-0 gap-0 rounded-2xl p-0 data-[state=open]:slide-in-from-bottom-2 shadow-[0_12px_40px_-8px_rgb(0_0_0/0.3),0_2px_8px_-2px_rgb(0_0_0/0.08)]",
        )}
      >
        <DialogPrimitive.Title className="sr-only">New planning session</DialogPrimitive.Title>
        <form onSubmit={submit} className="flex flex-col gap-1 p-3">
          <textarea
            ref={text}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={submitOnEnter}
            placeholder="What do you want to plan?"
            aria-label="What do you want to plan?"
            rows={1}
            className="w-full resize-none bg-transparent px-1.5 py-1 text-[16px] leading-normal text-foreground outline-none placeholder:text-muted-foreground"
          />
          {/* Attachments (a row of files and a paperclip button left of the picker) go here later. */}
          <div className="flex items-center gap-2">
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
              disabled={!canSend(input, busy)}
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-primary text-primary-foreground transition-opacity outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconArrowUp />
            </button>
          </div>
          {error && <ErrorText className="px-1.5 pb-1">{error}</ErrorText>}
        </form>
      </DialogContent>
    </DialogPrimitive.Root>
  );
}
