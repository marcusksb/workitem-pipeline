/** Pure logic of the floating plan composer (`PlanComposer.tsx`). */

/** The share of the viewport height the composer's text area grows to before it scrolls. */
export const MAX_SHARE = 0.4;

/** How tall the text area is for content `scrollHeight` px tall in a viewport `viewport` px tall,
 * and whether it scrolls: it grows with its content up to `MAX_SHARE` of the viewport. */
export function composerHeight(scrollHeight: number, viewport: number, min = 0): { height: number; scrolls: boolean } {
  const max = Math.max(min, Math.floor(viewport * MAX_SHARE));
  return { height: Math.max(min, Math.min(scrollHeight, max)), scrolls: scrollHeight > max };
}

/** A plan starts from text that is not only whitespace, once at a time. */
export const canSend = (input: string, busy: boolean) => !busy && input.trim().length > 0;

/** The workspace a plan goes to: the one picked while it is still in view, else the first. */
export const composerWorkspace = (picked: string | undefined, workspaces: string[]) =>
  picked !== undefined && workspaces.includes(picked) ? picked : workspaces[0];
