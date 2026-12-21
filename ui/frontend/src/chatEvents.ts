import { BANG_START } from "./bangCommand";

/** The chat of a headless Claude session (decision 106): the lines of its output file, as the chat
 *  WebSocket serves them, folded into what the chat shows. Lines that are not understood are ignored. */

export type ToolResult = { text: string; isError: boolean };
export type ToolCall = { id: string; name: string; input: Record<string, unknown>; result?: ToolResult };

export type Turn =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; call: ToolCall }
  /** Where the session moved to the terminal or back (decision 109); the terminal's turns are not shown. */
  | { kind: "switch"; to: "chat" | "terminal" };

/** A permission request that waits for the human (decision 107), as the `permission` frame carries it. */
export type PermissionRequest = { id: string; tool_name: string; input: Record<string, unknown>; tool_use_id: string; asked_at: string };

export type ChatState = {
  turns: Turn[];
  /** A turn is running: the last user message was not followed by a `result`. */
  running: boolean;
  requests: PermissionRequest[];
  /** Where each tool call is in `turns`, by `tool_use_id`. */
  tools: Record<string, number>;
  /** Messages the human sent that Claude has not echoed yet: Claude echoes a message only with its first output, seconds later. */
  sent: string[];
  /** The model of the session: from its `system` init line, then from each reply (it follows a `/model` switch). */
  model?: string;
  /** The stream has replayed the output file up to its end (the `workload_live` frame): what follows is happening now. */
  live: boolean;
  /** The conversation the stream follows, from the `workload_live` frame. */
  conversation?: string;
  /** The running turn was started by Claude Code itself (a wake-up, a background task's notification), not by a message of the human's. */
  background: boolean;
  /** Live `result`s that dropped the pending messages: a send whose POST saw one resolve had its message answered already. */
  ends: number;
};

export const emptyChat: ChatState = { turns: [], running: false, requests: [], tools: {}, sent: [], live: false, background: false, ends: 0 };

/** A message the input sent, shown at once. `ends` is the state's `ends` before the POST: if a turn ended since, it
 *  answered the message (a local slash command answers within one poll), so it is not pending. */
export function withSent(state: ChatState, text: string, ends = state.ends): ChatState {
  return state.ends !== ends ? state : { ...state, sent: [...state.sent, text] };
}

/** The agent is busy: a turn runs, or a sent message waits for it. Not folded into `running`: a `result` replayed
 *  after a reconnect would clear that while the message still waits. A live `result` does clear `sent`. */
export const isBusy = (state: ChatState) => state.running || state.sent.length > 0;

/** A message the human queued while a turn ran can be sent: the stream is live, the agent is idle, and one waits. A replay passes through idle at every old `result`, hence `live`. */
export const flushes = (state: ChatState, queued: boolean) => queued && state.live && !isBusy(state);

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const blocks = (content: unknown): Json[] => (Array.isArray(content) ? content.filter(isObject) : []);

/** The text of a tool result: a string, or the text blocks of a list. */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  return blocks(content)
    .map((block) => (typeof block.text === "string" ? block.text : ""))
    .join("\n");
}

// The folding helpers below mutate the draft that `applyLines` made, so a batch of N lines copies the state once.
// A `Turn` is never mutated: a tool result replaces the turn.
function addTurn(draft: ChatState, turn: Turn) {
  if (turn.kind === "tool") draft.tools[turn.call.id] = draft.turns.length;
  draft.turns.push(turn);
}

function addResult(draft: ChatState, id: string, result: ToolResult) {
  const at = draft.tools[id];
  const turn = draft.turns[at];
  if (turn?.kind === "tool") draft.turns[at] = { kind: "tool", call: { ...turn.call, result } };
}

/** A user message of the output: a turn, and no longer pending if it is the echo of one the human sent. */
function addUser(draft: ChatState, text: string) {
  const at = draft.sent.indexOf(text);
  if (at >= 0) draft.sent = draft.sent.filter((_, i) => i !== at);
  addTurn(draft, { kind: "user", text });
  draft.running = true;
  draft.background = false;
}

function userMessage(draft: ChatState, message: Json) {
  const content = message.content;
  if (typeof content === "string") {
    if (content.trim()) addUser(draft, content);
    return;
  }
  let text = "";
  for (const block of blocks(content)) {
    if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
      addResult(draft, block.tool_use_id, { text: resultText(block.content), isError: block.is_error === true });
    } else if (block.type === "text" && typeof block.text === "string") {
      text += (text ? "\n" : "") + block.text;
    }
  }
  if (text.trim()) addUser(draft, text);
}

function assistantMessage(draft: ChatState, message: Json) {
  for (const block of blocks(message.content)) {
    if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
      addTurn(draft, { kind: "assistant", text: block.text });
    } else if (block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string") {
      addTurn(draft, { kind: "tool", call: { id: block.id, name: block.name, input: isObject(block.input) ? block.input : {} } });
    }
  }
}

/** Folds one line into the draft. */
function foldLine(draft: ChatState, line: string) {
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return;
  }
  if (!isObject(event)) return;
  if (event.type === "permission") {
    // A request is never dropped (Claude waits for its answer); an input that is no object shows as empty.
    const requests = Array.isArray(event.requests) ? event.requests.filter(isObject).filter((r) => typeof r.id === "string").map((r) => ({ ...r, input: isObject(r.input) ? r.input : {} })) : [];
    draft.requests = requests as unknown as PermissionRequest[];
    return;
  }
  if (event.type === "workload_live") {
    draft.live = true;
    if (typeof event.conversation === "string") draft.conversation = event.conversation;
    return;
  }
  if (event.type === "workload_switch") return addTurn(draft, { kind: "switch", to: event.to === "chat" ? "chat" : "terminal" });
  // What a subagent says stays inside its tool call.
  if (event.parent_tool_use_id) return;
  // Text Claude Code adds as a user message is not the human's: a loaded skill's instructions,
  // the command a `/loop` wake-up runs, a background task's notification. A wake-up or a
  // notification starts a turn, so it still counts as running.
  if (event.type === "user" && (event.isSynthetic || event.wakeup_source || event.origin)) {
    // Only a wake-up or a notification starts a turn of Claude Code's own: a skill's instructions follow the human's command.
    if (!draft.running && (event.wakeup_source || event.origin)) draft.background = true;
    draft.running = true;
    return;
  }
  if (event.type === "system" && event.subtype === "init" && typeof event.model === "string") {
    draft.model = event.model;
    return;
  }
  // A result ends the turn; a session start (the backend's marker) means none runs until a user message.
  // Live, it also drops what Claude never echoed (a local slash command, an echo that beat the POST); a replayed one must not,
  // nor one of a turn Claude Code started itself, which ran before Claude read the pending message.
  if (event.type === "result") {
    if (draft.live && !draft.background) {
      draft.ends += 1;
      if (draft.sent.length > 0) draft.sent = [];
    }
    draft.running = false;
    draft.background = false;
    return;
  }
  // A (re)started session begins with an empty input, so a message it had not read is gone; the first message
  // of a start (decision 122) waits for the launch prompt's turn, so it shows as sent until Claude echoes it.
  if (event.type === "session_start") {
    draft.running = false;
    draft.background = false;
    const queued = typeof event.queued === "string" ? [event.queued] : [];
    if (draft.sent.length > 0 || queued.length > 0) draft.sent = queued;
    return;
  }
  if (!isObject(event.message)) return;
  if (event.type === "user") userMessage(draft, event.message);
  else if (event.type === "assistant") {
    assistantMessage(draft, event.message);
    const model = event.message.model;
    // Claude's own error replies carry the model `<synthetic>`.
    if (typeof model === "string" && model !== "<synthetic>") draft.model = model;
  }
}

/** The draft differs from `state` in something the chat shows. `tools` changes only with `turns`. */
const differs = (draft: ChatState, state: ChatState) =>
  draft.running !== state.running ||
  draft.background !== state.background ||
  draft.ends !== state.ends ||
  draft.live !== state.live ||
  draft.conversation !== state.conversation ||
  draft.model !== state.model ||
  draft.sent !== state.sent ||
  draft.requests !== state.requests ||
  draft.turns.length !== state.turns.length ||
  draft.turns.some((turn, i) => turn !== state.turns[i]);

/** Folds lines of the output, or `permission` frames, into the chat: one copy of the state for the whole batch, never a change to `state`.
 *  A batch that changes nothing returns `state` itself, so React skips the render. */
export function applyLines(state: ChatState, lines: string[]): ChatState {
  const draft: ChatState = { ...state, turns: state.turns.slice(), tools: { ...state.tools } };
  for (const line of lines) foldLine(draft, line);
  return differs(draft, state) ? draft : state;
}

/** Folds one line of the output, or one `permission` frame, into the chat. */
export const applyLine = (state: ChatState, line: string): ChatState => applyLines(state, [line]);

/** One question of an `AskUserQuestion` call. */
export type Question = { question: string; header: string; multiSelect: boolean; options: { label: string; description: string }[] };

/** The questions of an `AskUserQuestion` input; empty when it has none that can be shown. */
export function questionsOf(input: Json): Question[] {
  if (!Array.isArray(input.questions)) return [];
  return input.questions.filter(isObject).flatMap((q) => {
    if (typeof q.question !== "string") return [];
    const options = Array.isArray(q.options) ? q.options.filter(isObject).filter((o) => typeof o.label === "string") : [];
    return [
      {
        question: q.question,
        header: typeof q.header === "string" ? q.header : "",
        multiSelect: q.multiSelect === true,
        options: options.map((o) => ({ label: o.label as string, description: typeof o.description === "string" ? o.description : "" })),
      },
    ];
  });
}

/** The message that answers an `AskUserQuestion` whose call failed (it timed out): the answers as Claude's own result words them. */
export const answerMessage = (answers: Record<string, string>) =>
  `My answers to your questions: ${Object.entries(answers)
    .map(([question, answer]) => `"${question}"="${answer}"`)
    .join(", ")}. Continue with these answers in mind.`;

/** The commands Claude asks the user to run with `! cmd`, found with the terminal's rule. A command continued over lines ends with `\`. */
export function bangCommands(text: string): string[] {
  const commands: string[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const match = BANG_START.exec(lines[i]);
    if (!match) continue;
    let command = lines[i].slice(match[0].length).trimEnd();
    while (command.endsWith("\\") && i + 1 < lines.length) command = `${command.slice(0, -1).trimEnd()} ${lines[++i].trim()}`;
    commands.push(command);
  }
  return commands;
}

/** The message that makes Claude run `command` through its Bash tool: a headless session has no `!` mode (decision 108). */
const RUN_REQUEST = "Run this command with the Bash tool and show me the output:\n\n";
export const runRequest = (command: string) => RUN_REQUEST + command;

/** The command of a message that is a `runRequest`: the chat shows it as a compact Bash line, not the wrapped request (decision 117). */
export function requestedCommand(text: string): string | null {
  const command = text.startsWith(RUN_REQUEST) ? text.slice(RUN_REQUEST.length) : "";
  return command && !command.includes("\n") ? command : null;
}

/** The command of a message typed as `!cmd` or `! cmd` (one line, or lines continued with `\`): a headless session has no `!` mode, so the text would reach Claude as a chat message and nothing would run (decision 116). */
export function typedCommand(text: string): string | null {
  const match = /^![ \t]*(\S[^\n]*)$/.exec(text.trim().replace(/[ \t]*\\[ \t]*\n[ \t]*/g, " "));
  return match ? match[1].trimEnd() : null;
}

/** What the input does with a key: Enter sends, Shift+Enter (and an IME composition) leaves it to the textarea.
 *  Safari reports the Enter that ends a composition with `isComposing` false but keyCode 229. */
export function inputKey(event: { key: string; shiftKey: boolean; isComposing?: boolean; keyCode?: number }): "send" | "newline" | "other" {
  if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return "other";
  return event.shiftKey ? "newline" : "send";
}

const str = (value: unknown) => (typeof value === "string" ? value : "");

/** The one line a tool card shows when closed. */
export function toolSummary(call: ToolCall): string {
  const { name, input } = call;
  const first = (value: unknown) => str(value).split("\n")[0];
  switch (name) {
    case "Bash":
      return first(input.command);
    case "Read":
    case "Edit":
    case "MultiEdit":
    case "Write":
      return str(input.file_path);
    case "Grep":
    case "Glob":
      return str(input.pattern);
    case "WebFetch":
      return str(input.url);
    default:
      return first(Object.values(input).find((value) => typeof value === "string"));
  }
}

/** The `-`/`+` lines of one edit: the old text removed, the new added. */
export function editLines(oldText: string, newText: string): { sign: "-" | "+"; text: string }[] {
  const lines = (text: string, sign: "-" | "+") => (text === "" ? [] : text.split("\n").map((line) => ({ sign, text: line })));
  return [...lines(oldText, "-"), ...lines(newText, "+")];
}

/** The edits an `Edit` or `MultiEdit` call makes. */
export function editsOf(call: ToolCall): { sign: "-" | "+"; text: string }[][] {
  const { input } = call;
  if (call.name === "Edit") return [editLines(str(input.old_string), str(input.new_string))];
  if (call.name === "MultiEdit" && Array.isArray(input.edits)) {
    return input.edits.filter(isObject).map((edit) => editLines(str(edit.old_string), str(edit.new_string)));
  }
  return [];
}
