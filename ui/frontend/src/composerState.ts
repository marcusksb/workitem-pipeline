/** Pure logic of the floating composer (`Composer.tsx`), used by the plan composer and the New workitem dialog. */

/** The share of the main area's height the composer's text area grows to before it scrolls. */
export const MAX_SHARE = 0.4;

/** How tall the text area is for content `scrollHeight` px tall in an area `space` px tall (the main
 * area it floats in), and whether it scrolls: it grows with its content up to `MAX_SHARE` of that area. */
export function composerHeight(scrollHeight: number, space: number, min = 0): { height: number; scrolls: boolean } {
  const max = Math.max(min, Math.floor(space * MAX_SHARE));
  return { height: Math.max(min, Math.min(scrollHeight, max)), scrolls: scrollHeight > max };
}

/** A composer sends text that is not only whitespace, once at a time. */
export const canSend = (input: string, busy: boolean) => !busy && input.trim().length > 0;

/** The workspace a plan goes to: the one picked while it is still in view, else the first. */
export const composerWorkspace = (picked: string | undefined, workspaces: string[]) =>
  picked !== undefined && workspaces.includes(picked) ? picked : workspaces[0];
