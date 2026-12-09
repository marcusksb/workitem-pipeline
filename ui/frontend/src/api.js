export class Unauthorized extends Error {
}
async function request(method, url, body) {
    const response = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 401 && url !== "/api/login") {
        throw new Unauthorized();
    }
    if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(error?.error ?? response.statusText);
    }
    return (response.status === 204 ? undefined : await response.json());
}
const segment = encodeURIComponent;
const itemUrl = (item) => `/api/workitems/${segment(item.workspace)}/${segment(item.dir)}`;
const planUrl = (workspace, id) => `/api/plans/${segment(workspace)}/${segment(id)}`;
export const api = {
    login: (token) => request("POST", "/api/login", { token }),
    me: () => request("GET", "/api/me"),
    state: () => request("GET", "/api/state"),
    addWorkspace: (name) => request("POST", "/api/workspaces", { name }),
    updateWorkspace: (name, change) => request("PUT", `/api/workspaces/${segment(name)}`, change),
    agentSettings: () => request("GET", "/api/agent"),
    setDefaultAgent: (agent) => request("PUT", "/api/agent", { agent }),
    addBoard: (workspace, board) => request("POST", `/api/workspaces/${segment(workspace)}/boards`, board),
    updateBoard: (workspace, board, settings) => request("PUT", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}`, settings),
    deleteBoard: (workspace, board) => request("DELETE", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}`),
    stageSource: (workspace, board, stage) => request("GET", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/stages/${segment(stage)}/source`),
    updateStage: (workspace, board, stage, settings) => request("PUT", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/stages/${segment(stage)}`, settings),
    pauseStage: (workspace, board, stage, paused) => request("PUT", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/stages/${segment(stage)}/paused`, { paused }),
    learnings: (workspace, board) => request("GET", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/learnings`),
    saveLearnings: (workspace, board, base, content) => request("PUT", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/learnings`, { base, content }),
    detail: (workspace, dir) => request("GET", `/api/workitems/${segment(workspace)}/${segment(dir)}`),
    runs: (item) => request("GET", `${itemUrl(item)}/runs`),
    files: (item) => request("GET", `${itemUrl(item)}/files`),
    reveal: (item, path) => request("POST", `${itemUrl(item)}/reveal`, { path }),
    prConversation: (item) => request("GET", `${itemUrl(item)}/pr`),
    killAgentSession: (session) => request("DELETE", `/api/sessions/${segment(session.workspace)}/${segment(session.name)}`),
    approve: (item) => request("POST", `${itemUrl(item)}/approve`),
    editBrief: (item, base, body) => request("POST", `${itemUrl(item)}/brief`, { base, body }),
    editFrontmatter: (item, fields) => request("POST", `${itemUrl(item)}/frontmatter`, { fields }),
    clearBlocked: (item) => request("POST", `${itemUrl(item)}/clear-blocked`),
    killSession: (item) => request("POST", `${itemUrl(item)}/kill-session`),
    start: (item) => request("POST", `${itemUrl(item)}/start`),
    startSession: (item) => request("POST", `${itemUrl(item)}/session`),
    resumeSession: (item, sessionId) => request("POST", `${itemUrl(item)}/resume`, { session_id: sessionId }),
    discussBrief: (item) => request("POST", `${itemUrl(item)}/discuss`),
    runAction: (item, id) => request("POST", `${itemUrl(item)}/action/${segment(id)}`),
    remove: (item) => request("POST", `${itemUrl(item)}/remove`),
    create: (workspace, input, board) => request("POST", `/api/workspaces/${segment(workspace)}/create`, { input, board }),
    fixBoard: (workspace, board) => request("POST", `/api/workspaces/${segment(workspace)}/boards/${segment(board)}/fix`),
    plan: (workspace, id) => request("GET", planUrl(workspace, id)),
    createPlan: (workspace, input) => request("POST", `/api/workspaces/${segment(workspace)}/plans`, { input }),
    resumePlan: (plan) => request("POST", `${planUrl(plan.workspace, plan.id)}/resume`),
    deletePlan: (plan) => request("DELETE", planUrl(plan.workspace, plan.id)),
};
/** URL of one file in a workitem folder; `path` is relative and `/`-separated. */
export const fileUrl = (item, path) => `${itemUrl(item)}/files/${path.split("/").map(segment).join("/")}`;
/** Path of a terminal socket: a workitem's session, or a `wi-new-*` or `wi-plan-*` session. */
export const itemTerminal = (workspace, dir) => `terminal/${segment(workspace)}/${segment(dir)}`;
export const agentTerminal = (workspace, name) => `session/${segment(workspace)}/${segment(name)}`;
export const planTerminal = (plan) => agentTerminal(plan.workspace, `wi-plan-${plan.id}`);
export const terminalUrl = (path, cols, rows) => {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    return `${scheme}://${location.host}/ws/${path}?cols=${cols}&rows=${rows}`;
};
