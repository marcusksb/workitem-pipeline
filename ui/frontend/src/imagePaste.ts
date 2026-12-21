import { ClipboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, Unauthorized } from "./api";

/** Images pasted into a composer (decision 119): each is uploaded to the workspace at once, and the
 * text sent names the saved files, so any agent can open them by path. */

export type PastedImage = { id: number; path: string; preview: string };

/** The text to send: the typed text followed by one `Image: <path>` line per image. */
export function withImages(text: string, paths: string[]): string {
  const lines = paths.map((path) => `Image: ${path}`);
  return [text.trim(), ...lines].filter(Boolean).join("\n");
}

/** A composer sends text or images, once at a time, and not while an upload is in flight. */
export const canSendWith = (text: string, images: number, busy: boolean, uploading: boolean) =>
  !busy && !uploading && (text.trim().length > 0 || images > 0);

/** The image types the backend saves (`attachments.rs`). */
const accepted = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** The most an image may weigh, as `attachments::MAX_BYTES` says. */
const maxBytes = 20 * 1024 * 1024;

/** The image files of a paste that can be attached. */
export const imageFiles = (files: FileList | null | undefined): File[] => Array.from(files ?? []).filter((f) => accepted.includes(f.type));

/** Whether a paste carries text. Spreadsheets and office apps put a rendering of the copied text on the
 * clipboard as an image too; such a paste only pastes the text. */
export const pastesText = (types: readonly string[] | undefined) => types?.includes("text/plain") ?? false;

/** Why a pasted image cannot be attached, if it cannot. */
export const rejected = (files: FileList | null | undefined): string | undefined => {
  const images = Array.from(files ?? []).filter((f) => f.type.startsWith("image/"));
  if (images.some((f) => !accepted.includes(f.type))) return "only png, jpeg, gif and webp images can be attached";
  if (images.some((f) => f.size > maxBytes)) return "an image can weigh at most 20 MB";
  return undefined;
};

const message = (e: unknown) => (e instanceof Unauthorized ? "not signed in; reload the page" : e instanceof Error ? e.message : String(e));

/** The images pasted into one composer. `workspace` is where they are saved; a change of it drops them,
 * as a session of another workspace could not read them. */
export function useImagePaste(workspace: string | undefined) {
  const [images, setImages] = useState<PastedImage[]>([]);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string>();
  const next = useRef(0);
  const live = useRef(images);
  live.current = images;
  // Bumped on a clear, so an upload that finishes afterwards is dropped.
  const epoch = useRef(0);

  const clear = useCallback(() => {
    epoch.current++;
    live.current.forEach((i) => URL.revokeObjectURL(i.preview));
    setImages([]);
    setError(undefined);
  }, []);
  useEffect(() => {
    clear();
    return clear;
  }, [workspace, clear]);

  const onPaste = (event: ClipboardEvent) => {
    if (!workspace || pastesText(event.clipboardData?.types)) return;
    const why = rejected(event.clipboardData?.files);
    if (why) return setError(why);
    const files = imageFiles(event.clipboardData?.files);
    if (!files.length) return;
    const mine = epoch.current;
    setError(undefined);
    for (const file of files) {
      const preview = URL.createObjectURL(file);
      setUploading((n) => n + 1);
      api
        .uploadImage(workspace, file)
        .then(({ path }) => {
          if (epoch.current !== mine) return URL.revokeObjectURL(preview);
          setImages((all) => [...all, { id: next.current++, path, preview }]);
        })
        .catch((e) => {
          URL.revokeObjectURL(preview);
          if (epoch.current === mine) setError(message(e));
        })
        .finally(() => setUploading((n) => n - 1));
    }
  };

  /** Drops the given images, keeping any pasted since, and the upload error. */
  const remove = (...ids: number[]) => {
    setError(undefined);
    live.current.filter((i) => ids.includes(i.id)).forEach((i) => URL.revokeObjectURL(i.preview));
    setImages((all) => all.filter((i) => !ids.includes(i.id)));
  };

  return { images, paths: images.map((i) => i.path), uploading: uploading > 0, error, onPaste, remove };
}
