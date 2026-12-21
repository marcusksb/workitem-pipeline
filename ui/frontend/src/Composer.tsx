import { ChangeEvent, ClipboardEvent, ReactNode, useLayoutEffect, useRef } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";
import { submitOnEnter } from "./Dialog";
import { DialogContent } from "@/components/ui/dialog";
import { IconArrowUp, IconChevronDown } from "./icons";
import { composerHeight } from "./composerState";
import { PastedImage } from "./imagePaste";
import { ErrorText } from "./parts";

/** The parts of the floating composer card (decision 105): the plan composer and the New workitem
 * dialog are both built from them, so they look and behave alike. */

/** The text area's height with one line, in px; it grows from here. */
const MIN_HEIGHT = 48;

type CardProps = {
  /** The dialog's name for screen readers; the card shows no title. */
  title: string;
  /** Where the card floats (the main area); the whole page without one. */
  container?: HTMLElement | null;
  /** Closing is blocked while a request is in flight, so a reopened card cannot send the same thing twice. */
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
};

/** A card floating centered over the main area. Open while mounted; Escape or a click outside closes it. */
export function ComposerCard({ title, container, busy, onClose, children }: CardProps) {
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        container={container}
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          // Focus the text with the cursor at the end, once on open, so a reopened draft continues.
          const el = (e.currentTarget as HTMLElement).querySelector("textarea");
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
        <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
        {children}
      </DialogContent>
    </DialogPrimitive.Root>
  );
}

type TextProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** The accessible name; the placeholder when omitted. */
  label?: string;
  /** The area the card floats in; the text grows up to 40% of its height. */
  container?: HTMLElement | null;
  /** Set while the text is being sent: a successful send clears the draft, so text typed meanwhile would be lost. */
  readOnly?: boolean;
  /** The caller handles a paste: images (`useImagePaste`) and, in the plan composer, files (decision 123). */
  onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  /** Takes focus when it mounts. */
  autoFocus?: boolean;
};

/** The borderless text area, growing with its content; Enter submits the form, Shift+Enter adds a line. */
export function ComposerText({ value, onChange, placeholder, label = placeholder, container, readOnly, onPaste, autoFocus }: TextProps) {
  const text = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = text.current;
    if (!el) return;
    el.style.height = "auto";
    const { height, scrolls } = composerHeight(el.scrollHeight, container?.clientHeight ?? window.innerHeight, MIN_HEIGHT);
    el.style.height = `${height}px`;
    el.style.overflowY = scrolls ? "auto" : "hidden";
  }, [value, container]);
  return (
    <textarea
      ref={text}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={submitOnEnter}
      // Read-only while the form is being sent: a paste then would upload an image nothing sends.
      onPaste={readOnly ? undefined : onPaste}
      placeholder={placeholder}
      aria-label={label}
      readOnly={readOnly}
      autoFocus={autoFocus}
      rows={1}
      className="w-full resize-none bg-transparent px-1.5 py-1 text-[16px] leading-normal text-foreground outline-none placeholder:text-muted-foreground"
    />
  );
}

/** The compact picker (`name ▾`) beside the send button. */
export function ComposerSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (e: ChangeEvent<HTMLSelectElement>) => void; children: ReactNode }) {
  return (
    <label className="relative flex items-center rounded-md text-[14px] text-muted-foreground hover:bg-foreground/5 hover:text-foreground">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={onChange}
        className="h-8 max-w-[12rem] cursor-pointer appearance-none truncate bg-transparent py-0 pr-6 pl-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 rounded-md"
      >
        {children}
      </select>
      <span className="pointer-events-none absolute right-1.5" aria-hidden="true">
        <IconChevronDown />
      </span>
    </label>
  );
}

/** The round arrow button that submits the form. */
export function ComposerSend({ label, disabled }: { label: string; disabled: boolean }) {
  return (
    <button
      type="submit"
      aria-label={label}
      title={`${label} (Enter)`}
      disabled={disabled}
      className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-primary text-primary-foreground transition-opacity outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-40"
    >
      <IconArrowUp />
    </button>
  );
}

/** The pasted images as thumbnails with a remove button, and the upload error; nothing without either. */
export function Attachments({ images, error, onRemove, disabled }: { images: PastedImage[]; error?: string; onRemove: (id: number) => void; disabled?: boolean }) {
  if (!images.length && !error) return null;
  return (
    <div className="flex flex-col gap-1 px-1.5 py-1">
      {images.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {images.map((image) => (
            <li key={image.id} className="relative">
              <img src={image.preview} alt="Pasted image" className="size-16 rounded-md border border-border object-cover" />
              <button
                type="button"
                aria-label="Remove image"
                disabled={disabled}
                onClick={() => onRemove(image.id)}
                className="absolute -top-1.5 -right-1.5 grid size-5 cursor-pointer place-items-center rounded-full bg-foreground text-[12px] leading-none text-background outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
