// Copying from the terminal puts a newline at every screen row. Claude Code wraps its own text
// with real newlines, so nothing marks a soft wrap; this guesses it from the row widths.

/** One buffer row of a selection. `text` is the whole row, `selected` the part inside the selection
 *  (both as xterm gives them); `wrapped` means xterm itself wrapped the previous row into this one. */
export type Row = { text: string; selected: string; wrapped: boolean };

// East Asian wide characters and emoji take two cells.
const wide = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1f300}-\u{1f64f}\u{1f900}-\u{1f9ff}\u{20000}-\u{3fffd}]/u;

export function cellWidth(text: string): number {
  let width = 0;
  for (const char of text) width += wide.test(char) ? 2 : 1;
  return width;
}

// Row `next` starts a new line unless its first word would have fit at the end of `prev`, i.e.
// the program must have broken the line for width.
function softWrapped(prev: string, next: string, cols: number): boolean {
  const end = prev.trimEnd();
  const start = next.trimStart();
  if (end === "" || start === "") return false;
  return cellWidth(end) + 1 + cellWidth(start.split(/\s/, 1)[0]) > cols;
}

/** The selection's text with soft-wrapped rows joined by one space (dropping the continuation
 *  indent). Rows xterm wrapped itself join with nothing, as in xterm's own copy. With `cols`
 *  Infinity nothing is soft-wrapped, which is exactly xterm's own text. */
export function unwrapRows(rows: Row[], cols: number): string {
  let out = "";
  rows.forEach((row, i) => {
    const selected = row.selected.trimEnd();
    if (i === 0) out = selected;
    else if (row.wrapped) out += selected;
    else if (softWrapped(rows[i - 1].text, row.text, cols)) out += " " + selected.trimStart();
    else out += "\n" + selected;
  });
  return out;
}

type Keys = Pick<KeyboardEvent, "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey">;

/** Alt+Cmd+C (macOS) or Alt+Ctrl+C copies the selection as the terminal shows it. `code`, since
 *  Option+C types "ç" on a Mac. */
export function isRawCopy(event: Keys, mac: boolean): boolean {
  if (event.code !== "KeyC" || !event.altKey || event.shiftKey) return false;
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}
