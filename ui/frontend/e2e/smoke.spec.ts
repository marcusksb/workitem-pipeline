// Runs the built backend against a real tmux session; needs `cargo build` and `npm run build` first.
import { expect, Page, test } from "@playwright/test";
import { ChildProcess, execFileSync, spawn } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const port = 7392;
const socket = `wi-e2e-${process.pid}`;
let server: ChildProcess;
let base = "";
let repo = "";
/** The workspace folder; the first test creates it in the UI, then `seed` fills it. */
let ws = "";
let home = "";

/** Items, a second board, learnings and plans, written into the workspace once the UI created it. */
function seed() {
  const write = (path: string, text: string) => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, text);
  };
  write(
    join(ws, "T-1-demo/workitem.md"),
    "---\ntitle: Demo blocked item\ntype: bug\nstage: analyze\nboard: default\napproved: false\nagent_status: blocked: need your answer\nissue: T-1\npr: https://github.com/demo/repo/pull/42\npr_state: open\npr_ci: failing\n---\n\n# Demo\n\nHello brief text.\n",
  );
  write(
    join(ws, "T-2-gate/workitem.md"),
    "---\ntitle: Brief waiting\ntype: feature\nstage: ready_for_development\nboard: default\napproved: false\nagent_status: ok\nissue: T-2\n---\n\n# Gate\n",
  );
  write(join(ws, "T-2-gate/notes/findings.md"), "# Findings\n\n- the cache is stale\n");
  write(join(ws, "T-2-gate/log.txt"), "line one\nline two\n");
  write(join(ws, "T-2-gate/drafts.html"), "<p>Draft → ä</p><script>document.body.append('scripted')</script>");
  write(
    join(ws, "T-3-approve/workitem.md"),
    "---\ntitle: Approve me\ntype: feature\nstage: ready_for_development\nboard: default\napproved: false\nagent_status: ok\nissue: T-3\n---\n\n# Approve\n",
  );
  write(join(ws, "T-3-approve/long.md"), `# Long\n\n${Array.from({ length: 120 }, (_, i) => `Paragraph ${i}.`).join("\n\n")}\n`);
  write(
    join(ws, "boards/research.json"),
    JSON.stringify({ repo, brief_sections: [], entry: "idea", stages: [{ name: "idea", next: ["findings"] }, { name: "findings", next: [] }] }),
  );
  write(
    join(ws, "T-4-research/workitem.md"),
    "---\ntitle: Research item\ntype: feature\nstage: idea\nboard: research\nagent_status: ok\nissue: T-4\npr: https://github.com/demo/repo/pull/43\npr_state: open\npr_ci: pending\n---\n\n# Research\n",
  );
  const findings = Array.from({ length: 6 }, (_, i) => `- [ ] **Finding ${i}**\\\n  What is wrong and how to fix it.\n`).join("\n");
  write(
    join(ws, "T-5-tasks/workitem.md"),
    `---\ntitle: Task list\ntype: review\nstage: done\nboard: default\nagent_status: ok\nissue: T-5\n---\n\n# Review\n\n${"A paragraph.\n\n".repeat(30)}${findings}`,
  );
  write(
    join(ws, "T-6-follow-ups/workitem.md"),
    `---\ntitle: Merged with follow-ups\ntype: feature\nstage: done\nboard: default\nagent_status: ok\nissue: T-6\n---\n\n# Done\n\n${"A paragraph.\n\n".repeat(40)}## Follow-ups\n\n- [ ] Deploy to prod\n- [x] Tell support\n- [ ] Remove the flag\n`,
  );
  write(
    join(ws, "T-7-ui/workitem.md"),
    "---\ntitle: Show the new field\ntype: feature\nstage: backlog\nboard: research\nagent_status: ok\nissue: T-7\ndepends_on: T-1-demo\n---\n\n# UI\n",
  );
  write(
    join(ws, "T-8-child/workitem.md"),
    "---\ntitle: Split off part\ntype: feature\nstage: idea\nboard: research\nagent_status: ok\nparent: T-2-gate\n---\n\n# Child\n",
  );
  write(
    join(ws, "boards/default/learnings.md"),
    "# Learnings\n\n- Never mock tmux in tests. (source: https://github.com/demo/repo/pull/42#discussion_r1)\n",
  );
  write(
    join(ws, "plans/abc123.md"),
    "---\ntopic: Split the auth module\nsummary: Comparing a facade with a full split\nstatus: waiting\nworkitems: T-2-gate\nclaude_session: 1\ncreated: 2\n---\n\n## Prompt\n\nSplit the auth module\n\n## Plan\n\n1. Extract the token store\n",
  );
  write(
    join(ws, "plans/def456.md"),
    "---\ntopic: Old idea\nsummary: Parked\nstatus: ended\nclaude_session: 2\ncreated: 1\n---\n\n## Prompt\n\nOld idea\n",
  );
}

test.beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "wi-e2e-"));
  repo = join(dir, "repo");
  mkdirSync(repo, { recursive: true });
  home = join(dir, "home");
  ws = join(home, "workspaces/demo");
  // Sessions the UI started carry their workspace folder; the folder does not have to exist yet.
  const tag = [";", "set-option", "@workitem_workspace", ws];
  execFileSync("tmux", ["-L", socket, "new-session", "-d", "-s", "wi-plan-abc123", "-c", repo, "echo planning-agent-ready; sleep 600", ...tag]);
  execFileSync("tmux", [
    "-L", socket, "new-session", "-d", "-s", "wi-T-1-demo", "-c", repo,
    "echo 'agent: which db do you want?'; read a; echo got:$a; sleep 600", ...tag,
  ]);

  server = spawn(resolve("../backend/target/debug/workload"), [], {
    env: {
      ...process.env,
      WORKITEM_UI_HOME: home,
      WORKITEM_UI_PORT: String(port),
      WORKITEM_UI_TMUX_SOCKET: socket,
      WORKITEM_UI_DISPATCH: "off",
    },
  });
  base = await new Promise<string>((done, fail) => {
    server.stdout!.on("data", (chunk: Buffer) => {
      const url = /http:\/\/\S+/.exec(chunk.toString());
      if (url) done(url[0]);
    });
    server.on("error", fail);
  });
});

test.afterAll(() => {
  server?.kill();
  try {
    execFileSync("tmux", ["-L", socket, "kill-server"]);
  } catch {}
});

test.describe.configure({ mode: "serial" });

test("add a workspace, find the blocked item, answer the agent in the browser terminal", async ({ page }) => {
  await page.goto(base);
  await expect(page.getByText("No workspaces yet")).toBeVisible();
  expect(page.url()).not.toContain("token");

  await page.getByRole("button", { name: /^Workspace/ }).click();
  await page.getByRole("menuitem", { name: "Add workspace" }).click();
  await page.getByPlaceholder("content-delivery").fill("demo");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("No boards in demo yet")).toBeVisible();
  seed();

  // The default board is the bundled one for the repo.
  await page.getByRole("button", { name: "New board" }).click();
  await page.getByPlaceholder("backend").fill("default");
  await page.getByPlaceholder("/absolute/path/to/repo").fill(repo);
  await page.getByRole("button", { name: "Add", exact: true }).click();

  const board = page.locator(".board");
  await expect(board.getByText("Demo blocked item")).toBeVisible();
  expect(JSON.parse(readFileSync(join(ws, "boards/default.json"), "utf8")).repo).toBe(realpathSync(repo));
  const blocked = board.locator(".card.blocked", { hasText: "Demo blocked item" });
  await expect(blocked).toBeVisible();
  // The card's PR pill is coloured by its merge state, then approval and CI icons; its status line says why the agent stopped.
  await expect(blocked.getByRole("link", { name: "#42 merge unknown" })).toHaveAttribute("href", "https://github.com/demo/repo/pull/42");
  await expect(blocked.getByRole("img", { name: /^CI failing/ })).toBeVisible();
  await expect(blocked.getByRole("img", { name: /^CI failing/ })).not.toHaveClass(/animate-spin/);
  await expect(blocked.locator(".agent-status")).toHaveText("Blocked");
  await board.getByText("Demo blocked item").click();

  const terminal = page.locator(".detail .xterm-rows");
  await expect(terminal).toContainText("which db do you want?");
  await page.locator(".detail .xterm").click();
  await page.keyboard.type("postgres\n");
  await expect(terminal).toContainText("got:postgres");

  await expect(page.locator(".detail").getByRole("link", { name: "#42 merge unknown" })).toHaveAttribute("href", "https://github.com/demo/repo/pull/42");
  await page.getByRole("tab", { name: "PR", exact: true }).click();
  await expect(page.locator(".brief .pr-link")).toHaveAttribute("href", "https://github.com/demo/repo/pull/42");
  await page.getByRole("tab", { name: "Brief", exact: true }).click();
  await expect(page.getByText("Hello brief text.")).toBeVisible();

  // Closing the panel detaches; the agent session survives.
  await page.getByRole("button", { name: "Close", exact: true }).click();
  execFileSync("tmux", ["-L", socket, "has-session", "-t", "wi-T-1-demo"]);
});

test("approve at the gate from the gate bar", async ({ page }) => {
  await page.goto(base);
  const gateColumn = page.locator(".column", { hasText: "ready for development" });

  // Approving moves the item on, to the stage the gate names.
  await gateColumn.getByText("Approve me").click();
  // An item at a gate opens on its brief.
  await expect(page.getByRole("tab", { name: "Brief", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".detail").getByRole("button", { name: "Discuss brief" })).toHaveCount(2);
  await page.locator(".detail").getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.locator(".column", { hasText: "in development" })).toContainText("Approve me");
  await expect(gateColumn).not.toContainText("Approve me");
});

test("the Agent tab comes first and an item without a session offers a message to start one with", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Brief waiting");
  // Without a tab in the URL, the Agent tab is open, with the start box focused.
  await page.goto(`${base.split("#")[0]}#demo/T-5-tasks`);
  await expect(page.locator(".detail").getByRole("tab").first()).toHaveText("Agent");
  await expect(page.getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
  // The tab row has an icon of the same name, so the composer is addressed by its form.
  const composer = page.locator(".detail form");
  const box = composer.getByRole("textbox", { name: "Message the agent to start a session…" });
  await expect(box).toBeFocused();
  const send = composer.getByRole("button", { name: "Start agent session", exact: true });
  await expect(send).toBeDisabled();
  await box.fill("do the X thing");
  await expect(send).toBeEnabled();
});

test("an open brief edit keeps its tab when the item leaves the gate", async ({ page }) => {
  const file = join(ws, "T-3-approve/workitem.md");
  const original = readFileSync(file, "utf8");
  writeFileSync(file, original.replace(/^stage: .*$/m, "stage: ready_for_development"));
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  await page.goto(`${base.split("#")[0]}#demo/T-3-approve`);
  const detail = page.locator(".detail");
  await detail.getByRole("button", { name: "Edit", exact: true }).click();
  await detail.getByRole("textbox").fill("# Unsaved edit");
  writeFileSync(file, original.replace(/^stage: .*$/m, "stage: in_development"));
  await expect(detail.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(detail.getByRole("textbox")).toHaveValue("# Unsaved edit");
  writeFileSync(file, original);
});

test("text typed on the Agent tab keeps it when the item reaches the gate", async ({ page }) => {
  const file = join(ws, "T-3-approve/workitem.md");
  const original = readFileSync(file, "utf8");
  writeFileSync(file, original.replace(/^stage: .*$/m, "stage: analyze"));
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  await page.goto(`${base.split("#")[0]}#demo/T-3-approve`);
  const detail = page.locator(".detail");
  const box = detail.getByPlaceholder("Message the agent to start a session…");
  await expect(detail.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await box.pressSequentially("Look at the logs");
  writeFileSync(file, original.replace(/^stage: .*$/m, "stage: ready_for_development"));
  await expect(detail.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await expect(box).toHaveValue("Look at the logs");
  writeFileSync(file, original);
});

test("shortcuts, and typing on an Agent tab the URL named, do not keep it at the gate", async ({ page }) => {
  const file = join(ws, "T-3-approve/workitem.md");
  const original = readFileSync(file, "utf8");
  writeFileSync(file, original.replace(/^stage: .*$/m, "stage: analyze"));
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  await page.goto(`${base.split("#")[0]}#demo/T-3-approve`);
  const detail = page.locator(".detail");
  const box = detail.getByPlaceholder("Message the agent to start a session…");
  const brief = detail.getByRole("tab", { name: "Brief", exact: true });
  await expect(detail.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await box.press("Shift");
  await box.press("Meta");
  writeFileSync(file, original.replace(/^stage: .*$/m, "stage: ready_for_development"));
  await expect(brief).toHaveAttribute("aria-selected", "true");

  await detail.getByRole("tab", { name: "Agent", exact: true }).click();
  await box.pressSequentially("Look");
  await page.goBack();
  await expect(brief).toHaveAttribute("aria-selected", "true");
  writeFileSync(file, original);
});

test("deep links and history navigate items and tabs", async ({ page }) => {
  await page.goto(base);
  await page.locator(".board").getByText("Demo blocked item").click();
  await expect(page).toHaveURL(/#demo\/T-1-demo$/);
  await expect(page.getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Info" }).click();
  await expect(page).toHaveURL(/#demo\/T-1-demo\/info$/);
  await expect(page.getByRole("button", { name: "Remove", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start agent session", exact: true })).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(/#demo\/T-1-demo$/);
  // T-1 is blocked with a live session, so the default tab is the terminal.
  await expect(page.locator(".detail .xterm-rows")).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/#demo\/T-1-demo\/info$/);

  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".detail")).toHaveCount(0);

  await page.goto(`${base.split("#")[0]}#demo/T-1-demo/terminal`);
  await expect(page.locator(".detail .xterm-rows")).toBeVisible();

  // Escape belongs to the agent while the terminal has focus, so the item stays open.
  await page.locator(".detail .xterm").click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".detail")).toHaveCount(1);

  // A dialog opened from the board renders outside it, but a click in it does not close the item.
  await page.getByRole("button", { name: "analyze settings" }).click();
  const source = page.getByRole("dialog", { name: "analyze: stage" });
  await source.getByRole("heading", { name: "analyze: stage" }).click();
  await page.keyboard.press("Escape");
  await expect(source).toHaveCount(0);
  await expect(page.locator(".detail")).toHaveCount(1);

  // A click on the board outside any card closes the item like the Close button.
  await page.locator(".column h2").first().click({ position: { x: 2, y: 2 } });
  await expect(page.locator(".detail")).toHaveCount(0);

  // So does a click on the sidebar outside its controls.
  await page.locator(".card").first().click();
  await expect(page.locator(".detail")).toHaveCount(1);
  await page.locator("nav").first().click({ position: { x: 2, y: 2 } });
  await expect(page.locator(".detail")).toHaveCount(0);

  // Escape closes the item like a background click, once the terminal no longer has focus.
  await page.locator(".card").first().click();
  await expect(page.locator(".detail")).toHaveCount(1);
  await page.locator(".detail h2").click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".detail")).toHaveCount(0);

  // In the brief editor it cancels the edit first: with no changes it just leaves the editor.
  await page.locator(".card").first().click();
  await page.getByRole("tab", { name: "Brief", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.locator(".detail textarea")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".detail textarea")).toHaveCount(0);
  await expect(page.locator(".detail")).toHaveCount(1);

  // A changed brief asks before Escape from outside the editor closes the panel and drops it.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator(".detail textarea").fill("A change");
  await page.locator(".detail h2").click();
  let asked = "";
  page.once("dialog", (dialog) => {
    asked = dialog.message();
    void dialog.dismiss();
  });
  await page.keyboard.press("Escape");
  expect(asked).toContain("Discard");
  await expect(page.locator(".detail")).toHaveCount(1);

  // The Info draft asks the same way once a field changed.
  await page.getByRole("tab", { name: "Info", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator(".detail input").first().fill("changed");
  page.once("dialog", (dialog) => void dialog.dismiss());
  await page.keyboard.press("Escape");
  await expect(page.locator(".detail input").first()).toBeVisible();
  await expect(page.locator(".detail")).toHaveCount(1);
});

test("a workspace's boards are tabs in the sidebar and the chosen board stays in the URL", async ({ page }) => {
  await page.goto(base);
  const tabs = page.getByRole("tablist", { name: "Boards" });
  await expect(tabs.getByRole("tab", { name: /default/ })).toHaveAttribute("aria-selected", "true");

  // Each board shows how many items it has, and how many of them are blocked.
  await expect(tabs.getByRole("tab", { name: /default/ })).toHaveText("default15");
  await expect(tabs.getByRole("tab", { name: /research/ })).toHaveText("research3");
  // Loaded, the default board has no research column (its child of T-2-gate still shows under the parent).
  await expect(page.locator('.column[data-stage="idea"]')).toHaveCount(0);
  await expect(page.locator(".top-bar h1")).toHaveText("default");
  await expect(page.locator(".top-bar")).toContainText("repo");
  await tabs.getByRole("tab", { name: /research/ }).click();
  await expect(page).toHaveURL(/#\?workspace=demo&board=research$/);
  await expect(page.locator(".column", { hasText: "idea" })).toContainText("Research item");
  // A running CI spins its icon (unless the user prefers reduced motion); a failing one stays still (see the first test).
  await expect(page.locator(".card", { hasText: "Research item" }).getByRole("img", { name: "CI running" })).toHaveClass(/motion-safe:animate-spin/);
  await expect(page.locator(".column", { hasText: "backlog" })).toHaveCount(0);

  // The choice survives a reload, and an item's deep link keeps it.
  await page.reload();
  await expect(tabs.getByRole("tab", { name: /research/ })).toHaveAttribute("aria-selected", "true");
  await page.locator(".column", { hasText: "idea" }).getByText("Research item").click();
  await expect(page).toHaveURL(/#demo\/T-4-research\?board=research$/);
  // Without board= in the URL, the remembered board is selected and is the one shown.
  await page.goto(`${base.split("#")[0]}#?workspace=demo`);
  await expect(tabs.getByRole("tab", { name: /research/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('.column[data-stage="idea"]')).toContainText("Research item");
  await expect(page.locator('.column[data-stage="backlog"]')).toHaveCount(0);
});

test("Active Items lists blocked items and follow-ups of every board and leaves with a board tab", async ({ page }) => {
  await page.goto(base);
  await page.getByRole("button", { name: /Active Items/ }).click();
  await expect(page).toHaveURL(/page=active/);
  await expect(page.getByRole("tab", { selected: true })).toHaveCount(0);
  const blocked = page.locator('section[data-section="blocked"]');
  const card = blocked.locator(".card", { hasText: "Demo blocked item" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("default");
  await expect(card).toContainText(/analyze/i);
  await expect(page.locator('section[data-section="follow-ups"]').locator(".card", { hasText: "Merged with follow-ups" })).toBeVisible();
  // An opened item keeps the page; a board tab leaves it.
  await card.click();
  await expect(page).toHaveURL(/#demo\/T-1-demo\?.*page=active/);
  await page.getByRole("tablist", { name: "Boards" }).getByRole("tab", { name: /research/ }).click();
  await expect(page).not.toHaveURL(/page=active/);
  await expect(page.locator(".column", { hasText: "idea" })).toContainText("Research item");
});

test("the top bar switches Board and List and opens New workitem on the board on screen", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Demo blocked item");
  await page.goto(`${base.split("#")[0]}#?workspace=demo&board=research`);
  const view = page.getByRole("group", { name: "View" });
  await expect(view.getByRole("button", { name: "board" })).toHaveAttribute("aria-pressed", "true");
  await view.getByRole("button", { name: "list" }).click();
  await expect(page.locator(".board.list")).toContainText("Research item");
  await page.reload();
  await expect(view.getByRole("button", { name: "list" })).toHaveAttribute("aria-pressed", "true");
  await view.getByRole("button", { name: "board" }).click();
  await expect(page.locator(".board.list")).toHaveCount(0);

  await page.getByRole("button", { name: "New workitem" }).click();
  const dialog = page.getByRole("dialog", { name: "New workitem in demo" });
  await expect(dialog.getByRole("combobox")).toHaveValue("research");
  const task = dialog.getByRole("textbox", { name: "Task" });
  await expect(task).toBeFocused();
  const create = dialog.getByRole("button", { name: "Create workitem" });
  await expect(create).toBeDisabled();
  await task.fill("a draft");
  await expect(create).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "New workitem" }).click();
  await expect(dialog.getByRole("textbox", { name: "Task" })).toHaveValue("a draft");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("the top bar's toggle switches light and dark and the choice survives a reload", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(base);
  const html = page.locator("html");
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await expect(html).not.toHaveAttribute("data-theme");
  expect(await background()).toBe("rgb(251, 251, 252)");

  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  expect(await background()).toBe("rgb(17, 17, 19)");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(html).toHaveAttribute("data-theme", "light");

  // A picked theme wins over the OS.
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await background()).toBe("rgb(251, 251, 252)");
  await expect(page.getByRole("button", { name: "Switch to dark mode" })).toBeVisible();
});

test("the bell counts unread notifications and opening the inbox under it clears it", async ({ page }) => {
  await page.goto(base);
  const bell = page.locator(".notification-bell");
  await expect(bell).toBeVisible();
  const entry = (id: string, dir: string, title: string, text: string) => ({ id, kind: "blocked", workspace: "demo", dir, title, text, at: Date.now(), read: false });
  await page.evaluate(
    (entries) => localStorage.setItem("workload.inbox", JSON.stringify(entries)),
    [entry("a", "T-1-demo", "Demo blocked item", "Blocked: need your answer"), entry("b", "gone", "Gone item", "Blocked: old")],
  );
  await page.reload();
  await expect(bell).toHaveAttribute("aria-label", "Notifications, 2 unread");
  await expect(page).toHaveTitle("(2) Workload");

  await bell.click();
  const inbox = page.locator(".notification-inbox");
  await expect(inbox.locator(".notification")).toHaveCount(2);
  // A panel anchored under the bell and right-aligned to it, not a centered modal.
  const bellBox = (await bell.boundingBox())!;
  const inboxBox = (await inbox.boundingBox())!;
  expect(inboxBox.y).toBeGreaterThanOrEqual(bellBox.y + bellBox.height);
  expect(Math.abs(inboxBox.x + inboxBox.width - (bellBox.x + bellBox.width))).toBeLessThan(2);
  await expect(inbox.locator(".notification.unread")).toHaveCount(2);
  await expect(inbox.locator(".notification").nth(1)).toContainText("removed");
  await expect(bell).toHaveAttribute("aria-label", "Notifications");
  await expect(page.locator(".notification-badge")).toHaveCount(0);
  await expect(page).toHaveTitle("Workload");

  // A click outside closes it, and the highlight is gone when it opens again.
  await page.mouse.click(10, inboxBox.y + inboxBox.height + 40);
  await expect(inbox).toHaveCount(0);
  await bell.click();
  await expect(inbox.locator(".notification.unread")).toHaveCount(0);
  // A second click on the bell closes it too, and so does Esc.
  await bell.click();
  await expect(inbox).toHaveCount(0);
  await bell.click();
  await page.keyboard.press("Escape");
  await expect(inbox).toHaveCount(0);

  // Opening a row opens its item and closes the panel.
  await bell.click();
  await inbox.getByRole("button", { name: /Demo blocked item/ }).click();
  await expect(inbox).toHaveCount(0);
  await expect(page.locator(".detail")).toContainText("Demo blocked item");
  await page.evaluate(() => localStorage.removeItem("workload.inbox"));
});

test("the sidebar opens the workspace's settings, watchers and a new plan", async ({ page }) => {
  await page.goto(base);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Settings of demo" }).getByLabel("Agent")).toBeFocused();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Watchers" }).click();
  await expect(page.getByRole("dialog", { name: "Watchers of demo" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New plan" }).click();
  // The composer floats over the main area: one text box, no title or form fields, no picker with one workspace.
  const composer = page.getByRole("dialog", { name: "New planning session" });
  const plan = composer.getByRole("textbox", { name: "What do you want to plan?" });
  await expect(plan).toBeFocused();
  // A click outside closes it.
  const main = (await page.locator("main").boundingBox())!;
  await page.mouse.click(main.x + main.width - 8, main.y + main.height - 8);
  await expect(composer).toHaveCount(0);
  await page.getByRole("button", { name: "New plan" }).click();
  await expect(plan).toBeFocused();
  await expect(composer.getByRole("combobox", { name: "Workspace" })).toHaveCount(0);
  await expect(composer).toContainText("cannot change code");
  const send = composer.getByRole("button", { name: "Start planning session" });
  await expect(send).toBeDisabled();
  // It floats centered over the main area.
  await expect.poll(async () => { const box = (await composer.boundingBox())!; return box.y + box.height / 2; }).toBeCloseTo(main.y + main.height / 2, 0);
  const card = (await composer.boundingBox())!;
  expect(card.x + card.width / 2).toBeCloseTo(main.x + main.width / 2, 0);
  // It grows with its text, both ways, and stays centered.
  const oneLine = (await plan.boundingBox())!.height;
  await page.keyboard.type("Topic");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("details");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("more");
  await expect(plan).toHaveValue("Topic\ndetails\nmore");
  expect((await plan.boundingBox())!.height).toBeGreaterThan(oneLine);
  const grown = (await composer.boundingBox())!;
  expect(grown.height).toBeGreaterThan(card.height);
  expect(grown.y + grown.height / 2).toBeCloseTo(main.y + main.height / 2, 0);
  await expect(send).toBeEnabled();
  // Enter submits; the request is answered here so no agent session starts, and the error shows in the card.
  // While it is in flight the composer does not close, so a reopened one cannot start the plan twice.
  let answer = () => {};
  await page.route("**/api/workspaces/demo/plans", (route) => {
    answer = () => void route.fulfill({ status: 500, body: "stubbed" });
  });
  const posted = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/workspaces/demo/plans"));
  await page.keyboard.press("Enter");
  expect((await posted).postDataJSON()).toMatchObject({ input: "Topic\ndetails\nmore" });
  await expect(send).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(composer).toBeVisible();
  answer();
  await expect(composer).toContainText("Internal Server Error");
  await expect(plan).toHaveValue("Topic\ndetails\nmore");
  // Closing keeps the draft: reopening continues it, with the cursor at the end.
  await page.mouse.click(main.x + 8, main.y + 8);
  await expect(composer).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "New plan" }).click();
  await expect(plan).toBeFocused();
  await expect(plan).toHaveValue("Topic\ndetails\nmore");
  await page.keyboard.type("!");
  await expect(plan).toHaveValue("Topic\ndetails\nmore!");
  // Only opening moves the cursor: leaving the text box and coming back keeps where it was.
  await plan.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 2));
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(plan).toBeFocused();
  expect(await plan.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("at phone width every shell action stays reachable without horizontal scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Demo blocked item");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  const opens = async (button: string, dialog: string) => {
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  await opens("New board", "Add a board to demo");
  await opens("New plan", "New planning session");
  await opens("Learnings", "Learnings in demo · default");
  await opens("Watchers", "Watchers of demo");
  await opens("Settings", "Settings of demo");
  await opens("New workitem", "New workitem in demo");
  await page.getByRole("button", { name: /^Workspace/ }).click();
  await page.getByRole("menuitem", { name: "Add workspace" }).click();
  await expect(page.getByRole("dialog", { name: "Add workspace" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Search/ }).click();
  await expect(page.getByRole("combobox", { name: "Search workitems" })).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("the sidebar collapses to a rail on narrow windows and the toggle overrides it", async ({ page }) => {
  await page.goto(base);
  const sidebar = page.locator(".sidebar");
  await expect(sidebar).toHaveAttribute("data-collapsed", "false");
  await page.setViewportSize({ width: 1000, height: 740 });
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  // The rail keeps every entry, by name, with the board counts left out.
  await expect(page.getByRole("tab", { name: /research/ })).toBeVisible();
  await expect(page.getByText("15", { exact: true })).toBeHidden();

  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(sidebar).toHaveAttribute("data-collapsed", "false");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");

  // At phone width the expanded sidebar floats; picking a board closes it.
  await page.setViewportSize({ width: 375, height: 740 });
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await page.getByRole("tab", { name: /research/ }).click();
  await expect(page).toHaveURL(/board=research/);
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("expand on hover keeps the sidebar a rail that floats open under the pointer", async ({ page }) => {
  await page.goto(base);
  const sidebar = page.locator(".sidebar");
  const hover = page.getByRole("button", { name: "Expand on hover" });
  await hover.click();
  await expect(hover).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /^(Collapse|Expand) sidebar$/ })).toBeDisabled();
  // Still open while the pointer is on it; a rail once it leaves, and the board does not move.
  await expect(sidebar).toHaveAttribute("data-collapsed", "false");
  const left = await page.locator(".content").boundingBox();
  await page.mouse.move(800, 400);
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  expect((await page.locator(".content").boundingBox())?.x).toBe(left?.x);
  await sidebar.hover();
  await expect(sidebar).toHaveAttribute("data-collapsed", "false");

  // The choice survives a reload; turning it off keeps the sidebar open.
  await page.reload();
  await page.mouse.move(800, 400);
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  await hover.click();
  await expect(hover).toHaveAttribute("aria-pressed", "false");
  await page.mouse.move(800, 400);
  await expect(sidebar).toHaveAttribute("data-collapsed", "false");
});

test("the selected workspace stays in the URL and survives a reload", async ({ page }) => {
  await page.goto(base);
  const switcher = page.getByRole("button", { name: /^Workspace/ });
  await switcher.click();
  await page.getByRole("menuitem", { name: "Add workspace" }).click();
  await page.getByPlaceholder("content-delivery").fill("other");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(switcher).toHaveAccessibleName("Workspace: other");
  await expect(page).toHaveURL(/#\?workspace=other$/);
  await expect(page.locator(".board")).not.toContainText("Demo blocked item");
  await page.reload();
  await expect(switcher).toHaveAccessibleName("Workspace: other");
  await switcher.click();
  await expect(page.getByRole("menuitemradio", { name: "other" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: "demo" }).click();
  await expect(page).toHaveURL(/#\?workspace=demo$/);
  await expect(page.locator(".board")).toContainText("Demo blocked item");
});

test("Active Items has the Board and List views and comes back when its workspace does", async ({ page }) => {
  await page.goto(base);
  await page.getByRole("button", { name: /Active Items/ }).click();
  await expect(page.locator(".top-bar h1")).toHaveText("Active Items");
  const columns = page.locator('.active-items [data-view]');
  await expect(columns).toHaveAttribute("data-view", "board");
  await expect(columns.locator("section[data-section]")).toHaveCount(3);
  const view = page.getByRole("group", { name: "View" });
  await view.getByRole("button", { name: "list" }).click();
  await expect(columns).toHaveAttribute("data-view", "list");
  await view.getByRole("button", { name: "board" }).click();

  const switcher = page.getByRole("button", { name: /^Workspace/ });
  await switcher.click();
  await page.getByRole("menuitemradio", { name: "other" }).click();
  await expect(page).toHaveURL(/#\?workspace=other$/);
  await expect(page.locator(".active-items")).toHaveCount(0);
  await switcher.click();
  await page.getByRole("menuitemradio", { name: "demo" }).click();
  await expect(page.locator('section[data-section="blocked"]')).toContainText("Demo blocked item");
  await expect(page).toHaveURL(/page=active/);

  // Back from a board tab returns to the remembered page.
  const research = page.getByRole("tablist", { name: "Boards" }).getByRole("tab", { name: /research/ });
  await research.click();
  await expect(page.locator(".active-items")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('section[data-section="blocked"]')).toContainText("Demo blocked item");

  // A board tab is what the workspace opens on next.
  await research.click();
  await page.goto(`${base.split("#")[0]}#?workspace=demo`);
  await expect(page.locator(".board")).toContainText("Research item");
  await expect(page.locator(".active-items")).toHaveCount(0);
});

test("a card that waits on an unmerged item opens its Depends on tab, which opens the dependency on its own board", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Demo blocked item");
  await page.goto(`${base.split("#")[0]}#?workspace=demo&board=research`);
  const chip = page.locator(".card", { hasText: "Show the new field" }).locator(".chip.waits-on");
  await expect(chip).toHaveText("depends on 1");
  await chip.click();
  await expect(page).toHaveURL(/#demo\/T-7-ui\/dependencies/);
  const deps = page.locator(".dependencies");
  await expect(deps).toContainText("default");
  await expect(deps).toContainText("not merged");
  await deps.locator(".child-head .link").first().click();
  await expect(page).toHaveURL(/#demo\/T-1-demo\?board=default$/);
  await expect(page.getByRole("tablist", { name: "Boards" }).getByRole("tab", { name: /default/ })).toHaveAttribute("aria-selected", "true");

  // The tab edits the list; Info no longer shows it.
  await page.goto(`${base.split("#")[0]}#demo/T-7-ui/info`);
  await expect(page.locator(".dependencies")).toHaveCount(0);
  await page.goto(`${base.split("#")[0]}#demo/T-7-ui/dependencies`);
  await expect(deps.locator("li")).toContainText("Demo blocked item");
  await deps.getByRole("button", { name: "Remove T-1-demo" }).click();
  await expect(deps).toContainText("nothing");
  await deps.getByRole("combobox", { name: "Add a dependency" }).selectOption("T-2-gate");
  await expect(deps.locator("li")).toContainText("Brief waiting");
  expect(readFileSync(join(ws, "T-7-ui/workitem.md"), "utf8")).toContain("depends_on: T-2-gate\n");
});

test("a card's parent badge opens the parent on its own board", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Demo blocked item");
  await page.goto(`${base.split("#")[0]}#?workspace=demo&board=research`);
  const badge = page.locator(".card", { hasText: "Split off part" }).getByRole("button", { name: "Open parent T-2-gate" });
  await expect(badge).toHaveText("parent");
  await expect(badge).toHaveAttribute("title", "split from T-2-gate");
  await badge.click();
  await expect(page).toHaveURL(/#demo\/T-2-gate\?board=default$/);
  await expect(page.locator(".detail")).toContainText("Brief waiting");
});

test("quick search opens an item by Jira key, PR number or title, on its own board", async ({ page }) => {
  await page.goto(base);
  const search = page.getByRole("combobox", { name: "Search workitems" });
  await expect(page.locator(".board").getByText("Demo blocked item")).toBeVisible();

  await page.keyboard.press("ControlOrMeta+k");
  await search.fill("t-4");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#demo\/T-4-research\?board=research$/);
  await expect(search).toHaveCount(0);

  // The shortcut also works while the terminal has focus.
  await page.goto(`${base.split("#")[0]}#demo/T-1-demo/agent`);
  await page.locator(".detail .xterm").click();
  await page.keyboard.press("ControlOrMeta+k");
  await search.fill("#42");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveText([/Demo blocked item/]);
  await page.keyboard.press("Escape");
  await expect(search).toHaveCount(0);

  await page.getByRole("button", { name: /Search/ }).click();
  await search.fill("approve");
  await page.getByRole("option", { name: /Approve me/ }).click();
  await expect(page).toHaveURL(/#demo\/T-3-approve\?board=default$/);
});

test("the palette runs New plan and New workitem", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board").getByText("Demo blocked item")).toBeVisible();
  const search = page.getByRole("combobox", { name: "Search workitems" });

  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("group", { name: "Actions" }).getByRole("option")).toContainText(["New workitem", "New plan"]);
  await search.fill("new plan");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "New planning session" }).getByRole("textbox")).toBeFocused();
  await expect(search).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.keyboard.press("ControlOrMeta+k");
  await search.fill("new workitem");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "New workitem in demo" })).toBeVisible();
});

test("the Files tab lists the workitem folder and previews a file", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Brief waiting");
  await page.goto(`${base.split("#")[0]}#demo/T-2-gate/files`);
  const list = page.locator(".file-list");
  await expect(list.getByRole("button")).toHaveText([/drafts\.html/, /log\.txt/, /notes\/findings\.md/, /workitem\.md/]);
  await list.getByRole("button", { name: /log\.txt/ }).click();
  await expect(page.locator(".file-preview pre")).toHaveText("line one\nline two\n");
  await list.getByRole("button", { name: /findings\.md/ }).click();
  await expect(page.locator(".file-preview").getByRole("heading", { name: "Findings" })).toBeVisible();
  const open = page.locator(".file-preview").getByRole("link", { name: "Open" });
  await expect(page.getByRole("button", { name: "Show in Finder" })).toBeVisible();
  await expect(open).toHaveAttribute("href", "/api/workitems/demo/T-2-gate/files/notes/findings.md");
  await page.screenshot({ path: process.env.FILES_SHOT ?? join(tmpdir(), "files-tab.png") });
  const raw = await page.request.get(base.split("#")[0].replace(/\/$/, "") + "/api/workitems/demo/T-2-gate/files/notes/findings.md");
  expect(await raw.text()).toContain("the cache is stale");
  // Last: the tall frame scrolls the list under the tabs.
  await list.getByRole("button", { name: /drafts\.html/ }).click();
  await expect(page.locator(".file-preview iframe")).toHaveAttribute("sandbox", "allow-scripts");
  const frame = page.frameLocator(".file-preview iframe").locator("body");
  await expect(frame).toContainText("Draft → ä");
  await expect(frame).toContainText("scripted");
});

test("the Files tab keeps the whole list when a tall file is selected", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  await page.goto(`${base.split("#")[0]}#demo/T-3-approve/files`);
  const list = page.locator(".file-list");
  await expect(list.getByRole("button")).toHaveText([/long\.md/, /workitem\.md/]);
  await list.getByRole("button", { name: /long\.md/ }).click();
  await expect(page.locator(".file-preview").getByRole("heading", { name: "Long" })).toBeVisible();
  // A list squeezed to its borders is still "visible" to Playwright, but the preview then starts over it.
  const listBox = (await list.boundingBox())!;
  expect((await page.locator(".file-preview").boundingBox())!.y).toBeGreaterThanOrEqual(listBox.y + listBox.height);
});

test("the Learnings button shows and edits the learnings of the board on screen", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Brief waiting");
  await page.getByRole("button", { name: "Learnings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Learnings in demo · default" });
  await expect(dialog.getByRole("listitem")).toContainText("Never mock tmux in tests.");
  await expect(dialog.getByRole("link", { name: /pull\/42/ })).toHaveAttribute("target", "_blank");
  await expect(dialog.locator(".source-path code")).toContainText("learnings.md");
  await dialog.getByRole("button", { name: "Close" }).click();

  // Another board has its own file, empty until you add a rule.
  await page.getByRole("tablist", { name: "Boards" }).getByRole("tab", { name: /research/ }).click();
  await page.getByRole("button", { name: "Learnings", exact: true }).click();
  const research = page.getByRole("dialog", { name: "Learnings in demo · research" });
  await expect(research.locator(".source-path code")).toContainText("boards/research/learnings.md");
  await expect(research).toContainText("No learnings yet");
  await research.getByRole("button", { name: "Edit" }).click();
  const editor = research.getByRole("textbox", { name: "Learnings" });
  await expect(editor).toHaveValue("# Learnings\n\n");
  await editor.fill("# Learnings\n\n- Flag only real bugs.\n");
  await research.getByRole("button", { name: "Save" }).click();
  await expect(research.getByRole("listitem")).toHaveText("Flag only real bugs.");
  expect(readFileSync(join(ws, "boards/research/learnings.md"), "utf8")).toBe("# Learnings\n\n- Flag only real bugs.\n");
  await page.screenshot({ path: process.env.LEARNINGS_SHOT ?? join(tmpdir(), "learnings.png") });
});

test("pausing a column marks it until it is resumed, and only watched columns can pause", async ({ page }) => {
  await page.goto(base);
  const analyze = page.locator('.column[data-stage="analyze"]');
  await analyze.getByRole("button", { name: "Pause analyze" }).click();
  await expect(analyze.getByText("Paused", { exact: true })).toBeVisible();
  await page.reload();
  await expect(analyze.getByText("Paused", { exact: true })).toBeVisible();
  await analyze.getByRole("button", { name: "Resume analyze" }).click();
  await expect(analyze.getByText("Paused", { exact: true })).toHaveCount(0);
  await expect(page.locator('.column[data-stage="ready_for_development"]').getByRole("button", { name: /^Pause/ })).toHaveCount(0);
});

test("ticking a task in the brief keeps the brief scrolled", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Task list");
  await page.goto(`${base.split("#")[0]}#demo/T-5-tasks/brief`);
  const box = page.locator(".brief input[type=checkbox]").last();
  await box.scrollIntoViewIfNeeded();
  const brief = page.locator(".detail .brief");
  const top = await brief.evaluate((e) => e.scrollTop);
  expect(top).toBeGreaterThan(0);
  await box.click();
  await expect(box).toBeChecked();
  expect(await brief.evaluate((e) => e.scrollTop)).toBe(top);
});

test("the Costs tab opens on an item and says when nothing was recorded", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Merged with follow-ups");
  await page.goto(`${base.split("#")[0]}#demo/T-6-follow-ups/costs`);
  await expect(page.getByRole("tab", { name: /Costs/ })).toHaveAttribute("data-state", "active");
  await expect(page.getByText(/No recorded runs/)).toBeVisible();
});

test("open follow-ups show on the card and the detail chip opens the Follow-ups tab", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto(base);
  const card = page.locator(".card", { hasText: "Merged with follow-ups" });
  const chip = card.locator(".chip.follow-ups");
  await expect(chip).toHaveText("2 follow-ups");
  await expect(chip).toHaveAttribute("title", "• Deploy to prod\n• Remove the flag");

  await page.goto(`${base.split("#")[0]}#demo/T-6-follow-ups/info`);
  await page.locator(".detail .chip.follow-ups").click();
  await expect(page.getByRole("tab", { name: /Follow-ups/ })).toHaveAttribute("data-state", "active");
  await expect(page.getByText("Deploy to prod")).toBeVisible();
  await expect(page.getByText("Tell support")).toBeVisible();
});

test("planning sessions show in the sidebar and open in the side panel", async ({ page }) => {
  await page.goto(base);
  const bar = page.locator(".plans");
  await expect(bar.getByRole("button", { name: /Plans · 2 · 1 needs input/ })).toBeVisible();
  const live = bar.locator(".plan-card", { hasText: "Split the auth module" });
  await expect(live).toHaveAttribute("title", /Comparing a facade with a full split/);
  await expect(bar.locator(".plan-card.ended")).toContainText("Old idea");

  await live.click();
  await expect(page.locator(".detail").getByRole("heading", { level: 2, name: "Split the auth module", exact: true })).toBeVisible();
  await expect(page.locator(".detail .xterm-rows")).toContainText("planning-agent-ready");
  await page.getByRole("tab", { name: "Plan", exact: true }).click();
  await expect(page.locator(".detail .brief")).toContainText("Extract the token store");
  expect(page.url()).toContain("plan=demo%2Fabc123");
  await page.getByRole("tab", { name: /Workitems/ }).click();
  await page.locator(".detail").getByRole("button", { name: "Brief waiting" }).click();
  await expect(page).toHaveURL(/#demo\/T-2-gate/);
  await page.goBack();

  await bar.locator(".plan-card", { hasText: "Old idea" }).click();
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Plan", exact: true })).toHaveCount(0);

  await bar.getByRole("button", { name: /Plans ·/ }).click();
  await expect(bar.locator(".plan-card")).toHaveCount(0);
  await bar.getByRole("button", { name: /Plans ·/ }).click();
  await expect(bar.locator(".plan-card")).toHaveCount(2);
});

test("the item and plan panels resize with the mouse and remember it", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Brief waiting");
  await page.goto(`${base.split("#")[0]}#demo/T-2-gate`);
  const panel = page.locator(".detail");
  await expect(panel.getByRole("heading", { name: "Brief waiting" })).toBeVisible();
  // Let the slide-in settle, so the handle is where it stays.
  await panel.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
  const before = (await panel.boundingBox())!;
  const handle = panel.locator("[data-panel-handle]");
  const box = (await handle.boundingBox())!;

  // Drag the left edge to the left: the panel grows, and the integer width is stored.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const dragged = (await panel.boundingBox())!;
  expect(dragged.width).toBeGreaterThan(before.width + 100);
  const stored = await page.evaluate(() => localStorage.getItem("workload.panel.width"));
  expect(Number(stored)).toBe(Math.round(dragged.width));

  // The width survives a reload.
  await page.reload();
  await expect(page.locator(".detail").getByRole("heading", { name: "Brief waiting" })).toBeVisible();
  expect((await page.locator(".detail").boundingBox())!.width).toBeCloseTo(dragged.width, 0);

  // The plan panel reads the same width. (The item panel is still sliding out on this hash change.)
  await page.goto(`${base.split("#")[0]}#?plan=demo%2Fabc123`);
  const planPanel = page.getByRole("complementary", { name: "Plan" });
  await expect(planPanel.getByRole("heading", { level: 2, name: "Split the auth module", exact: true })).toBeVisible();
  expect((await planPanel.boundingBox())!.width).toBeCloseTo(dragged.width, 0);

  // Double-clicking the handle forgets the width and restores the responsive default.
  await planPanel.locator("[data-panel-handle]").dblclick();
  await expect.poll(async () => (await planPanel.boundingBox())!.width).toBeCloseTo(before.width, 0);
  expect(await page.evaluate(() => localStorage.getItem("workload.panel.width"))).toBeNull();
});

test("moving an item into a final stage shows a toast that opens it", async ({ page }) => {
  await page.goto(base);
  await page.getByRole("tablist", { name: "Boards" }).getByRole("tab", { name: /research/ }).click();
  await expect(page.locator(".column", { hasText: "idea" })).toContainText("Research item");
  execFileSync("python3", [resolve("../../skills/workitem-pipeline/bin/workitem-move"), join(ws, "T-4-research/workitem.md"), "findings"]);

  const toast = page.locator(".toast", { hasText: "Research item" });
  await expect(toast).toContainText("Done");
  if (process.env.TOAST_SHOTS) await page.screenshot({ path: join(process.env.TOAST_SHOTS, "done.png") });
  await toast.getByRole("button", { name: /Research item/ }).click();
  await expect(page).toHaveURL(/#demo\/T-4-research/);
  await expect(toast).toHaveCount(0);
});

test("a newly blocked item gets a toast that stays until it is dismissed", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  const file = join(ws, "T-3-approve/workitem.md");
  writeFileSync(file, readFileSync(file, "utf8").replace(/^agent_status: .*$/m, "agent_status: blocked: which flag?"));

  const toast = page.locator(".toast", { hasText: "Approve me" });
  await expect(toast).toContainText("Blocked: which flag?");
  await expect(toast.locator(".toast-countdown")).toHaveCount(0);
  if (process.env.TOAST_SHOTS) await page.screenshot({ path: join(process.env.TOAST_SHOTS, "blocked.png") });
  await page.waitForTimeout(7000);
  await expect(toast).toBeVisible();
  await toast.getByRole("button", { name: "Dismiss" }).click();
  await expect(toast).toHaveCount(0);
});

/** `document.hasFocus()` answers from `window.away`, and `window.closedNotes` lists the browser notifications the page closed. */
const stubFocus = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { away: boolean; closedNotes: string[] };
    w.away = false;
    w.closedNotes = [];
    document.hasFocus = () => !w.away;
    // A plain function: Playwright compiles class fields to helpers the page does not have.
    const stub = function (title: string) {
      return { close: () => w.closedNotes.push(title) };
    };
    window.Notification = Object.assign(stub, { permission: "granted" }) as unknown as typeof Notification;
  });
/** Leaves or returns to the page; without `event` as when focus sits in an iframe. */
const setAway = (page: Page, away: boolean, event = true) =>
  page.evaluate(
    ([away, event]) => {
      (window as unknown as { away: boolean }).away = away;
      if (event) window.dispatchEvent(new Event(away ? "blur" : "focus"));
    },
    [away, event],
  );

const setStatus = (dir: string, status: string) => {
  const file = join(ws, dir, "workitem.md");
  writeFileSync(file, readFileSync(file, "utf8").replace(/^agent_status: .*$/m, `agent_status: ${status}`));
};

test("opening a blocked item drops its toast and marks its inbox row read", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  setStatus("T-3-approve", "blocked: which region?");
  const toast = page.locator(".toast", { hasText: "Approve me" });
  const bell = page.locator(".notification-bell");
  await expect(toast).toContainText("Blocked: which region?");
  await expect(bell).toHaveAttribute("aria-label", "Notifications, 1 unread");

  await page.locator(".board").getByText("Approve me").click();
  await expect(toast).toHaveCount(0);
  await expect(bell).toHaveAttribute("aria-label", "Notifications");
  await bell.click();
  await expect(page.locator(".notification-inbox .notification", { hasText: "which region?" })).toHaveCount(1);
  setStatus("T-3-approve", "ok");
});

test("returning to the page with a blocked item open drops its toast and closes its browser notification", async ({ page }) => {
  await stubFocus(page);
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  await page.goto(`${base.split("#")[0]}#demo/T-3-approve`);
  await expect(page.locator(".detail")).toContainText("Approve me");
  await setAway(page, true);
  setStatus("T-3-approve", "blocked: which zone?");
  const toast = page.locator(".toast", { hasText: "Approve me" });
  const bell = page.locator(".notification-bell");
  await expect(toast).toContainText("Blocked: which zone?");
  await expect(bell).toHaveAttribute("aria-label", "Notifications, 1 unread");

  await setAway(page, false);
  await expect(toast).toHaveCount(0);
  await expect(bell).toHaveAttribute("aria-label", "Notifications");
  expect(await page.evaluate(() => (window as unknown as { closedNotes: string[] }).closedNotes.length)).toBe(1);
  setStatus("T-3-approve", "ok");
});

test("focus that leaves and returns without an event still counts", async ({ page }) => {
  await stubFocus(page);
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  await page.goto(`${base.split("#")[0]}#demo/T-3-approve`);
  await expect(page.locator(".detail")).toContainText("Approve me");
  await setAway(page, true, false);
  setStatus("T-3-approve", "blocked: which cluster?");
  const toast = page.locator(".toast", { hasText: "Approve me" });
  const bell = page.locator(".notification-bell");
  await expect(toast).toContainText("Blocked: which cluster?");
  await expect(bell).toHaveAttribute("aria-label", "Notifications, 1 unread");

  await setAway(page, false, false);
  await expect(toast).toHaveCount(0);
  await expect(bell).toHaveAttribute("aria-label", "Notifications");
  setStatus("T-3-approve", "ok");
});

test("returning by a press on the toast keeps it still until the press ends", async ({ page }) => {
  await stubFocus(page);
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  await page.goto(`${base.split("#")[0]}#demo/T-3-approve`);
  await expect(page.locator(".detail")).toContainText("Approve me");
  await setAway(page, true);
  setStatus("T-3-approve", "blocked: which account?");
  const toast = page.locator(".toast", { hasText: "Approve me" });
  await expect(toast).toContainText("Blocked: which account?");

  await toast.getByRole("button", { name: "Dismiss" }).hover();
  await setAway(page, false);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await expect(page.locator(".toast-wrap.leaving")).toHaveCount(0);
  await expect(toast).toBeVisible();
  await page.mouse.up();
  await expect(toast).toHaveCount(0);
  await expect(page.locator(".detail")).toContainText("Approve me");
  setStatus("T-3-approve", "ok");
});

test("returning by a click that opens another item still drops the viewed item's toast", async ({ page }) => {
  await stubFocus(page);
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  await page.goto(`${base.split("#")[0]}#demo/T-3-approve`);
  await expect(page.locator(".detail")).toContainText("Approve me");
  await setAway(page, true);
  setStatus("T-3-approve", "blocked: which bucket?");
  const toast = page.locator(".toast", { hasText: "Approve me" });
  await expect(toast).toContainText("Blocked: which bucket?");

  await page.locator(".board").getByText("Demo blocked item").hover();
  await page.mouse.down();
  await setAway(page, false);
  await expect(page.locator(".notification-bell")).toHaveAttribute("aria-label", "Notifications");
  await page.mouse.up();
  await expect(page.locator(".detail")).toContainText("Demo blocked item");
  await expect(toast).toHaveCount(0);
  setStatus("T-3-approve", "ok");
});

test("a press whose release never arrives does not keep a viewed item's toast", async ({ page }) => {
  await stubFocus(page);
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Approve me");
  await page.goto(`${base.split("#")[0]}#demo/T-3-approve`);
  await expect(page.locator(".detail")).toContainText("Approve me");
  await setAway(page, true);
  setStatus("T-3-approve", "blocked: which queue?");
  const toast = page.locator(".toast", { hasText: "Approve me" });
  await expect(toast).toContainText("Blocked: which queue?");

  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerdown", { button: 2, buttons: 2 })));
  await setAway(page, false);
  await expect(toast).toHaveCount(0);

  await setAway(page, true);
  setStatus("T-3-approve", "blocked: which topic?");
  await expect(toast).toContainText("Blocked: which topic?");
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerdown", { button: 0, buttons: 1 })));
  await setAway(page, false);
  await page.waitForTimeout(600);
  await expect(toast).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointermove", { buttons: 0 })));
  await expect(toast).toHaveCount(0);
  setStatus("T-3-approve", "ok");
});

test("toasts stay clear of the open detail panel", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Task list");
  await page.goto(`${base.split("#")[0]}#demo/T-5-tasks/info`);
  const panel = page.locator(".detail");
  await expect(panel).toContainText("Task list");
  const file = join(ws, "T-6-follow-ups/workitem.md");
  writeFileSync(file, readFileSync(file, "utf8").replace(/^agent_status: .*$/m, "agent_status: blocked: deploy now?"));

  const toast = page.locator(".toast", { hasText: "Merged with follow-ups" });
  await expect(toast).toContainText("Blocked: deploy now?");
  // Let the slide-in finish, so the box is where the toast rests.
  await page.waitForTimeout(700);
  const a = (await toast.boundingBox())!;
  const b = (await panel.boundingBox())!;
  const overlaps = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect(overlaps).toBe(false);
});

test("a create session is a toast: spinner, amber while waiting, then a link to what it created", async ({ page }) => {
  const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, ...args]);
  tmux("new-session", "-d", "-s", "wi-new-e2e", "sleep 600", ";", "set-option", "@workitem_workspace", ws);
  await page.goto(base);
  const toast = page.locator(".toast", { hasText: "Creating workitem…" });
  await expect(toast.locator(".toast-spinner")).toBeVisible();
  await expect(toast.getByRole("link", { name: "Open terminal ↗" })).toHaveAttribute("href", /wi-new-e2e/);
  await expect(toast.getByRole("button", { name: "Dismiss" })).toHaveCount(0);

  tmux("set-option", "-t", "=wi-new-e2e:", "@workitem_waiting", "1");
  await expect(page.locator(".toast.tone-wait")).toContainText("Needs your answer");

  // The inbox gets one row for it, linking to its terminal.
  const bell = page.locator(".notification-bell");
  await expect(bell).toHaveAttribute("aria-label", "Notifications, 1 unread");
  await bell.click();
  const row = page.locator(".notification-inbox .notification");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Needs your answer");
  await expect(row).toHaveAttribute("href", /wi-new-e2e/);
  await page.keyboard.press("Escape");
  // A reload while it still waits adds no row, also after the one-minute dedupe.
  await page.evaluate(() => {
    const entries = JSON.parse(localStorage.getItem("workload.inbox")!);
    localStorage.setItem("workload.inbox", JSON.stringify(entries.map((e: { at: number }) => ({ ...e, at: e.at - 3_600_000 }))));
  });
  await page.reload();
  await expect(page.locator(".toast.tone-wait")).toContainText("Needs your answer");
  await page.waitForTimeout(2500);
  await expect(bell).toHaveAttribute("aria-label", "Notifications");
  await bell.click();
  await expect(row).toHaveCount(1);
  await page.keyboard.press("Escape");

  mkdirSync(join(ws, "T-9-made"), { recursive: true });
  writeFileSync(join(ws, "T-9-made/workitem.md"), "---\ntitle: Made by the toast test\ntype: feature\nstage: analyze\nboard: default\nagent_status: ok\nissue: T-9\ncreated_by: wi-new-e2e\n---\n\n# Made\n");
  tmux("kill-session", "-t", "=wi-new-e2e");
  const created = page.locator(".toast.tone-good", { hasText: "Created: Made by the toast test" });
  await created.getByRole("button", { name: "Created: Made by the toast test" }).click();
  await expect(page).toHaveURL(/#demo\/T-9-made/);
  await expect(created).toHaveCount(0);
});

test("without localStorage the inbox keeps its rows in memory", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new Error("no storage");
    };
    Storage.prototype.setItem = () => {
      throw new Error("no storage");
    };
  });
  const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, ...args]);
  const names = ["wi-new-e2e-nostore-a", "wi-new-e2e-nostore-b"];
  for (const name of names) {
    tmux("new-session", "-d", "-s", name, "sleep 600");
    tmux("set-option", "-t", `=${name}:`, "@workitem_workspace", ws);
  }
  try {
    await page.goto(base);
    await expect(page.locator(".toast", { hasText: "Creating workitem…" })).toHaveCount(2);
    // Each new row adds to the ones before, and opening the inbox marks them read without emptying it.
    const bell = page.locator(".notification-bell");
    tmux("set-option", "-t", `=${names[0]}:`, "@workitem_waiting", "1");
    await expect(bell).toHaveAttribute("aria-label", "Notifications, 1 unread");
    tmux("set-option", "-t", `=${names[1]}:`, "@workitem_waiting", "1");
    await expect(bell).toHaveAttribute("aria-label", "Notifications, 2 unread");
    await bell.click();
    await expect(page.locator(".notification-inbox .notification")).toHaveCount(2);
    await expect(bell).toHaveAttribute("aria-label", "Notifications");
    await expect(page.locator(".notification-inbox .notification")).toHaveCount(2);
  } finally {
    for (const name of names) tmux("kill-session", "-t", `=${name}`);
  }
});

test("a chat session shows the conversation, takes messages, answers permissions and stops", async ({ page }) => {
  const dir = join(ws, "T-10-chat");
  const chat = join(dir, ".chat");
  mkdirSync(chat, { recursive: true });
  writeFileSync(join(dir, "workitem.md"), "---\ntitle: Chat item\ntype: feature\nstage: in_development\nboard: default\napproved: true\nagent_status: working\nissue: T-10\n---\n\n# Chat\n");
  const line = (event: unknown) => JSON.stringify(event);
  const input = join(chat, "c1.in.jsonl");
  const output = join(chat, "c1.out.jsonl");
  writeFileSync(input, "");
  writeFileSync(
    output,
    [
      line({ type: "user", message: { role: "user", content: "start" } }),
      line({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Hello **there**" }, { type: "tool_use", id: "t1", name: "Bash", input: { command: "echo hi" } }] } }),
      line({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "hi" }] } }),
      line({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "q1", name: "AskUserQuestion", input: { questions: [{ question: "Which color?", header: "Color", multiSelect: false, options: [{ label: "Red", description: "warm" }, { label: "Blue" }] }] } }] } }),
      line({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "q1", is_error: true, content: "<tool_use_error>Error calling tool (AskUserQuestion): The operation timed out.</tool_use_error>" }] } }),
      line({ type: "result", subtype: "success" }),
    ].join("\n") + "\n",
  );
  // The stub agent answers every line of the input with a reply that never ends the turn.
  const stub = join(dir, "stub.sh");
  writeFileSync(
    stub,
    `tail -n 0 -f '${input}' | while IFS= read -r l; do printf '%s\\n' "$l" >> '${output}'; printf '%s\\n' '${line({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Stub reply" }] } })}' >> '${output}'; done\n`,
  );
  execFileSync("tmux", ["-L", socket, "new-session", "-d", "-s", "wi-T-10-chat", "sh", stub, ";", "set-option", "@workitem_workspace", ws, ";", "set-option", "@workitem_chat", "c1"]);

  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Demo blocked item");
  await page.goto(`${base.split("#")[0]}#demo/T-10-chat/agent`);
  const panel = page.getByTestId("chat");
  await expect(panel).toBeVisible();
  // The input has focus when the tab opens.
  const box = panel.getByRole("textbox", { name: "Message" });
  await expect(box).toBeFocused();
  await expect(panel.getByText("Hello")).toBeVisible();
  await expect(panel.locator("strong", { hasText: "there" })).toBeVisible();
  await expect(page.locator(".detail .xterm")).toHaveCount(0);
  const card = panel.locator("details", { hasText: "echo hi" });
  await expect(card).toContainText("done");
  await card.locator("summary").click();
  await expect(card.locator("pre").last()).toHaveText("hi");

  // A question that timed out still shows its options, until the human writes again.
  const question = panel.getByTestId("question-card");
  await expect(question).toContainText("timed out");
  await expect(question.getByRole("button", { name: /Red/ })).toContainText("warm");
  await expect(question.getByRole("button", { name: "Answer" })).toBeDisabled();
  await question.getByRole("button", { name: /Blue/ }).click();
  await expect(question.getByRole("button", { name: "Answer" })).toBeEnabled();

  // An unsent draft survives switching tabs and items.
  await box.fill("draft");
  await page.getByRole("tab", { name: "Brief" }).click();
  await page.getByRole("tab", { name: "Agent" }).click();
  await expect(box).toHaveValue("draft");
  await page.goto(`${base.split("#")[0]}#demo/T-1-demo/brief`);
  await expect(page.locator(".detail")).toContainText("Demo");
  await page.goto(`${base.split("#")[0]}#demo/T-10-chat/agent`);
  await expect(box).toHaveValue("draft");
  await expect(box).toBeFocused();

  // Enter sends, Shift+Enter writes a new line; the turn then runs, so Stop shows.
  await box.fill("first");
  await box.press("Shift+Enter");
  await box.pressSequentially("second");
  await box.press("Enter");
  await expect(box).toHaveValue("");
  await expect(panel.getByText("Stub reply")).toBeVisible();
  await expect(question).toHaveCount(0);
  await panel.locator("summary", { hasText: "AskUserQuestion" }).click();
  await expect(panel.locator("details", { hasText: "AskUserQuestion" })).toContainText("Blue");
  await expect(panel.getByRole("button", { name: "Stop" })).toBeVisible();
  expect(readFileSync(input, "utf8")).toContain("first\\nsecond");

  // A permission request waits as a card; Allow answers the open call.
  const asked = page.request.post(`${base.split("#")[0]}api/mcp/demo/T-10-chat?chat=true`, {
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "permission", arguments: { tool_name: "Bash", input: { command: "rm -rf build" }, tool_use_id: "t2" } } },
  });
  const request = panel.getByTestId("permission-card");
  await expect(request).toContainText("rm -rf build");
  await request.getByRole("button", { name: "Allow" }).click();
  expect(JSON.stringify(await (await asked).json())).toContain("allow");
  await expect(request).toHaveCount(0);

  // Stop writes an interrupt request to the input.
  await panel.getByRole("button", { name: "Stop" }).click();
  await expect.poll(() => readFileSync(input, "utf8")).toContain('"subtype":"interrupt"');
});

test("a message typed while a turn runs is queued and sent when the turn ends", async ({ page }) => {
  const dir = join(ws, "T-11-queue");
  const chat = join(dir, ".chat");
  mkdirSync(chat, { recursive: true });
  writeFileSync(join(dir, "workitem.md"), "---\ntitle: Queue item\ntype: feature\nstage: in_development\nboard: default\napproved: true\nagent_status: working\nissue: T-11\n---\n\n# Queue\n");
  const input = join(chat, "c2.in.jsonl");
  const output = join(chat, "c2.out.jsonl");
  writeFileSync(input, "");
  // The first turn is still running: the prompt was echoed and no result followed.
  writeFileSync(output, JSON.stringify({ type: "user", message: { role: "user", content: "start" } }) + "\n");
  execFileSync("tmux", ["-L", socket, "new-session", "-d", "-s", "wi-T-11-queue", "sleep", "600", ";", "set-option", "@workitem_workspace", ws, ";", "set-option", "@workitem_chat", "c2"]);

  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Demo blocked item");
  await page.goto(`${base.split("#")[0]}#demo/T-11-queue/agent`);
  const panel = page.getByTestId("chat");
  const box = panel.getByRole("textbox", { name: "Message" });
  await expect(panel.getByRole("button", { name: "Stop" })).toBeVisible();
  await box.fill("one more thing");
  await box.press("Enter");
  await expect(box).toHaveValue("");
  const queued = panel.getByTestId("queued-message");
  await expect(queued).toContainText("Queued");
  await expect(queued).toContainText("one more thing");
  expect(readFileSync(input, "utf8")).toBe("");

  // A second Enter while one is queued changes nothing; Remove puts the text back into the input.
  await box.fill("another");
  await box.press("Enter");
  await expect(box).toHaveValue("another");
  await box.fill("");
  await queued.getByRole("button", { name: "Remove" }).click();
  await expect(queued).toHaveCount(0);
  await expect(box).toHaveValue("one more thing");
  await box.press("Enter");
  await expect(queued).toContainText("one more thing");

  // Reopened without a tab in the URL, at a gate: the chat stays open, because only an open chat sends the message.
  const file = join(dir, "workitem.md");
  await page.evaluate(() => (location.hash = "#demo/T-3-approve"));
  await expect(panel).toHaveCount(0);
  writeFileSync(file, readFileSync(file, "utf8").replace("stage: in_development", "stage: ready_for_development"));
  await page.evaluate(() => (location.hash = "#demo/T-11-queue"));
  await expect(page.locator(".detail").getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await expect(queued).toContainText("one more thing");

  // The turn's result releases it.
  appendFileSync(output, JSON.stringify({ type: "result", subtype: "success" }) + "\n");
  await expect.poll(() => readFileSync(input, "utf8")).toContain("one more thing");
  await expect(queued).toHaveCount(0);
});

test("options picked in a question card keep the Agent tab when the item reaches the gate", async ({ page }) => {
  const dir = join(ws, "T-12-picks");
  const chat = join(dir, ".chat");
  const file = join(dir, "workitem.md");
  mkdirSync(chat, { recursive: true });
  const content = "---\ntitle: Picks item\ntype: feature\nstage: analyze\nboard: default\napproved: true\nagent_status: working\nissue: T-12\n---\n\n# Picks\n";
  writeFileSync(file, content);
  writeFileSync(join(chat, "c3.in.jsonl"), "");
  const ask = { questions: [{ question: "Which color?", header: "Color", multiSelect: false, options: [{ label: "Blue" }, { label: "Red" }] }] };
  writeFileSync(
    join(chat, "c3.out.jsonl"),
    [
      { type: "user", message: { role: "user", content: "start" } },
      { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "q1", name: "AskUserQuestion", input: ask }] } },
      { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "q1", is_error: true, content: "timed out" }] } },
      { type: "result", subtype: "success" },
    ]
      .map((line) => JSON.stringify(line) + "\n")
      .join(""),
  );
  execFileSync("tmux", ["-L", socket, "new-session", "-d", "-s", "wi-T-12-picks", "sleep", "600", ";", "set-option", "@workitem_workspace", ws, ";", "set-option", "@workitem_chat", "c3"]);

  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Picks item");
  await page.goto(`${base.split("#")[0]}#demo/T-12-picks`);
  const blue = page.getByTestId("question-card").getByRole("button", { name: "Blue" });
  await blue.click();
  writeFileSync(file, content.replace("stage: analyze", "stage: ready_for_development"));
  await expect(page.locator(".detail").getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await expect(blue).toHaveAttribute("aria-pressed", "true");
});

test("the detail panel's header rows stay on one line and scroll sideways when narrow", async ({ page }) => {
  const board = join(ws, "boards/research.json");
  const original = readFileSync(board, "utf8");
  const config = JSON.parse(original);
  config.stages[0].actions = ["Sync branch", "Sync + auto-merge", "Request another review"].map((label) => ({ label, script: "pr-merge" }));
  writeFileSync(board, JSON.stringify(config));
  await page.setViewportSize({ width: 375, height: 800 });
  // Its own item: earlier tests move the seeded ones on.
  mkdirSync(join(ws, "T-12-narrow"), { recursive: true });
  writeFileSync(
    join(ws, "T-12-narrow/workitem.md"),
    "---\ntitle: Narrow panel\ntype: feature\nstage: idea\nboard: research\nagent_status: ok\nissue: T-12\npr: https://github.com/demo/repo/pull/44\npr_state: open\n---\n\n# Narrow\n",
  );
  await page.goto(base);
  await expect(page.locator(".board")).toContainText("Demo blocked item");
  await page.goto(`${base.split("#")[0]}#demo/T-12-narrow/costs`);
  const detail = page.locator(".detail");
  await expect(detail.getByRole("button", { name: "Request another review" })).toBeVisible();

  const rows = {
    badges: detail.locator('[data-slot="badge"]').first().locator(".."),
    actions: detail.getByRole("button", { name: "Sync branch" }).locator(".."),
    tabs: detail.getByRole("tablist"),
  };
  for (const [name, row] of Object.entries(rows)) {
    const size = await row.evaluate((el) => ({
      lines: new Set([...el.children].map((child) => Math.round(child.getBoundingClientRect().top + child.getBoundingClientRect().height / 2))).size,
      scrollsDown: el.scrollHeight > el.clientHeight,
      scrollsSideways: el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX === "auto",
      wide: el.getBoundingClientRect().width > window.innerWidth,
    }));
    expect(size, name).toMatchObject({ lines: 1, scrollsDown: false, wide: false });
    if (name !== "badges") expect(size.scrollsSideways, name).toBe(true);
  }
  // The tab the URL named is scrolled into the visible part of its row.
  await expect(detail.getByRole("tab", { name: "Costs" })).toBeInViewport({ ratio: 1 });
  // No row widens the panel.
  expect(await detail.evaluate((el) => [el, ...el.querySelectorAll(":scope > div")].every((box) => box.scrollWidth <= box.clientWidth))).toBe(true);
  writeFileSync(board, original);
});
