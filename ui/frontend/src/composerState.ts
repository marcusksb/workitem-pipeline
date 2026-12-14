/** Pure logic of the floating composer (`Composer.tsx`), used by the plan composer and the New workitem dialog. */

/** The share of the main area's height the composer's text area grows to before it scrolls. */
export const MAX_SHARE = 0.4;

/** How tall the text area is for content `scrollHeight` px tall in an area `space` px tall (the main
 * area it floats in), and whether it scrolls: it grows with its content up to `MAX_SHARE` of that area. */
export function composerHeight(scrollHeight: number, space: number, min = 0): { height: number; scrolls: boolean } {
  const max = Math.max(min, Math.floor(space * MAX_SHARE));
  return { height: Math.max(min, Math.min(scrollHeight, max)), scrolls: scrollHeight > max };
}

/** A composer sends text that is not only whitespace, once at a time, with files it may send (the plan composer's). */
export const canSend = (input: string, busy: boolean, files: File[] = []) =>
  !busy && input.trim().length > 0 && !attachmentError(files);

/** The workspace a plan goes to: the one picked while it is still in view, else the first. */
export const composerWorkspace = (picked: string | undefined, workspaces: string[]) =>
  picked !== undefined && workspaces.includes(picked) ? picked : workspaces[0];

/** What is in the composer for one workspace: the text and the files to send with it. */
export type PlanDraft = { text: string; files: File[] };
export const emptyDraft: PlanDraft = { text: "", files: [] };

/** The most the files of one request may weigh together. The route takes 25 MB in all
 * (`plans::BODY_LIMIT`); a little is left for the text and the multipart framing. */
export const MAX_ATTACHMENT_BYTES = 24 * 1024 * 1024;

/** `files` plus `added`, without a file that is already there (same name, size and date). */
export function addFiles(files: File[], added: File[]): File[] {
  const same = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
  return added.reduce((all, file) => (all.some((f) => same(f, file)) ? all : [...all, file]), files);
}

/** Why the files cannot be sent, or nothing when they can. */
export function attachmentError(files: File[]): string | undefined {
  const total = files.reduce((sum, f) => sum + f.size, 0);
  return total > MAX_ATTACHMENT_BYTES ? `Attachments are ${formatSize(total)}; the limit is ${formatSize(MAX_ATTACHMENT_BYTES)}.` : undefined;
}

/** A file size for people: `812 B`, `14 KB`, `3.2 MB`. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
}
