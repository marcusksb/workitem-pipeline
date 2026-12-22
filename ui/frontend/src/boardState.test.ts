import { describe, expect, it } from "vitest";
import { defaultTab, agentLine, alertsFor, blockedNotification, cardChildren, orderFor, blockedByBoard, boardColors, itemsByBoard, activeItemsSections, blockedKey, boardNames, parseBoards, parseWorkspaces, pickBoard, byStage, columnsFor, isBlocked, showsBlockedBar, waitsForNextMessage, issueDone, newlyMatching, readyToMerge, isWaiting, issueCategory, newlyBlocked, waitingFor, pauseState, stageProblems, boardProblems, splitProblem, boardLabel, openDependencies, repoName, highlight, searchActions, searchItems, shownBoard, frontmatterFields, stripFrontmatter, toggleTask, treeOrder, UNKNOWN_STAGE } from "./boardState";
import { item, stage } from "./testFixtures";
import { Pipelines, Review } from "./types";


describe("defaultTab", () => {
  const gate = { label: "Approve", approve_to: "in_development", reject_to: "analyze" };
  const blocked = { agent_status: "blocked: children" };

  it("opens an item at a gate on the brief, over a session and over blocked children", () => {
    expect(defaultTab(item({ gate }), 0)).toBe("brief");
    expect(defaultTab(item({ gate, session: true }), 0)).toBe("brief");
    expect(defaultTab(item({ gate, ...blocked }), 1)).toBe("brief");
  });

  it("outside a gate opens a blocked parent without a session on its blocked children, else the agent", () => {
    expect(defaultTab(item(blocked), 1)).toBe("children");
    expect(defaultTab(item({ ...blocked, session: true }), 1)).toBe("agent");
    expect(defaultTab(item({}), 0)).toBe("agent");
  });
});

describe("newlyBlocked", () => {
  it("returns blocked items not seen with the same reason, ignoring unblocked ones", () => {
    const old = item({ dir: "old", agent_status: "blocked: a" });
    const changed = item({ dir: "changed", agent_status: "blocked: b" });
    const fresh = item({ dir: "fresh", agent_status: "blocked: c" });
    const seen = new Set([blockedKey(old), blockedKey({ ...changed, agent_status: "blocked: a" })]);
    expect(newlyBlocked(seen, [old, changed, fresh, item({ dir: "ok" })]).map((i) => i.dir)).toEqual(["changed", "fresh"]);
  });
});

describe("blockedNotification", () => {
  it("keeps the title and body, and tags by item so a newer block replaces the open one", () => {
    const a = item({ workspace: "app", dir: "a", agent_status: "blocked: one" });
    const first = blockedNotification(a);
    expect(first.title).toBe("Workitem blocked (app)");
    expect(first.options.body).toBe("a: blocked: one");
    expect(first.options.renotify).toBe(true);
    expect(blockedNotification({ ...a, agent_status: "blocked: two" }).options.tag).toBe(first.options.tag);
    expect(blockedNotification(item({ workspace: "app", dir: "b" })).options.tag).not.toBe(first.options.tag);
  });
});

describe("alertsFor", () => {
  const open = item({ workspace: "app", dir: "open" });
  const other = item({ workspace: "app", dir: "other" });
  it("hides the open item while the page has focus", () => {
    expect([open, other].filter(alertsFor("app/open", true)).map((i) => i.dir)).toEqual(["other"]);
  });
  it("keeps every item while the page has no focus or nothing is open", () => {
    expect([open, other].filter(alertsFor("app/open", false))).toHaveLength(2);
    expect([open, other].filter(alertsFor(undefined, true))).toHaveLength(2);
  });
});

const board = (name: string, ...stages: string[]) => ({ name, pipeline: { repo: "/r/app", order: [], entry: stages[0], stages: stages.map((n) => stage(n)) }, error: null, watched: [], paused: [], problems: {} });
const pipelines: Pipelines = {
  app: [board("default", "todo", "doing", "done"), board("research", "idea", "done")],
  lib: [board("default", "todo", "review", "done")],
};

describe("pauseState", () => {
  const watched = (paused: string[]) => ({ ...board("default", "todo", "doing"), watched: ["doing"], paused });
  it("names the workspaces that watch the stage and is paused only when all of them are", () => {
    const some: Pipelines = { app: [watched(["doing"])], lib: [watched([])], doc: [board("default", "doing")] };
    expect(pauseState(some, ["app", "lib", "doc"], "default", "doing")).toEqual({ workspaces: ["app", "lib"], paused: false });
    expect(pauseState(some, ["app", "doc"], "default", "doing")).toEqual({ workspaces: ["app"], paused: true });
    expect(pauseState(some, ["app", "lib"], "default", "todo")).toEqual({ workspaces: [], paused: false });
  });
});

describe("stageProblems", () => {
  const broken = (problems: Record<string, string[]>) => ({ ...board("default", "todo", "doing"), problems });
  const some: Pipelines = { app: [broken({ doing: ["handler 'x' not found"] })], lib: [broken({ doing: ["watch script 'y' not found"] })], doc: [board("default", "doing")] };
  it("returns the stage's messages as they are for one workspace", () => {
    expect(stageProblems(some, ["app"], "default", "doing")).toEqual(["handler 'x' not found"]);
  });
  it("names the workspace of each message when several are shown", () => {
    expect(stageProblems(some, ["app", "lib", "doc"], "default", "doing")).toEqual(["app: handler 'x' not found", "lib: watch script 'y' not found"]);
  });
  it("is empty for a stage without problems or an unknown board", () => {
    expect(stageProblems(some, ["app", "lib"], "default", "todo")).toEqual([]);
    expect(stageProblems(some, ["app"], "nope", "doing")).toEqual([]);
  });
});

describe("splitProblem", () => {
  it("splits a resolver message into its gist and where it looked", () => {
    expect(splitProblem("handler 'x' not found: no x/SKILL.md in /a, /b")).toEqual({ title: "handler 'x' not found", detail: "", places: ["/a", "/b"] });
    expect(splitProblem("watch script 'y' not found in /a, /b")).toEqual({ title: "watch script 'y' not found", detail: "", places: ["/a", "/b"] });
    expect(splitProblem("'X' is not a handler name")).toEqual({ title: "'X' is not a handler name", detail: "", places: [] });
  });
});

describe("boardProblems", () => {
  const columns = [
    { name: "todo", label: "To do" },
    { name: "doing", label: "Doing" },
  ];
  it("lists the board file first, then stage problems in column order with their labels", () => {
    const pipelines: Pipelines = {
      app: [{ ...board("default", "todo", "doing"), error: "bad json", problems: { doing: ["handler 'x' not found: no x/SKILL.md in /a"], todo: ["watch script 'y' not found in /b"] } }],
    };
    expect(boardProblems(pipelines, ["app"], "default", columns)).toEqual([
      {
        workspace: "app",
        problems: [
          { title: "Board file not in use, showing the last valid one", detail: "bad json", places: [] },
          { stage: { name: "todo", label: "To do" }, title: "watch script 'y' not found", detail: "", places: ["/b"] },
          { stage: { name: "doing", label: "Doing" }, title: "handler 'x' not found", detail: "", places: ["/a"] },
        ],
      },
    ]);
  });
  it("leaves out workspaces whose board has no problems", () => {
    expect(boardProblems({ app: [board("default", "todo")] }, ["app"], "default", columns)).toEqual([]);
    expect(boardProblems({ app: [board("default", "todo")] }, ["app"], "nope", columns)).toEqual([]);
  });
});

describe("boardNames", () => {
  it("sorts by name and merges the boards of several workspaces", () => {
    expect(boardNames(pipelines, ["app"])).toEqual(["default", "research"]);
    expect(boardNames(pipelines, ["lib"])).toEqual(["default"]);
    expect(boardNames({ x: [board("zeta", "a"), board("default", "a"), board("alpha", "a")] }, ["x"])).toEqual(["alpha", "default", "zeta"]);
    expect(boardNames(undefined, ["app"])).toEqual([]);
  });
});

describe("columnsFor", () => {
  it("keeps one board's order and merges several workspaces by stage name", () => {
    expect(columnsFor(pipelines, ["app"], "default").map((c) => c.name)).toEqual(["todo", "doing", "done"]);
    expect(columnsFor(pipelines, ["app", "lib"], "default").map((c) => c.name)).toEqual(["todo", "doing", "done", "review"]);
    expect(columnsFor(pipelines, ["app", "lib"], "research").map((c) => c.name)).toEqual(["idea", "done"]);
  });

  it("uses the label, else the name with spaces, and skips workspaces without a valid file", () => {
    const labelled: Pipelines = {
      app: [{ name: "default", pipeline: { repo: "/r/app", order: [], entry: "a_b", stages: [stage("a_b"), stage("c", "See")] }, error: null, watched: [], paused: [], problems: {} }],
      bad: [{ name: "default", pipeline: null, error: "broken", watched: [], paused: [], problems: {} }],
    };
    expect(columnsFor(labelled, ["app", "bad", "missing"], "default")).toEqual([
      { name: "a_b", label: "a b", final: true },
      { name: "c", label: "See", final: true },
    ]);
    expect(columnsFor(undefined, ["app"], "default")).toEqual([]);
  });

  it("marks a column final only when no workspace has a next stage for it", () => {
    const flow: Pipelines = {
      app: [{ name: "default", pipeline: { repo: "/r/app", order: [], entry: "a", stages: [{ ...stage("a"), next: ["b"] }, stage("b")] }, error: null, watched: [], paused: [], problems: {} }],
      lib: [{ name: "default", pipeline: { repo: "/r/app", order: [], entry: "b", stages: [{ ...stage("b"), next: ["c"] }, stage("c")] }, error: null, watched: [], paused: [], problems: {} }],
    };
    expect(columnsFor(flow, ["app"], "default").map((c) => c.final)).toEqual([false, true]);
    expect(columnsFor(flow, ["app", "lib"], "default").map((c) => c.final)).toEqual([false, false, true]);
  });
});

describe("shownBoard", () => {
  it("is the item's board, or the workspace's first board when it has no such board", () => {
    expect(shownBoard(item({ board: "research" }), pipelines)).toBe("research");
    expect(shownBoard(item({ board: "gone" }), pipelines)).toBe("default");
    expect(shownBoard(item({ board: "" }), pipelines)).toBe("default");
    expect(shownBoard(item({ workspace: "lib", board: "research" }), pipelines)).toBe("default");
    expect(shownBoard(item({ workspace: "x", board: "zeta" }), { x: [board("alpha", "a")] })).toBe("alpha");
  });
});

describe("openDependencies", () => {
  const flow: Pipelines = {
    app: [{ name: "api", pipeline: { repo: "/r/api", order: [], entry: "dev", stages: [{ ...stage("dev"), next: ["pr"] }, { ...stage("pr"), next: ["done"], on_merge: "done" }, stage("done")] }, error: null, watched: [], paused: [], problems: {} }],
  };
  it("lists the dependencies that are neither merged nor in their board's on_merge stage", () => {
    const items = [
      item({ dir: "A-1", board: "api", stage: "pr" }),
      item({ dir: "A-2", board: "api", stage: "done" }),
      item({ dir: "A-3", board: "api", stage: "pr", review: { state: "merged", approval: "approved", approved_by_me: false, merge: "unknown", ci: "none", failed: [] } }),
      item({ dir: "A-4", workspace: "other", board: "api", stage: "pr" }),
    ];
    const ui = item({ dir: "U-1", depends_on: ["A-1", "A-2", "A-3", "A-4", "A-gone"] });
    expect(openDependencies(ui, items, flow).map((i) => i.dir)).toEqual(["A-1"]);
    expect(openDependencies(item({}), items, flow)).toEqual([]);
  });
});

describe("boardLabel", () => {
  it("is the board's label, else its name", () => {
    const labelled: Pipelines = { x: [{ ...board("dev", "a"), pipeline: { ...board("dev", "a").pipeline, label: "Storyrails - Develop" } }] };
    expect(boardLabel(labelled, "x", "dev")).toBe("Storyrails - Develop");
    expect(boardLabel(labelled, "x", "gone")).toBe("gone");
    expect(boardLabel(pipelines, "app", "research")).toBe("research");
  });
});

describe("repoName", () => {
  it("is the last folder of the path", () => {
    expect(repoName("/Users/me/Projects/storyfront")).toBe("storyfront");
    expect(repoName("/r/api/")).toBe("api");
  });
});

describe("byStage", () => {
  it("groups the board's items by stage and puts a stage missing from their own board in the unknown column", () => {
    const items = [
      item({ dir: "a", stage: "doing" }),
      item({ dir: "b", stage: "weird" }),
      item({ dir: "c", workspace: "lib", stage: "doing" }),
      item({ dir: "d", workspace: "nobody", stage: "todo" }),
      item({ dir: "e", board: "research", stage: "idea" }),
      item({ dir: "f", board: "gone", stage: "todo" }),
    ];
    const columns = byStage(items, pipelines, "default");
    expect(columns.doing.map((i) => i.dir)).toEqual(["a"]);
    expect(columns[UNKNOWN_STAGE].map((i) => i.dir)).toEqual(["b", "c", "d", "f"]);
    expect(byStage(items, pipelines, "research").idea.map((i) => i.dir)).toEqual(["e"]);
  });
});

describe("blockedByBoard", () => {
  it("counts blocked items on the board they are shown on", () => {
    const items = [
      item({ dir: "a", agent_status: "blocked: x" }),
      item({ dir: "b", board: "research", agent_status: "blocked: y" }),
      item({ dir: "c", board: "gone", agent_status: "blocked: z" }),
      item({ dir: "d", board: "research" }),
    ];
    expect(blockedByBoard(items, pipelines)).toEqual({ default: 2, research: 1 });
  });
});

describe("boardColors", () => {
  it("keeps a board's color whatever its neighbours, and gives boards that collide different ones", () => {
    // Both names hash to the same slot.
    const colors = boardColors(["storyrails", "storyfront", "develop"]);
    expect(colors.storyfront).toMatch(/^var\(--board-[1-8]\)$/);
    expect(colors.storyrails).not.toBe(colors.storyfront);
    expect(boardColors(["storyfront"]).storyfront).toBe(colors.storyfront);
    expect(boardColors(["develop"]).develop).toBe(colors.develop);
  });

  it("reuses colors once every one is taken", () => {
    expect(Object.keys(boardColors(Array.from({ length: 10 }, (_, i) => `b${i}`)))).toHaveLength(10);
  });
});

describe("itemsByBoard", () => {
  it("counts every item on the board it is shown on, a child on its own board", () => {
    const items = [
      item({ dir: "p" }),
      item({ dir: "c", parent: "p", board: "research" }),
      item({ dir: "gone", board: "gone" }),
    ];
    expect(itemsByBoard(items, pipelines)).toEqual({ default: 2, research: 1 });
  });
});

describe("stripFrontmatter", () => {
  it("removes the leading frontmatter block only", () => {
    expect(stripFrontmatter("---\na: 1\n---\n# T\n---\nx")).toBe("# T\n---\nx");
  });
});

describe("frontmatterFields", () => {
  it("returns the leading block's pairs in order, keeping colons in values", () => {
    expect(frontmatterFields("---\na: 1\nb: x: y\n---\n# T\n---\nz: 2")).toEqual([["a", "1"], ["b", "x: y"]]);
    expect(frontmatterFields("# T")).toEqual([]);
  });
});

describe("treeOrder", () => {
  it("puts children under their parent and keeps orphans as roots", () => {
    const rows = treeOrder([
      item({ dir: "c1", parent: "p" }),
      item({ dir: "p" }),
      item({ dir: "c2", parent: "p" }),
      item({ dir: "orphan", parent: "elsewhere" }),
    ]);
    expect(rows.map((r) => [r.item.dir, r.depth])).toEqual([["p", 0], ["c1", 1], ["c2", 1], ["orphan", 0]]);
  });

  it("does not drop items in a parent cycle", () => {
    const rows = treeOrder([item({ dir: "a", parent: "b" }), item({ dir: "b", parent: "a" })]);
    expect(rows).toHaveLength(2);
  });
});

describe("cardChildren", () => {
  it("lists the parent's children outside its column, blocked first", () => {
    const parent = item({ dir: "p", board: "features", stage: "children" });
    const rows = cardChildren(parent, [
      parent,
      item({ dir: "a", title: "A", parent: "p", board: "fe", stage: "analyze" }),
      item({ dir: "b", title: "B", parent: "p", board: "be", stage: "pr", agent_status: "blocked: ci" }),
      item({ dir: "same", parent: "p", board: "features", stage: "children" }),
      item({ dir: "other", parent: "p", board: "fe", workspace: "lib" }),
      item({ dir: "stranger", parent: "q", board: "fe" }),
    ]);
    expect(rows.map((i) => i.dir)).toEqual(["b", "a"]);
  });
});

describe("orderFor", () => {
  it("uses the stage's order, else the board's", () => {
    const pipelines: Pipelines = {
      app: [{ name: "default", pipeline: { repo: "/r/app", order: ["title desc"], entry: "a", stages: [{ ...stage("a"), order: ["issue_status desc"] }, stage("b")] }, error: null, watched: [], paused: [], problems: {} }],
    };
    expect(orderFor(pipelines, ["app"], "default", "a")).toEqual(["issue_status desc"]);
    expect(orderFor(pipelines, ["app"], "default", "b")).toEqual(["title desc"]);
  });
});

describe("treeOrder sorting", () => {
  it("sorts roots and children by title with numeric awareness", () => {
    const rows = treeOrder([
      item({ dir: "b", title: "PR 10", parent: "p" }),
      item({ dir: "z", title: "Zeta" }),
      item({ dir: "a", title: "PR 2", parent: "p" }),
      item({ dir: "p", title: "Alpha" }),
    ]);
    expect(rows.map((r) => r.item.dir)).toEqual(["p", "a", "b", "z"]);
  });

  it("sorts by the board's order, Jira categories in workflow order, empty values last, title breaking ties", () => {
    const rows = treeOrder([
      item({ dir: "none", title: "A" }),
      item({ dir: "done", title: "B", issue_status_category: "done" }),
      item({ dir: "prog", title: "C", issue_status_category: "indeterminate" }),
      item({ dir: "todo", title: "D", issue_status_category: "new" }),
      item({ dir: "todo2", title: "A", issue_status_category: "new" }),
    ], ["issue_status_category"]);
    expect(rows.map((r) => r.item.dir)).toEqual(["todo2", "todo", "prog", "done", "none"]);
  });

  it("sorts by several fields with a direction each, empty values last either way", () => {
    const rows = treeOrder([
      item({ dir: "none", title: "A" }),
      item({ dir: "deploy", title: "B", issue_status_category: "done", issue_status: "Waiting for Deployment" }),
      item({ dir: "closed", title: "C", issue_status_category: "done", issue_status: "Closed" }),
      item({ dir: "todo", title: "D", issue_status_category: "new", issue_status: "To Do" }),
    ], ["issue_status_category desc", "issue_status desc"]);
    expect(rows.map((r) => r.item.dir)).toEqual(["deploy", "closed", "todo", "none"]);
  });
});

describe("toggleTask", () => {
  const md = "Intro\n\n- [ ] one\n  1. [x] nested\n* plain\n";
  it("checks and unchecks the item starting at the offset", () => {
    expect(toggleTask(md, md.indexOf("- [ ]"))).toBe(md.replace("- [ ] one", "- [x] one"));
    expect(toggleTask(md, md.indexOf("1. [x]"))).toBe(md.replace("1. [x]", "1. [ ]"));
  });
  it("leaves non-task items alone", () => {
    expect(toggleTask(md, md.indexOf("* plain"))).toBeUndefined();
  });
});

describe("searchItems", () => {
  const items = [
    item({ dir: "a", title: "Fix login redirect", issue: "SHAPE-123 (https://jira/SHAPE-123)" }),
    item({ dir: "b", title: "Upgrade 123 deps", pr: "https://github.com/o/r/pull/77" }),
    item({ dir: "c", title: "Login page copy", pr: "https://github.com/o/r/pull/123" }),
  ];
  const dirs = (query: string) => searchItems(items, query).map((i) => i.dir);

  it("matches every word against title, Jira key and PR number, case-insensitively", () => {
    expect(dirs("login")).toEqual(["a", "c"]);
    expect(dirs("shape-1")).toEqual(["a"]);
    expect(dirs("#77")).toEqual(["b"]);
    expect(dirs("login copy")).toEqual(["c"]);
  });

  it("puts an exact Jira key or PR number match first", () => {
    expect(dirs("123")).toEqual(["c", "a", "b"]);
    expect(dirs("#123")).toEqual(["c"]);
    expect(dirs("SHAPE-123")).toEqual(["a"]);
  });

  it("returns nothing for an empty query", () => {
    expect(dirs("  ")).toEqual([]);
  });
});

describe("highlight", () => {
  const marks = (text: string, query: string) => highlight(text, query).map((run) => (run.match ? `[${run.text}]` : run.text)).join("");

  it("marks every occurrence of every word, case-insensitively", () => {
    expect(marks("New plan for New board", "new PL")).toBe("[New] [pl]an for [New] board");
  });

  it("merges overlapping matches and leaves an empty query unmarked", () => {
    expect(marks("Workitem", "work rki")).toBe("[Worki]tem");
    expect(marks("Workitem", " ")).toBe("Workitem");
  });
});

describe("searchActions", () => {
  const run = () => {};
  const actions = [{ label: "New workitem", run }, { label: "New plan", run }, { label: "Switch to workspace Demo", run }];
  const labels = (query: string) => searchActions(actions, query).map((a) => a.label);

  it("returns every action for an empty query", () => {
    expect(labels("  ")).toEqual(["New workitem", "New plan", "Switch to workspace Demo"]);
  });

  it("matches every word, case-insensitively", () => {
    expect(labels("NEW")).toEqual(["New workitem", "New plan"]);
    expect(labels("new plan")).toEqual(["New plan"]);
    expect(labels("demo")).toEqual(["Switch to workspace Demo"]);
  });

  it("returns nothing when a word does not match", () => {
    expect(labels("new board")).toEqual([]);
    expect(labels("#42")).toEqual([]);
  });
});

describe("waiting", () => {
  it("is its own state, not blocked", () => {
    const waiting = item({ agent_status: "waiting: CI on PR #12" });
    expect(isWaiting(waiting)).toBe(true);
    expect(isBlocked(waiting)).toBe(false);
    expect(waitingFor(waiting)).toBe("CI on PR #12");
    expect(isWaiting(item({ agent_status: "working" }))).toBe(false);
  });
});

describe("agentLine", () => {
  const gate = { label: "Approve", approve_to: "doing", reject_to: "todo" };
  it("says blocked, waiting for what, or that a gate needs approval", () => {
    expect(agentLine(item({ agent_status: "blocked: which flag?" }))).toEqual({ label: "Blocked", tone: "bad" });
    expect(agentLine(item({ agent_status: "blocked", gate }))?.label).toBe("Blocked");
    expect(agentLine(item({ agent_status: "working" }))).toBeUndefined();
    expect(agentLine(item({ agent_status: "waiting: deploy" }))).toEqual({ label: "Waiting · deploy", tone: "idle" });
    expect(agentLine(item({ gate }))).toEqual({ label: "Needs approval", tone: "gate" });
    expect(agentLine(item({ gate, approved: true }))).toBeUndefined();
    expect(agentLine(item({}))).toBeUndefined();
  });

  it("shows waiting on CI as the CI icon, and nothing while the PR's CI icon spins", () => {
    const review: Review = { state: "open", approval: "none", approved_by_me: false, merge: "mergeable", ci: "pending", failed: [] };
    expect(agentLine(item({ agent_status: "waiting: CI on PR #4" }))).toEqual({ label: "Waiting · CI on PR #4", tone: "wait", ci: true });
    expect(agentLine(item({ agent_status: "waiting: ci" }))?.ci).toBe(true);
    expect(agentLine(item({ agent_status: "waiting: CI on d0a7d9b84d", review }))).toBeUndefined();
    expect(agentLine(item({ agent_status: "waiting: CI on d0a7d9b84d", review: { ...review, ci: "passing" } }))?.ci).toBe(true);
    expect(agentLine(item({ agent_status: "waiting: CIRCLE" }))).toEqual({ label: "Waiting · CIRCLE", tone: "idle" });
    expect(agentLine(item({ agent_status: "waiting: deploy after CI" }))?.ci).toBeUndefined();
  });
});

describe("issueCategory", () => {
  it("maps the Jira status category keys and nothing else", () => {
    expect(issueCategory("new")).toBe("todo");
    expect(issueCategory("indeterminate")).toBe("progress");
    expect(issueCategory("done")).toBe("done");
    expect(issueCategory("")).toBeUndefined();
    expect(issueCategory("undefined")).toBeUndefined();
    expect(issueCategory("toString")).toBeUndefined();
  });
});

describe("readyToMerge", () => {
  const review: Review = { state: "open", approval: "approved", approved_by_me: false, merge: "mergeable", ci: "passing", failed: [] };

  it("needs an open, approved, mergeable PR with passing CI", () => {
    expect(readyToMerge(item({ review }))).toBe(true);
    expect(readyToMerge(item({ review: null }))).toBe(false);
    expect(readyToMerge(item({ review: { ...review, state: "merged" } }))).toBe(false);
    expect(readyToMerge(item({ review: { ...review, approval: "review_required" } }))).toBe(false);
    expect(readyToMerge(item({ review: { ...review, merge: "conflicting" } }))).toBe(false);
    expect(readyToMerge(item({ review: { ...review, ci: "pending" } }))).toBe(false);
  });
});

describe("newlyMatching", () => {
  it("returns matching items that did not match before", () => {
    const seen = new Set(["app/old"]);
    const items = [item({ dir: "old", issue_status_category: "done" }), item({ dir: "fresh", issue_status_category: "done" }), item({ dir: "open", issue_status_category: "indeterminate" })];
    expect(newlyMatching(seen, items, issueDone).map((i) => i.dir)).toEqual(["fresh"]);
  });
});

describe("pickBoard", () => {
  const boards = ["develop", "review"];

  it("prefers the URL's board, then the remembered one, then the first", () => {
    expect(pickBoard("review", "develop", boards)).toBe("review");
    expect(pickBoard(undefined, "review", boards)).toBe("review");
    expect(pickBoard("gone", "review", boards)).toBe("review");
    expect(pickBoard(undefined, "gone", boards)).toBe("develop");
    expect(pickBoard(undefined, undefined, boards)).toBe("develop");
  });

  it("has no board when there are none", () => {
    expect(pickBoard("a", "b", [])).toBeUndefined();
  });
});

describe("parseBoards", () => {
  it("reads the stored boards per workspace", () => {
    expect(parseBoards('{"w1":"b","w2":"c"}')).toEqual({ w1: "b", w2: "c" });
  });

  it("reads nothing, a corrupt value or a non-object as none and drops non-string entries", () => {
    expect(parseBoards(null)).toEqual({});
    expect(parseBoards("{oops")).toEqual({});
    expect(parseBoards("[1]")).toEqual({});
    expect(parseBoards("null")).toEqual({});
    expect(parseBoards('{"w1":"b","w2":3}')).toEqual({ w1: "b" });
  });
});

describe("parseWorkspaces", () => {
  it("reads the stored workspace names", () => {
    expect(parseWorkspaces('["w1","w2"]')).toEqual(["w1", "w2"]);
  });

  it("reads nothing, a corrupt value or a non-array as none and drops non-string entries", () => {
    expect(parseWorkspaces(null)).toEqual([]);
    expect(parseWorkspaces("[oops")).toEqual([]);
    expect(parseWorkspaces('{"w1":"b"}')).toEqual([]);
    expect(parseWorkspaces("null")).toEqual([]);
    expect(parseWorkspaces('["w1",3]')).toEqual(["w1"]);
  });
});

describe("activeItemsSections", () => {
  const pipelines: Pipelines = {
    app: [
      { name: "default", pipeline: null, error: null, watched: [], paused: [], problems: {} },
      { name: "research", pipeline: null, error: null, watched: [], paused: [], problems: {} },
    ],
  };
  const followUp = ["Deploy"];

  it("puts an item that is blocked, has a session and follow-ups in Blocked only", () => {
    const all = item({ dir: "a", agent_status: "blocked: q", session: true, follow_ups: followUp });
    const sections = activeItemsSections([all], pipelines);
    expect(sections.blocked).toEqual([all]);
    expect(sections.running).toEqual([]);
    expect(sections.followUps).toEqual([]);
  });

  it("puts a session item with follow-ups in Running only and leaves out the rest", () => {
    const running = item({ dir: "a", session: true, follow_ups: followUp });
    const open = item({ dir: "b", follow_ups: followUp });
    const sections = activeItemsSections([running, open, item({ dir: "c" })], pipelines);
    expect(sections.running).toEqual([running]);
    expect(sections.followUps).toEqual([open]);
    expect(sections.blocked).toEqual([]);
  });

  it("includes the items of every board, ordered by board, then title", () => {
    const b = item({ dir: "b", title: "B", board: "research", agent_status: "blocked: x" });
    const z = item({ dir: "z", title: "Z", board: "default", agent_status: "blocked: x" });
    const a = item({ dir: "a", title: "A", board: "default", agent_status: "blocked: x" });
    expect(activeItemsSections([b, z, a], pipelines).blocked.map((i) => i.dir)).toEqual(["a", "z", "b"]);
  });
});

describe("showsBlockedBar", () => {
  const turnEnd = "blocked: waiting for input";
  it("hides the turn-end wait of a chat session on the agent tab", () => {
    expect(showsBlockedBar(item({ chat: true, agent_status: turnEnd }), "agent")).toBe(false);
  });
  it("keeps it on other tabs, for terminal sessions and for other blocked reasons", () => {
    expect(showsBlockedBar(item({ chat: true, agent_status: turnEnd }), "brief")).toBe(true);
    expect(showsBlockedBar(item({ chat: false, agent_status: turnEnd }), "agent")).toBe(true);
    expect(showsBlockedBar(item({ chat: true, agent_status: "blocked: permission: Bash ls" }), "agent")).toBe(true);
    expect(showsBlockedBar(item({ chat: true, agent_status: "blocked: cannot switch x: y" }), "agent")).toBe(true);
  });
  it("shows nothing for an item that is not blocked", () => {
    expect(showsBlockedBar(item({ chat: true, agent_status: "working" }), "agent")).toBe(false);
  });
  it("waitsForNextMessage only for a chat's turn-end wait", () => {
    expect(waitsForNextMessage(item({ chat: true, agent_status: turnEnd }))).toBe(true);
    expect(waitsForNextMessage(item({ chat: false, agent_status: turnEnd }))).toBe(false);
    expect(waitsForNextMessage(item({ chat: true, agent_status: "blocked: permission: Bash ls" }))).toBe(false);
  });
});
