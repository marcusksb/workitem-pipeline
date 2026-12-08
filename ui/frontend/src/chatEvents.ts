import { BANG_START } from "./bangCommand";

/** The chat of a headless Claude session (decision 106): the lines of its output file, as the chat
 *  WebSocket serves them, folded into what the chat shows. Lines that are not understood are ignored. */

export type ToolResult = { text: string; isError: boolean };
export type ToolCall = { id: string; name: string; input: Record<string, unknown>; result?: ToolResult };

export type Turn =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; call: ToolCall }
  /** Where the session moved to the terminal or back (decision 108); the terminal's turns are not shown. */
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
};

export const emptyChat: ChatState = { turns: [], running: false, requests: [], tools: {}, sent: [] };

/** A message the input sent, shown at once. */
export function withSent(state: ChatState, text: string): ChatState {
  return { ...state, sent: [...state.sent, text] };
}

/** The agent is busy: a turn runs, or a sent message waits for it. Not folded into `running`: a `result` replayed
 *  after a reconnect would clear that while the message still waits. */
export const isBusy = (state: ChatState) => state.running || state.sent.length > 0;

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

function withTurn(state: ChatState, turn: Turn): ChatState {
  const tools = turn.kind === "tool" ? { ...state.tools, [turn.call.id]: state.turns.length } : state.tools;
  return { ...state, turns: [...state.turns, turn], tools };
}

function withResult(state: ChatState, id: string, result: ToolResult): ChatState {
  const at = state.tools[id];
  const turn = state.turns[at];
  if (turn?.kind !== "tool") return state;
  const turns = state.turns.slice();
  turns[at] = { kind: "tool", call: { ...turn.call, result } };
  return { ...state, turns };
}

/** A user message of the output: a turn, and no longer pending if it is the echo of one the human sent. */
function withUser(state: ChatState, text: string): ChatState {
  const at = state.sent.indexOf(text);
  const sent = at < 0 ? state.sent : state.sent.filter((_, i) => i !== at);
  return { ...withTurn(state, { kind: "user", text }), running: true, sent };
}

function userMessage(state: ChatState, message: Json): ChatState {
  const content = message.content;
  if (typeof content === "string") return content.trim() ? withUser(state, content) : state;
  let next = state;
  let text = "";
  for (const block of blocks(content)) {
    if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
      next = withResult(next, block.tool_use_id, { text: resultText(block.content), isError: block.is_error === true });
    } else if (block.type === "text" && typeof block.text === "string") {
      text += (text ? "\n" : "") + block.text;
    }
  }
  return text.trim() ? withUser(next, text) : next;
}

function assistantMessage(state: ChatState, message: Json): ChatState {
  let next = state;
  for (const block of blocks(message.content)) {
    if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
      next = withTurn(next, { kind: "assistant", text: block.text });
    } else if (block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string") {
      next = withTurn(next, { kind: "tool", call: { id: block.id, name: block.name, input: isObject(block.input) ? block.input : {} } });
    }
  }
  return next;
}

/** Folds one line of the output, or one `permission` frame, into the chat. */
export function applyLine(state: ChatState, line: string): ChatState {
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return state;
  }
  if (!isObject(event)) return state;
  if (event.type === "permission") {
    // A request is never dropped (Claude waits for its answer); an input that is no object shows as empty.
    const requests = Array.isArray(event.requests) ? event.requests.filter(isObject).filter((r) => typeof r.id === "string").map((r) => ({ ...r, input: isObject(r.input) ? r.input : {} })) : [];
    return { ...state, requests: requests as unknown as PermissionRequest[] };
  }
  if (event.type === "workload_switch") return withTurn(state, { kind: "switch", to: event.to === "chat" ? "chat" : "terminal" });
  // What a subagent says stays inside its tool call.
  if (event.parent_tool_use_id) return state;
  // Text Claude Code adds as a user message is not the human's: a loaded skill's instructions,
  // the command a `/loop` wake-up runs, a background task's notification. A wake-up or a
  // notification starts a turn, so it still counts as running.
  if (event.type === "user" && (event.isSynthetic || event.wakeup_source || event.origin)) return { ...state, running: true };
  if (event.type === "system" && event.subtype === "init" && typeof event.model === "string") return { ...state, model: event.model };
  // A result ends the turn; a session start (the backend's marker) means none runs until a user message.
  if (event.type === "result") return { ...state, running: false };
  // A (re)started session begins with an empty input, so a message it had not read is gone.
  if (event.type === "session_start") return { ...state, running: false, sent: [] };
  if (!isObject(event.message)) return state;
  if (event.type === "user") return userMessage(state, event.message);
  if (event.type === "assistant") {
    const next = assistantMessage(state, event.message);
    const model = event.message.model;
    // Claude's own error replies carry the model `<synthetic>`.
    return typeof model === "string" && model !== "<synthetic>" && model !== next.model ? { ...next, model } : next;
  }
  return state;
}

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
export const runRequest = (command: string) => `Run this command with the Bash tool and show me the output:\n\n${command}`;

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
