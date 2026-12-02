export type FollowUp = { /** Offset of the bullet in the body, as `toggleTask` takes it. */ offset: number; text: string; done: boolean };

const HEADING = "## Follow-ups";
const TASK = /^([ \t]*)([-*+])[ \t]+\[([ xX])\][ \t]*(.*)$/;

/** Character range of the lines between `## Follow-ups` and the next `## ` heading, or undefined without the section. */
function section(body: string): { start: number; end: number } | undefined {
  let pos = 0;
  let start: number | undefined;
  for (const line of body.split("\n")) {
    const next = pos + line.length + 1;
    if (start === undefined) {
      if (line.trimEnd() === HEADING) start = Math.min(next, body.length);
    } else if (line.startsWith("## ")) return { start, end: pos };
    pos = next;
  }
  return start === undefined ? undefined : { start, end: body.length };
}

/** The task lines of the `## Follow-ups` section, open and done. */
export function parseFollowUps(body: string): FollowUp[] {
  const range = section(body);
  if (!range) return [];
  const found: FollowUp[] = [];
  let pos = range.start;
  for (const line of body.slice(range.start, range.end).split("\n")) {
    const match = TASK.exec(line);
    if (match) found.push({ offset: pos + match[1].length, text: match[4].trim(), done: match[3] !== " " });
    pos += line.length + 1;
  }
  return found;
}

/** Line bounds of the follow-up whose bullet is at `offset`, or undefined if none starts there. */
function lineOf(body: string, offset: number): { start: number; end: number; match: RegExpExecArray } | undefined {
  if (!parseFollowUps(body).some((f) => f.offset === offset)) return undefined;
  const start = body.lastIndexOf("\n", offset - 1) + 1;
  const newline = body.indexOf("\n", offset);
  const end = newline === -1 ? body.length : newline;
  const match = TASK.exec(body.slice(start, end));
  return match ? { start, end, match } : undefined;
}

/** Deletes the follow-up line at `offset`; lines nested under it stay. */
export function removeFollowUp(body: string, offset: number): string | undefined {
  const line = lineOf(body, offset);
  if (!line) return undefined;
  return body.slice(0, line.start) + body.slice(Math.min(line.end + 1, body.length));
}
