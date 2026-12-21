import { describe, expect, it } from "vitest";
import { answerMessage, applyLine, applyLines, bangCommands, ChatState, emptyChat, inputKey, questionsOf, requestedCommand, runRequest, typedCommand, editsOf, toolSummary, flushes, isBusy, withSent } from "./chatEvents";

const fold = (...lines: unknown[]): ChatState => lines.reduce<ChatState>((state, line) => applyLine(state, typeof line === "string" ? line : JSON.stringify(line)), emptyChat);
const user = (content: unknown) => ({ type: "user", message: { role: "user", content } });
const assistant = (...content: unknown[]) => ({ type: "assistant", message: { role: "assistant", content } });
const toolUse = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });
const toolResult = (id: string, content: unknown, is_error?: boolean) => user([{ type: "tool_result", tool_use_id: id, content, is_error }]);

describe("applyLine", () => {
  it("turns a user message and a reply into turns, and a result ends the turn", () => {
    const state = fold(user("hello"), assistant({ type: "text", text: "Hi **there**" }));
    expect(state.turns).toEqual([
      { kind: "user", text: "hello" },
      { kind: "assistant", text: "Hi **there**" },
    ]);
    expect(state.running).toBe(true);
    expect(fold(user("hello"), { type: "result", subtype: "success" }).running).toBe(false);
  });

  it("knows the model from the init line and follows the model of each reply", () => {
    expect(fold(user("hello")).model).toBeUndefined();
    const init = { type: "system", subtype: "init", model: "claude-opus-5-5" };
    expect(fold(init).model).toBe("claude-opus-5-5");
    const reply = { type: "assistant", message: { role: "assistant", model: "claude-sonnet-5-5", content: [] } };
    expect(fold(init, reply).model).toBe("claude-sonnet-5-5");
    expect(fold(init, { type: "system", subtype: "hook_response" }).model).toBe("claude-opus-5-5");
    const error = { type: "assistant", message: { role: "assistant", model: "<synthetic>", content: [] } };
    expect(fold(init, error).model).toBe("claude-opus-5-5");
  });

  it("a session start ends a turn the last session left without a result", () => {
    expect(fold(user("hello"), { type: "session_start" }).running).toBe(false);
    expect(fold({ type: "session_start" }, user("hello")).running).toBe(true);
  });

  it("shows where the session moved to the terminal and back, and a turn the terminal cut off ends", () => {
    const state = fold(user("go"), { type: "workload_switch", to: "terminal" }, { type: "workload_switch", to: "chat" }, { type: "session_start" });
    expect(state.turns.slice(1)).toEqual([
      { kind: "switch", to: "terminal" },
      { kind: "switch", to: "chat" },
    ]);
    expect(state.running).toBe(false);
  });

  it("pairs a tool call with its result by id, whatever comes between", () => {
    const state = fold(
      user("go"),
      assistant(toolUse("t1", "Bash", { command: "ls" }), toolUse("t2", "Read", { file_path: "/a" })),
      toolResult("t2", [{ type: "text", text: "file a" }]),
      toolResult("t1", "out", true),
    );
    const calls = state.turns.flatMap((turn) => (turn.kind === "tool" ? [turn.call] : []));
    expect(calls.map((c) => [c.name, c.result])).toEqual([
      ["Bash", { text: "out", isError: true }],
      ["Read", { text: "file a", isError: false }],
    ]);
    expect(state.running).toBe(true);
  });

  it("is not a new turn when only a tool result arrives, and shows text blocks of a user message", () => {
    const state = fold(assistant(toolUse("t1", "Bash", {})), toolResult("t1", "x"));
    expect(state.turns).toHaveLength(1);
    expect(state.running).toBe(false);
    expect(fold(user([{ type: "text", text: "a" }, { type: "text", text: "b" }])).turns).toEqual([{ kind: "user", text: "a\nb" }]);
  });

  it("ignores thinking, subagent lines, unknown events, empty text and broken lines", () => {
    const state = fold(
      "not json",
      "[1]",
      "null",
      { type: "system", subtype: "init" },
      { ...assistant({ type: "text", text: "inner" }), parent_tool_use_id: "t9" },
      assistant({ type: "thinking", thinking: "hmm" }, { type: "text", text: "  " }),
      user("   "),
      toolResult("missing", "x"),
      { type: "stream_event" },
    );
    expect(state).toEqual(emptyChat);
  });

  it("hides what Claude Code adds as a user message, but a turn it starts runs", () => {
    const state = fold(
      { ...user("<command-message>monitor-pr</command-message>"), wakeup_source: "loop_wakeup" },
      { ...user("<task-notification>...</task-notification>"), origin: { kind: "task-notification" } },
      { ...user([{ type: "text", text: "Base directory for this skill: ..." }]), isSynthetic: true },
    );
    expect(state.turns).toEqual([]);
    expect(state.running).toBe(true);
  });

  it("shows a sent message at once and drops it when Claude echoes it, whatever echo comes first", () => {
    const apply = (state: ChatState, ...lines: unknown[]) => lines.reduce<ChatState>((next, line) => applyLine(next, JSON.stringify(line)), state);
    const sent = withSent(withSent(emptyChat, "one"), "two");
    expect(sent.sent).toEqual(["one", "two"]);
    // A replayed history ending in a result does not hide that the agent has messages to answer.
    const replayed = apply(sent, user("start"), { type: "result" });
    expect(replayed.running).toBe(false);
    expect(isBusy(replayed)).toBe(true);
    const echoed = apply(replayed, user("other"), user("two"));
    expect(echoed.sent).toEqual(["one"]);
    expect(echoed.turns.map((turn) => turn.kind === "user" && turn.text)).toEqual(["start", "other", "two"]);
    expect(isBusy(apply(sent, { type: "session_start" }))).toBe(false);
  });

  it("shows the first message of a start as sent until Claude echoes it", () => {
    const start = [{ type: "session_start", queued: "do X" }, user("the launch prompt"), { type: "result" }];
    const started = fold(...start);
    expect(started.sent).toEqual(["do X"]);
    expect(isBusy(started)).toBe(true);
    const echoed = fold(...start, user("do X"));
    expect(echoed.sent).toEqual([]);
    expect(echoed.turns.map((turn) => turn.kind === "user" && turn.text)).toEqual(["the launch prompt", "do X"]);
  });

  it("keeps the pending permission requests of the last frame", () => {
    const request = { id: "r1", tool_name: "Bash", input: { command: "ls" }, tool_use_id: "t1", asked_at: "now" };
    const asked = fold({ type: "permission", requests: [request] });
    expect(asked.requests).toEqual([request]);
    expect(applyLine(asked, JSON.stringify({ type: "permission", requests: [] })).requests).toEqual([]);
    expect(applyLine(asked, JSON.stringify({ type: "permission" })).requests).toEqual([]);
    expect(fold({ type: "permission", requests: [{ ...request, input: null }] }).requests).toEqual([{ ...request, input: {} }]);
  });
});

describe("questionsOf", () => {
  it("reads the questions of an AskUserQuestion input", () => {
    const input = { questions: [{ question: "Which?", header: "Pick", multiSelect: true, options: [{ label: "A", description: "first" }, { label: "B" }, { nope: 1 }] }, { header: "no question" }] };
    expect(questionsOf(input)).toEqual([{ question: "Which?", header: "Pick", multiSelect: true, options: [{ label: "A", description: "first" }, { label: "B", description: "" }] }]);
    expect(questionsOf({})).toEqual([]);
  });

  it("words the answers of a failed call as a message", () => {
    expect(answerMessage({ "Which?": "A, B", "Go?": "Yes" })).toBe('My answers to your questions: "Which?"="A, B", "Go?"="Yes". Continue with these answers in mind.');
  });
});

describe("bangCommands", () => {
  it("finds `! cmd` lines, with a bullet or indentation, and joins continued ones", () => {
    const text = ["Run this:", "", "! git status", "  - ! npm test \\", "    -- --run", "not ! a command", "!bad"].join("\n");
    expect(bangCommands(text)).toEqual(["git status", "npm test -- --run"]);
  });

  it("finds none in plain text", () => {
    expect(bangCommands("Hello!\nWow ! really")).toEqual([]);
  });
});

describe("runRequest", () => {
  it("asks Claude to run the command with Bash", () => {
    expect(runRequest("ls -la")).toContain("Bash tool");
    expect(runRequest("ls -la")).toContain("ls -la");
  });
});

describe("requestedCommand", () => {
  it("reads the command back from a run request", () => {
    expect(requestedCommand(runRequest("ls -la"))).toBe("ls -la");
    expect(requestedCommand(runRequest("docker run -e FOO=1 image"))).toBe("docker run -e FOO=1 image");
  });
  it("leaves every other message alone", () => {
    for (const text of ["ls -la", "Run this command", `${runRequest("ls")} and more\nlines`, `Please: ${runRequest("ls")}`]) expect(requestedCommand(text)).toBeNull();
  });
});

describe("typedCommand", () => {
  it("reads a whole message of `!cmd` or `! cmd` as the command", () => {
    expect(typedCommand("!hoop login")).toBe("hoop login");
    expect(typedCommand("! hoop login")).toBe("hoop login");
  });
  it("joins lines continued with `\\`", () => {
    expect(typedCommand("! docker run \\\n  -e FOO=1 image")).toBe("docker run -e FOO=1 image");
    expect(typedCommand("! docker run \\ \t\n  -e FOO=1 image")).toBe("docker run -e FOO=1 image");
  });
  it("leaves every other message alone", () => {
    for (const text of ["Hello!", "!", "! ", "Wow ! really", "!ls\nthen more", "!\nplease explain", "please !ls"]) expect(typedCommand(text)).toBeNull();
  });
});

describe("inputKey", () => {
  it("sends on Enter, keeps Shift+Enter a newline, and leaves composition and other keys alone", () => {
    expect(inputKey({ key: "Enter", shiftKey: false })).toBe("send");
    expect(inputKey({ key: "Enter", shiftKey: true })).toBe("newline");
    expect(inputKey({ key: "Enter", shiftKey: false, isComposing: true })).toBe("other");
    expect(inputKey({ key: "Enter", shiftKey: false, keyCode: 229 })).toBe("other");
    expect(inputKey({ key: "a", shiftKey: false })).toBe("other");
  });
});

describe("tool cards", () => {
  const call = (name: string, input: Record<string, unknown>) => ({ id: "t", name, input });

  it("summarizes a call on one line", () => {
    expect(toolSummary(call("Bash", { command: "ls\nmore" }))).toBe("ls");
    expect(toolSummary(call("Read", { file_path: "/a/b.ts", offset: 3 }))).toBe("/a/b.ts");
    expect(toolSummary(call("Grep", { pattern: "foo" }))).toBe("foo");
    expect(toolSummary(call("Other", { n: 1, q: "x" }))).toBe("x");
    expect(toolSummary(call("Other", {}))).toBe("");
  });

  it("lists the removed and added lines of Edit and MultiEdit", () => {
    expect(editsOf(call("Edit", { old_string: "a\nb", new_string: "c" }))).toEqual([
      [
        { sign: "-", text: "a" },
        { sign: "-", text: "b" },
        { sign: "+", text: "c" },
      ],
    ]);
    expect(editsOf(call("MultiEdit", { edits: [{ old_string: "", new_string: "x" }, { old_string: "y", new_string: "" }] }))).toEqual([[{ sign: "+", text: "x" }], [{ sign: "-", text: "y" }]]);
    expect(editsOf(call("Bash", {}))).toEqual([]);
  });
});

describe("applyLines", () => {
  const lines = [
    { type: "system", subtype: "init", model: "claude-opus-5-5" },
    user("hello"),
    assistant({ type: "text", text: "Looking" }, toolUse("t1", "Bash", { command: "ls" }), toolUse("t2", "Read", { file_path: "/a" })),
    toolResult("t1", "a.txt"),
    toolResult("t2", [{ type: "text", text: "boom" }], true),
    { type: "permission", requests: [{ id: "r1", tool_name: "Bash", tool_use_id: "t3" }] },
    user("typed by the human"),
    { type: "result", subtype: "success" },
    { type: "session_start" },
    "not json",
  ].map((line) => (typeof line === "string" ? line : JSON.stringify(line)));
  const start = withSent(emptyChat, "typed by the human");

  it("folds a batch into turns, results, requests and the session's state", () => {
    const state = applyLines(start, lines);
    expect(state.turns).toEqual([
      { kind: "user", text: "hello" },
      { kind: "assistant", text: "Looking" },
      { kind: "tool", call: { id: "t1", name: "Bash", input: { command: "ls" }, result: { text: "a.txt", isError: false } } },
      { kind: "tool", call: { id: "t2", name: "Read", input: { file_path: "/a" }, result: { text: "boom", isError: true } } },
      { kind: "user", text: "typed by the human" },
    ]);
    expect(state.tools).toEqual({ t1: 2, t2: 3 });
    expect(state.requests).toEqual([{ id: "r1", tool_name: "Bash", tool_use_id: "t3", input: {} }]);
    expect(state).toMatchObject({ running: false, sent: [], model: "claude-opus-5-5" });
    expect(applyLines(start, lines.slice(0, 7))).toMatchObject({ running: true, sent: [] });
  });

  it("leaves the input state alone and keeps the turns it did not touch", () => {
    const before = applyLines(emptyChat, lines.slice(0, 3));
    const snapshot = structuredClone(before);
    const after = applyLines(before, lines.slice(3, 5));
    expect(before).toEqual(snapshot);
    expect(after.turns[0]).toBe(before.turns[0]);
    expect(after.turns[1]).toBe(before.turns[1]);
    expect(after.turns[2]).not.toBe(before.turns[2]);
    expect(after.turns[2]).toMatchObject({ call: { result: { text: "a.txt", isError: false } } });
  });

  it("returns the same state for a batch it ignores", () => {
    const before = applyLines(emptyChat, lines.slice(0, 3));
    const ignored = ["not json", JSON.stringify({ type: "assistant", parent_tool_use_id: "t", message: { content: [{ type: "text", text: "sub" }] } }), JSON.stringify({ type: "unknown", message: {} })];
    expect(applyLines(before, ignored)).toBe(before);
  });

  it("returns the same state for lines that change nothing it shows", () => {
    const idle = applyLines(emptyChat, [...lines.slice(0, 3), JSON.stringify({ type: "result" })]);
    const noop = [
      { type: "assistant", message: { content: [{ type: "thinking", thinking: "hmm" }] } },
      { type: "user", message: { content: "   " } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "unknown", content: "x" }] } },
      { type: "result" },
      { type: "session_start" },
    ].map((line) => JSON.stringify(line));
    expect(applyLines(idle, noop)).toBe(idle);
  });
});

describe("flushes", () => {
  const live = { type: "workload_live" };
  const result = { type: "result", subtype: "success" };

  it("is false before the stream is live, and the marker makes it live", () => {
    expect(emptyChat.live).toBe(false);
    expect(fold(live).live).toBe(true);
    expect(fold(live).conversation).toBeUndefined();
    expect(fold({ ...live, conversation: "c1" }).conversation).toBe("c1");
    expect(flushes(fold(user("a"), result), true)).toBe(false);
  });

  it("is true once live and idle, with a message queued", () => {
    expect(flushes(fold(user("a"), result, live), true)).toBe(true);
    expect(flushes(fold(user("a"), result, live), false)).toBe(false);
  });

  it("is true after a live result drops a sent message Claude never echoed", () => {
    // A local slash command is answered with a result and no echo.
    const command = fold(user("a"), result, live, { type: "assistant", message: { role: "assistant", model: "<synthetic>", content: [] } }, result);
    expect(flushes(fold(user("a"), result, live), true)).toBe(true);
    expect(isBusy(command)).toBe(false);
    const unechoed = applyLine(applyLine(withSent(fold(user("a"), result, live), "/login"), JSON.stringify(result)), JSON.stringify(result));
    expect(flushes(unechoed, true)).toBe(true);
    // The echo reached the client before the POST resolved, so withSent added an entry no echo removes.
    const early = withSent(fold(user("a"), result, live, user("b")), "b");
    expect(isBusy(early)).toBe(true);
    expect(isBusy(applyLine(early, JSON.stringify(result)))).toBe(false);
  });

  it("is false after a send whose result beat the POST", () => {
    const idle = fold(user("a"), result, live);
    // `/cost` is answered before chatApi.message resolves; withSent gets the `ends` from before the POST.
    const answered = applyLine(idle, JSON.stringify(result));
    expect(isBusy(withSent(answered, "/cost", idle.ends))).toBe(false);
    expect(isBusy(withSent(idle, "b", idle.ends))).toBe(true);
  });

  it("is false while a sent message waits behind a turn Claude Code started itself", () => {
    const wakeup = { type: "user", wakeup_source: "loop_wakeup", message: { role: "user", content: "wake up" } };
    const sent = withSent(fold(user("a"), result, live), "b");
    const after = applyLines(sent, [JSON.stringify(wakeup), JSON.stringify(result)]);
    expect(after.sent).toEqual(["b"]);
    expect(flushes(after, true)).toBe(false);
  });

  it("is true after a live result of a skill command whose instructions came before its echo", () => {
    const skill = { type: "user", isSynthetic: true, message: { role: "user", content: [{ type: "text", text: "Base directory for this skill: ..." }] } };
    const sent = withSent(fold(user("a"), result, live), "/monitor-pr 1");
    const after = applyLines(sent, [JSON.stringify(skill), JSON.stringify(user("<command-message>monitor-pr</command-message>")), JSON.stringify(result)]);
    expect(after.sent).toEqual([]);
    expect(flushes(after, true)).toBe(true);
  });

  it("is false while a turn runs or a sent message waits", () => {
    expect(flushes(fold(user("a"), live), true)).toBe(false);
    expect(flushes(withSent(fold(user("a"), result, live), "b"), true)).toBe(false);
  });

  it("does not flush for a replay that ends mid-turn, and waits for the turn's result", () => {
    const replayed = fold(user("a"), result, user("b"), live);
    expect(flushes(replayed, true)).toBe(false);
    expect(flushes(applyLine(replayed, JSON.stringify(result)), true)).toBe(true);
  });
});
