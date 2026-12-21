import { Agent, AgentSession, AgentSettings, BoardSettings, Detail, FileEntry, Item, Learnings, Plan, PlanDetail, PrConversation, RunReport, Workspace, WorkspaceChange, StageSettings, StageSource, UiState } from "./types";

type Launched = { session: string };

export class Unauthorized extends Error {}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  // FormData goes as multipart, the browser setting its Content-Type with the boundary; a file goes as
  // it is, under its own type; anything else as JSON.
  const form = body instanceof FormData;
  const raw = body instanceof Blob;
  const response = await fetch(url, {
    method,
    headers: body === undefined || form ? undefined : { "Content-Type": raw ? body.type : "application/json" },
    body: body === undefined ? undefined : form || raw ? body : JSON.stringify(body),
  });
  if (response.status === 401 && url !== "/api/login") {
    throw new Unauthorized();
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.error ?? response.statusText);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const segment = encodeURIComponent;

function planForm(input: string, files: File[]): FormData {
  const form = new FormData();
  form.append("input", input);
  for (const file of files) form.append("files", file, file.name);
  return form;
}
const itemUrl = (item: Item) => `/api/workitems/${segment(item.workspace)}/${segment(item.dir)}`;
const planUrl = (workspace: string, id: string) => `/api/plans/${segment(workspace)}/${segment(id)}`;

export const api = {
  login: (token: string) => request<void>("POST", "/api/login", { token }),
  me: () => request<void>("GET", "/api/me"),
  state: () => request<UiState>("GET", "/api/state"),
  addWorkspace: (name: string) => request<Workspace>("POST", "/api/workspaces", { name }),
  updateWorkspace: (name: string, change: WorkspaceChange) => request<Workspace>("PUT", `/api/workspaces/${segment(name)}`, change),
  agentSettings: () => request<AgentSettings>("GET", "/api/agent"),
  setDefaultAgent: (agent: Agent | null) => request<{ agent: Agent | null }>("PUT", "/api/agent", { agent }),
  addBoard: (workspace: string, board: { name: string; repo: string; issue_project: string; reviewers: string }) =>
    request<void>("POST", `/api/workspaces/${segment(workspace)}/boards`, board),
  updateBoard: (workspace: string, board: string, settings: BoardSettings) =>
    request<void>("PUT", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}`, settings),
  deleteBoard: (workspace: string, board: string) =>
    request<{ removed: number; worktrees_left: string[] }>("DELETE", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}`),
  stageSource: (workspace: string, board: string, stage: string) =>
    request<StageSource>("GET", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/stages/${segment(stage)}/source`),
  updateStage: (workspace: string, board: string, stage: string, settings: StageSettings) =>
    request<void>("PUT", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/stages/${segment(stage)}`, settings),
  pauseStage: (workspace: string, board: string, stage: string, paused: boolean) =>
    request<void>("PUT", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/stages/${segment(stage)}/paused`, { paused }),
  learnings: (workspace: string, board: string) =>
    request<Learnings>("GET", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/learnings`),
  saveLearnings: (workspace: string, board: string, base: string, content: string) =>
    request<void>("PUT", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/learnings`, { base, content }),
  detail: (workspace: string, dir: string) =>
    request<Detail>("GET", `/api/workitems/${segment(workspace)}/${segment(dir)}`),
  runs: (item: Item) => request<RunReport>("GET", `${itemUrl(item)}/runs`),
  files: (item: Item) => request<FileEntry[]>("GET", `${itemUrl(item)}/files`),
  reveal: (item: Item, path: string) => request<void>("POST", `${itemUrl(item)}/reveal`, { path }),
  prConversation: (item: Item) => request<PrConversation>("GET", `${itemUrl(item)}/pr`),
  killAgentSession: (session: AgentSession) => request<void>("DELETE", `/api/sessions/${segment(session.workspace)}/${segment(session.name)}`),
  approve: (item: Item) => request<void>("POST", `${itemUrl(item)}/approve`),
  editBrief: (item: Item, base: string, body: string) => request<void>("POST", `${itemUrl(item)}/brief`, { base, body }),
  editFrontmatter: (item: Item, fields: Record<string, string>) =>
    request<void>("POST", `${itemUrl(item)}/frontmatter`, { fields }),
  clearBlocked: (item: Item) => request<void>("POST", `${itemUrl(item)}/clear-blocked`),
  killSession: (item: Item) => request<void>("POST", `${itemUrl(item)}/kill-session`),
  start: (item: Item) => request<Launched>("POST", `${itemUrl(item)}/start`),
  startSession: (item: Item, message?: string) => request<Launched>("POST", `${itemUrl(item)}/session`, message ? { message } : undefined),
  resumeSession: (item: Item, sessionId: string) => request<Launched>("POST", `${itemUrl(item)}/resume`, { session_id: sessionId }),
  switchSession: (item: Item, to: "terminal" | "chat") => request<Launched>("POST", `${itemUrl(item)}/switch`, { to }),
  discussBrief: (item: Item) => request<Launched>("POST", `${itemUrl(item)}/discuss`),
  runAction: (item: Item, id: string) => request<Launched | void>("POST", `${itemUrl(item)}/action/${segment(id)}`),
  remove: (item: Item) => request<{ worktree_left: string | null }>("POST", `${itemUrl(item)}/remove`),
  create: (workspace: string, input: string, board: string) =>
    request<Launched>("POST", `/api/workspaces/${segment(workspace)}/create`, { input, board }),
  fixBoard: (workspace: string, board: string) => request<Launched>("POST", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/fix`),
  plan: (workspace: string, id: string) => request<PlanDetail>("GET", planUrl(workspace, id)),
  uploadImage: (workspace: string, image: Blob) => request<{ path: string }>("POST", `/api/workspaces/${segment(workspace)}/attachments`, image),
  /** JSON without files; multipart (`input` and one `files` part each) with them (decision 123). */
  createPlan: (workspace: string, input: string, files: File[] = []) =>
    request<{ id: string }>("POST", `/api/workspaces/${segment(workspace)}/plans`, files.length ? planForm(input, files) : { input }),
  resumePlan: (plan: Plan) => request<void>("POST", `${planUrl(plan.workspace, plan.id)}/resume`),
  deletePlan: (plan: Plan) => request<void>("DELETE", planUrl(plan.workspace, plan.id)),
};

/** URL of one file in a workitem folder; `path` is relative and `/`-separated. */
export const fileUrl = (item: Item, path: string) => `${itemUrl(item)}/files/${path.split("/").map(segment).join("/")}`;

/** The session a chat belongs to: an item's or a planning session's (decision 106). */
export type ChatTarget = { workspace: string; item: string } | { workspace: string; plan: string };

/** The chat of a session path as `TerminalPage` gets it (`terminal/<workspace>/<dir>` or `session/<workspace>/wi-plan-<id>`), if it can be one. */
export function chatTargetOf(path: string): ChatTarget | null {
  const [kind, workspace, name] = path.split("/").map(decodeURIComponent);
  if (!workspace || !name) return null;
  if (kind === "terminal") return { workspace, item: name };
  return kind === "session" && name.startsWith("wi-plan-") ? { workspace, plan: name.slice("wi-plan-".length) } : null;
}

const chatUrl = (target: ChatTarget, route: string) =>
  "plan" in target
    ? `${planUrl(target.workspace, target.plan)}/chat/${route}`
    : `/api/workitems/${segment(target.workspace)}/${segment(target.item)}/chat/${route}`;

export const chatApi = {
  message: (target: ChatTarget, text: string) => request<void>("POST", chatUrl(target, "message"), { text }),
  interrupt: (target: ChatTarget) => request<void>("POST", chatUrl(target, "interrupt")),
  /** Answers a permission request; `answers` are the choices of an `AskUserQuestion`, by question. */
  answer: (target: ChatTarget, id: string, behavior: "allow" | "deny", answers?: Record<string, string>) =>
    request<void>("POST", chatUrl(target, "permission"), { id, behavior, answers }),
};

export const chatSocketUrl = (target: ChatTarget) => {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const [route, name] = "plan" in target ? ["chat-plan", target.plan] : ["chat", target.item];
  return `${scheme}://${location.host}/ws/${route}/${segment(target.workspace)}/${segment(name)}`;
};

/** Path of a terminal socket: a workitem's session, or a `wi-new-*` or `wi-plan-*` session. */
export const itemTerminal = (workspace: string, dir: string) => `terminal/${segment(workspace)}/${segment(dir)}`;
export const agentTerminal = (workspace: string, name: string) => `session/${segment(workspace)}/${segment(name)}`;
export const planTerminal = (plan: Plan) => agentTerminal(plan.workspace, `wi-plan-${plan.id}`);

export const terminalUrl = (path: string, cols: number, rows: number) => {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/ws/${path}?cols=${cols}&rows=${rows}`;
};
