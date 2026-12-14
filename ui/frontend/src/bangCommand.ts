export type BangCommand = {
  /** The command without the leading `! `, continuation rows joined. */
  command: string;
  /** 0-based column of the `!` on the first row. */
  start: { x: number; y: number };
  /** 0-based column after the last character, on the last row. */
  end: { x: number; y: number };
};

/** A row starts a command when, after indentation and an optional Claude bullet, it reads `! ` and a non-space. */
export const BANG_START = /^(\s*(?:[⏺•│-]\s+)?)!\s+(?=\S)/;

const indentOf = (row: string) => row.length - row.trimStart().length;

/** The `! <command>` that Claude Code printed on the screen rows, if row `y` is part of one.
 *  Claude Code hard-wraps and indents continuation rows, so they are separate rows, not soft wraps. */
export function findBangCommand(rows: string[], cols: number, y: number): BangCommand | null {
  let first = y;
  while (first >= 0 && !BANG_START.test(rows[first] ?? "")) {
    if (!(rows[first] ?? "").trim()) return null;
    first--;
  }
  if (first < 0) return null;
  const match = BANG_START.exec(rows[first])!;
  const bangX = match[1].length;
  const parts = [rows[first].slice(match[0].length).trimEnd()];
  let last = first;
  for (let i = first + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row.trim() || indentOf(row) < Math.max(bangX, 1) || BANG_START.test(row)) break;
    const glued = rows[i - 1].length >= cols;
    parts[parts.length - 1] += glued ? "" : " ";
    parts.push(row.trim());
    last = i;
  }
  if (y > last) return null;
  return {
    command: parts.join(""),
    start: { x: bangX, y: first },
    end: { x: rows[last].trimEnd().length, y: last },
  };
}

type CopyEnv = {
  clipboard?: Pick<Clipboard, "writeText">;
  document: Pick<Document, "createElement" | "execCommand"> & { body: Pick<HTMLElement, "append"> };
};

/** Puts `text` on the clipboard. `navigator.clipboard` needs a secure context, which a plain-http
 *  allowed host is not, so that case (and a rejection) falls back to a hidden textarea. */
export async function copyText(text: string, env: CopyEnv = { clipboard: navigator.clipboard, document }): Promise<void> {
  try {
    if (env.clipboard) return await env.clipboard.writeText(text);
  } catch {
    // fall through to the textarea
  }
  const area = env.document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  env.document.body.append(area);
  area.select();
  try {
    env.document.execCommand("copy");
  } finally {
    area.remove();
  }
}
