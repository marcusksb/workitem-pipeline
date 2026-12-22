import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { chatApi, ChatTarget, chatSocketUrl } from "./api";
import { copyText } from "./bangCommand";
import { answerMessage, applyLines, bangCommands, ChatState, editsOf, emptyChat, inputKey, PermissionRequest, questionsOf, requestedCommand, runRequest, typedCommand, ToolCall, toolSummary, Turn, flushes, isBusy, withSent } from "./chatEvents";
import { Attachments } from "./Composer";
import { canSendWith, useImagePaste, withImages } from "./imagePaste";
import { IconArrowUp, IconStop } from "./icons";
import { chatLinks } from "./markdownLinks";
import { ErrorText, prose } from "./parts";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Unsent text per chat (its target as JSON). Switching tabs or items unmounts the chat; the draft waits here until the page reloads. */
const drafts = new Map<string, string>();

/** The message queued while a turn runs, per chat. Kept here for the same reason as the drafts. `conversation`: the run it
 *  was queued in; `failed`: it was not sent (the send failed, or that run ended), so it waits for the human. */
type Queued = { text: string; conversation?: string; failed?: boolean };
const queues = new Map<string, Queued>();

/** Whether a queued message still waits to go out; only an open chat sends it. */
export const hasQueued = (target: ChatTarget) => {
  const queued = queues.get(JSON.stringify(target));
  return queued !== undefined && !queued.failed;
};

/** What a typed text sends: `!cmd` is a request to run it. */
const outgoing = (text: string) => {
  const command = typedCommand(text);
  return command ? runRequest(command) : text;
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The conversation of a headless Claude session (decision 106): its history, then what Claude appends. The stream is
 *  read again from its start after a disconnect. Unmounting only disconnects; the session keeps running. */
export function Chat({ target }: { target: ChatTarget }) {
  const [state, setState] = useState<ChatState>(emptyChat);
  const [error, setError] = useState<string>();
  const [queued, setQueued] = useState<Queued | undefined>(() => queues.get(JSON.stringify(target)));
  const list = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const key = JSON.stringify(target);
  const running = isBusy(state);
  const ends = useRef(state.ends);
  ends.current = state.ends;
  const lastUser = state.turns.map((turn) => turn.kind).lastIndexOf("user");

  useEffect(() => {
    let socket: WebSocket | undefined;
    let retry = 0;
    let frame = 0;
    let closed = false;
    let queue: string[] = [];
    // A long history arrives as a burst of frames; fold it once per animation frame.
    const flush = () => {
      frame = 0;
      const lines = queue;
      queue = [];
      setState((state) => applyLines(state, lines));
    };
    const connect = () => {
      socket = new WebSocket(chatSocketUrl(JSON.parse(key) as ChatTarget));
      socket.onopen = () => {
        queue = [];
        // `ends` survives: a send in flight compares it with the count from before its POST.
        setState((state) => ({ ...emptyChat, ends: state.ends }));
        setError(undefined);
        // A message queued before the run was known may belong to the socket that closed: this one can follow another run.
        setQueued((queued) => (queued && !queued.failed && queued.conversation === undefined ? { ...queued, failed: true } : queued));
      };
      socket.onmessage = (event) => {
        if (typeof event.data !== "string") return;
        queue.push(event.data);
        if (!frame) frame = requestAnimationFrame(flush);
      };
      socket.onclose = () => {
        if (!closed) retry = window.setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      closed = true;
      window.clearTimeout(retry);
      cancelAnimationFrame(frame);
      socket?.close();
    };
  }, [key]);

  useEffect(() => {
    if (queued) queues.set(key, queued);
    else queues.delete(key);
  }, [key, queued]);

  // Follow the end of the conversation, unless the human scrolled up to read.
  useLayoutEffect(() => {
    const element = list.current;
    if (element && stuck.current) element.scrollTop = element.scrollHeight;
  }, [state]);

  /** Sends a message; false when it failed (the error is shown). */
  const send = useCallback(
    async (text: string) => {
      setError(undefined);
      try {
        const before = ends.current;
        await chatApi.message(target, text);
        setState((state) => withSent(state, text, before));
        return true;
      } catch (e) {
        setError(message(e));
        return false;
      }
    },
    [key],
  );

  // A message queued during a turn goes out once the turn has ended, and only into the run it was queued in.
  useEffect(() => {
    if (!queued || queued.failed || !state.live) return;
    if (queued.conversation === undefined) return setQueued({ ...queued, conversation: state.conversation });
    if (queued.conversation !== state.conversation) return setQueued({ ...queued, failed: true });
    if (!flushes(state, true)) return;
    setQueued(undefined);
    void send(outgoing(queued.text)).then((ok) => {
      if (ok) return;
      // Written here too: after an unmount, setQueued does nothing.
      const failed = { ...queued, failed: true };
      queues.set(key, failed);
      setQueued(failed);
    });
  }, [key, state, queued, send]);

  // Stable, so a memoized TurnView re-renders only for a turn that changed.
  const onRun = useCallback((command: string) => void send(runRequest(command)), [send]);
  const onAnswer = useCallback((answers: Record<string, string>) => void send(answerMessage(answers)), [send]);

  const stop = async () => {
    try {
      await chatApi.interrupt(target);
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <div className="chat flex min-h-0 flex-1 flex-col gap-2 rounded-lg bg-sidebar p-3" data-testid="chat">
      <div
        ref={list}
        className="-mr-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-3"
        onScroll={(event) => {
          const el = event.currentTarget;
          stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {state.turns.map((turn, index) => (
          <TurnView
            key={index}
            turn={turn}
            first={index === 0}
            running={turn.kind === "user" ? false : running}
            answerable={index > lastUser && !state.requests.some((request) => turn.kind === "tool" && request.tool_use_id === turn.call.id)}
            onRun={onRun}
            onAnswer={onAnswer}
          />
        ))}
        {state.requests.map((request) => (
          <RequestCard key={request.id} request={request} target={target} onError={setError} />
        ))}
        {/* The running turn's state goes above the messages waiting for it (a start's first message, 122, or one sent meanwhile). */}
        {state.turns.length === 0 && state.requests.length === 0 ? (
          // Claude echoes the first message only once it has started up, which takes a few seconds.
          <div className="text-sm text-muted-foreground motion-safe:animate-pulse">Starting the session…</div>
        ) : (
          running && state.requests.length === 0 && <div className="text-sm text-muted-foreground motion-safe:animate-pulse">Working…</div>
        )}
        {state.sent.map((text, index) => (
          <UserBubble key={index} text={text} pending />
        ))}
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <Composer draftKey={key} workspace={target.workspace} running={running} queued={queued} onQueue={(text) => setQueued({ text, conversation: state.conversation })} onUnqueue={() => setQueued(undefined)} model={state.model} onSend={send} onStop={() => void stop()} />
    </div>
  );
}

/** A message of the human; a pending one is sent but not yet echoed by Claude. */
function UserBubble({ text, pending }: { text: string; pending?: boolean }) {
  const command = requestedCommand(text);
  if (command !== null) {
    return (
      <div className="flex justify-end" data-testid="requested-command">
        <div
          title={pending ? `${command}\nSent; waiting for the agent to pick it up` : command}
          className={cn("flex max-w-[85%] min-w-0 items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-[13px]", pending && "opacity-60")}
        >
          <span className="font-semibold">Bash</span>
          <span className="min-w-0 truncate font-mono text-muted-foreground">{command}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="flex justify-end">
      <div
        title={pending ? "Sent; waiting for the agent to pick it up" : undefined}
        className={cn("max-w-[85%] rounded-lg bg-primary px-3 py-2 text-[15px] whitespace-pre-wrap text-primary-foreground [overflow-wrap:anywhere]", pending && "opacity-60")}
      >
        {text}
      </div>
    </div>
  );
}

const TurnView = memo(function TurnView({
  turn,
  first,
  running,
  answerable,
  onRun,
  onAnswer,
}: {
  turn: Turn;
  first: boolean;
  running: boolean;
  /** No message of the human follows it and no permission request waits for it: a failed question can still be answered. */
  answerable: boolean;
  onRun: (command: string) => void;
  onAnswer: (answers: Record<string, string>) => void;
}) {
  // The first message is the session's launch prompt (the stage instructions): long, and rarely read.
  if (turn.kind === "user" && first) {
    return (
      <details className="rounded-md border border-border bg-card text-[13px]">
        <summary className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 select-none">
          <span className="font-semibold">Session prompt</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{turn.text.split("\n", 1)[0]}</span>
        </summary>
        <pre className={cn(pre, "m-2.5 mt-0 max-h-96")}>{turn.text}</pre>
      </details>
    );
  }
  if (turn.kind === "user") return <UserBubble text={turn.text} />;
  if (turn.kind === "tool") {
    const { call } = turn;
    const questions = call.name === "AskUserQuestion" ? questionsOf(call.input) : [];
    if (answerable && call.result?.isError && questions.length > 0) {
      return <QuestionCard questions={questions} busy={running} note="The question timed out. Your answer goes to the agent as a message." onAnswer={onAnswer} />;
    }
    return <ToolCard call={call} />;
  }
  if (turn.kind === "switch") {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground" data-testid="switch-divider">
        <hr className="flex-1 border-border" />
        {turn.to === "terminal" ? "Continued in the terminal" : "Back from the terminal"}
        <hr className="flex-1 border-border" />
      </div>
    );
  }
  const commands = bangCommands(turn.text);
  return (
    <div className="max-w-[95%]">
      <div className={cn(prose, "[overflow-wrap:anywhere]")}>
        <AssistantText text={turn.text} />
      </div>
      {commands.map((command, index) => (
        <div key={index} className="mt-1.5 flex items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5">
          <code className="min-w-0 flex-1 truncate font-mono text-[13px]" title={command}>
            {command}
          </code>
          <Button size="sm" variant="primary" disabled={running} onClick={() => onRun(command)} title="Asks Claude to run it with its Bash tool">
            Run
          </Button>
          <Button size="sm" onClick={() => void copyText(command)}>
            Copy
          </Button>
        </div>
      ))}
    </div>
  );
});

/** Assistant markdown, parsed again only when its text changes, not when `running` flips. */
const AssistantText = memo(function AssistantText({ text }: { text: string }) {
  return (
    <Markdown remarkPlugins={[remarkGfm]} components={chatLinks}>
      {text}
    </Markdown>
  );
});

const pre = "max-h-72 overflow-auto rounded bg-muted px-2 py-1.5 font-mono text-[12.5px] leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]";

/** A tool call: one line when closed, its input and result when open. */
function ToolCard({ call }: { call: ToolCall }) {
  const edits = editsOf(call);
  const { input, result } = call;
  const command = typeof input.command === "string" ? input.command : undefined;
  const questions = call.name === "AskUserQuestion" ? questionsOf(input) : [];
  return (
    <details className="group rounded-md border border-border bg-card text-[13px]">
      <summary className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 select-none">
        <span className="font-semibold">{call.name}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">{toolSummary(call)}</span>
        <span className={cn("shrink-0 text-xs", result?.isError ? "text-destructive" : "text-muted-foreground")}>{result ? (result.isError ? "failed" : "done") : "running"}</span>
      </summary>
      <div className="grid gap-2 border-t border-border p-2.5">
        {call.name === "Bash" && command !== undefined ? (
          <pre className={pre}>$ {command}</pre>
        ) : edits.length > 0 ? (
          edits.map((edit, index) => (
            <pre key={index} className={cn(pre, "p-0")}>
              {edit.map((line, i) => (
                <div key={i} className={cn("px-2", line.sign === "-" ? "bg-red-500/10 text-red-700 dark:text-red-300" : "bg-green-500/10 text-green-700 dark:text-green-300")}>
                  {line.sign} {line.text}
                </div>
              ))}
            </pre>
          ))
        ) : questions.length > 0 ? (
          questions.map((q) => (
            <div key={q.question} className="grid gap-1">
              <div className="font-medium">{q.question}</div>
              <ul className="list-disc pl-5 text-muted-foreground">
                {q.options.map((option) => (
                  <li key={option.label}>
                    <span className="text-foreground">{option.label}</span>
                    {option.description && ` · ${option.description}`}
                  </li>
                ))}
              </ul>
            </div>
          ))
        ) : call.name === "Read" ? (
          <div className="font-mono">
            {String(input.file_path ?? "")}
            {input.offset !== undefined && ` · from line ${String(input.offset)}`}
            {input.limit !== undefined && ` · ${String(input.limit)} lines`}
          </div>
        ) : (
          <pre className={pre}>{JSON.stringify(input, null, 2)}</pre>
        )}
        {result && result.text && call.name !== "Read" && <pre className={cn(pre, result.isError && "text-destructive")}>{result.text}</pre>}
      </div>
    </details>
  );
}

/** A pending permission request (decision 107): Allow or Deny, or the options of an `AskUserQuestion`. */
function RequestCard({ request, target, onError }: { request: PermissionRequest; target: ChatTarget; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const answer = async (behavior: "allow" | "deny", answers?: Record<string, string>) => {
    setBusy(true);
    try {
      await chatApi.answer(target, request.id, behavior, answers);
    } catch (e) {
      onError(message(e));
      setBusy(false);
    }
  };
  const questions = request.tool_name === "AskUserQuestion" ? questionsOf(request.input) : [];
  if (questions.length > 0) return <QuestionCard questions={questions} busy={busy} onAnswer={(answers) => void answer("allow", answers)} onSkip={() => void answer("deny")} />;
  return (
    <div className="grid gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-2.5 text-[13px]" data-testid="permission-card">
      <div>
        Claude wants to use <span className="font-semibold">{request.tool_name}</span>
      </div>
      <ToolCard call={{ id: request.tool_use_id, name: request.tool_name, input: request.input }} />
      <div className="flex gap-2">
        <Button variant="primary" disabled={busy} onClick={() => void answer("allow")}>
          Allow
        </Button>
        <Button disabled={busy} onClick={() => void answer("deny")}>
          Deny
        </Button>
      </div>
    </div>
  );
}

/** The options of an `AskUserQuestion`: a pending request (Skip denies it), or a call that timed out (`note` says so; no Skip). */
function QuestionCard({
  questions,
  busy,
  note,
  onAnswer,
  onSkip,
}: {
  questions: ReturnType<typeof questionsOf>;
  busy: boolean;
  note?: string;
  onAnswer: (answers: Record<string, string>) => void;
  onSkip?: () => void;
}) {
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const toggle = (question: string, label: string, multi: boolean) =>
    setPicked((current) => {
      const had = current[question] ?? [];
      const next = multi ? (had.includes(label) ? had.filter((l) => l !== label) : [...had, label]) : [label];
      return { ...current, [question]: next };
    });
  const complete = questions.every((q) => (picked[q.question] ?? []).length > 0);
  return (
    <div className="grid gap-3 rounded-md border border-primary/40 bg-card p-3 text-[14px]" data-testid="question-card">
      {note && <div className="text-[13px] text-muted-foreground">{note}</div>}
      {questions.map((q) => (
        <div key={q.question} className="grid gap-1.5">
          {q.header && <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{q.header}</div>}
          <div className="font-medium">{q.question}</div>
          <div className="grid gap-1">
            {q.options.map((option) => {
              const on = (picked[q.question] ?? []).includes(option.label);
              return (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={on}
                  disabled={busy}
                  onClick={() => toggle(q.question, option.label, q.multiSelect)}
                  className={cn("cursor-pointer rounded-md border px-2.5 py-1.5 text-left", on ? "border-primary bg-primary/10" : "border-border hover:bg-accent")}
                >
                  <div className="font-medium">{option.label}</div>
                  {option.description && <div className="text-[13px] text-muted-foreground">{option.description}</div>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="flex gap-2">
        <Button variant="primary" disabled={busy || !complete} onClick={() => onAnswer(Object.fromEntries(questions.map((q) => [q.question, (picked[q.question] ?? []).join(", ")])))}>
          Answer
        </Button>
        {onSkip && (
          <Button disabled={busy} onClick={onSkip}>
            Skip
          </Button>
        )}
      </div>
    </div>
  );
}

/** The input: Enter sends, Shift+Enter makes a newline, and it grows with its text. */
function Composer({
  draftKey,
  workspace,
  running,
  queued,
  model,
  onSend,
  onQueue,
  onUnqueue,
  onStop,
}: {
  draftKey: string;
  workspace: string;
  running: boolean;
  queued?: Queued;
  model?: string;
  onSend: (text: string) => Promise<boolean>;
  onQueue: (text: string) => void;
  onUnqueue: () => void;
  onStop: () => void;
}) {
  const [text, setText] = useState(() => drafts.get(draftKey) ?? "");
  const area = useRef<HTMLTextAreaElement>(null);
  const pasted = useImagePaste(workspace);
  // Set from Send until the message is accepted, so a second Enter cannot send the same images again.
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (text) drafts.set(draftKey, text);
    else drafts.delete(draftKey);
  }, [draftKey, text]);
  // Opening the Agent tab mounts the chat, so the human can type right away, as in the terminal; a kept draft continues at its end.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);
  const submit = () => {
    const sent = text.trim();
    // While a turn runs, Enter queues one message (it goes out when the turn ends; it replaces one not sent); Stop stays the button.
    // While one waits, or a send is under way, Enter does nothing, so messages go out in the order they were typed.
    if (!canSendWith(text, pasted.images.length, sending || (!!queued && !queued.failed), pasted.uploading)) return;
    // The images' lines make the text more than one line, so a `!cmd` with an image goes out as text (typedCommand).
    const message = withImages(sent, pasted.paths);
    const ids = pasted.images.map((i) => i.id);
    setText("");
    if (running) {
      // The queued text names the images, so the input lets them go; Remove brings their lines back as text.
      pasted.remove(...ids);
      return onQueue(message);
    }
    setSending(true);
    // A message that was not sent comes back, unless the human already typed another; its images stay until it is sent,
    // and images pasted meanwhile stay for the next message.
    void onSend(outgoing(message)).then((ok) => {
      setSending(false);
      if (ok) pasted.remove(...ids);
      else setText((current) => current || sent);
    });
  };
  /** Takes the queued message back into the input, before what is typed there. */
  const unqueue = () => {
    if (queued) setText((current) => (current ? `${queued.text}\n${current}` : queued.text));
    onUnqueue();
  };
  const round = "grid size-8 shrink-0 cursor-pointer place-items-center rounded-full transition-opacity outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-40";
  // Styled like the plan composer: a floating card, the text on top, a row with the model and a round button below.
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-3 shadow-[0_12px_40px_-8px_rgb(0_0_0/0.3),0_2px_8px_-2px_rgb(0_0_0/0.08)]">
      {queued && (
        <div className="flex items-start gap-2 rounded-lg bg-muted px-2.5 py-1.5 text-[13px]" data-testid="queued-message">
          <span className="shrink-0 font-semibold">{queued.failed ? "Not sent" : "Queued"}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground" title={queued.text}>
            {queued.text}
          </span>
          <button
            type="button"
            className="shrink-0 cursor-pointer text-muted-foreground underline hover:text-foreground"
            onClick={unqueue}
          >
            Remove
          </button>
        </div>
      )}
      <textarea
        ref={area}
        rows={1}
        value={text}
        aria-label="Message"
        placeholder={running ? "Enter queues the message until the agent is done (Shift+Enter for a new line)" : "Message the agent (Enter sends, Shift+Enter for a new line)"}
        className="min-h-12 w-full resize-none bg-transparent px-1.5 py-1 text-[16px] leading-normal text-foreground outline-none placeholder:text-muted-foreground"
        onChange={(event) => setText(event.target.value)}
        onPaste={pasted.onPaste}
        onKeyDown={(event) => {
          if (inputKey(event.nativeEvent) !== "send") return;
          event.preventDefault();
          submit();
        }}
      />
      <Attachments images={pasted.images} error={pasted.error} onRemove={pasted.remove} disabled={sending} />
      <div className="flex items-center gap-2">
        <p className="flex-1 truncate px-1.5 text-[13px] leading-snug text-muted-foreground">{model && `Model: ${model}`}</p>
        {running ? (
          <button type="button" aria-label="Stop" title="Stop" onClick={() => {
              // Stop halts the agent, so a queued message must not start the next turn.
              if (queued && !queued.failed) unqueue();
              onStop();
            }}
            className={cn(round, "bg-destructive text-destructive-foreground")}>
            <IconStop />
          </button>
        ) : (
          <button type="button" aria-label="Send" title="Send (Enter)" disabled={!canSendWith(text, pasted.images.length, sending, pasted.uploading)} onClick={submit} className={cn(round, "bg-primary text-primary-foreground")}>
            <IconArrowUp />
          </button>
        )}
      </div>
    </div>
  );
}
