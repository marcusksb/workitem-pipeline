# Workitem pipeline: spec

How the system works today. The history and rationale are in [`decisions.md`](decisions.md); "(n)" below names a decision there. A behaviour change appends a decision to that log and updates this file to match.

## Parts

- **Pipeline** (`skills/`): the handler skills and `skills/workitem-pipeline/` (board template `pipeline.json`, `bin/`, `watch/`, `hooks.json`, agent glue in `agents/`).
- **Workload** (`ui/`): Rust backend (axum) with the React frontend embedded. It runs the dispatcher and watchers, launches agent sessions in tmux and serves a browser terminal.

The workitem files are the source of truth; tmux only tells whether a session is alive.

## Files

The root is `~/.workitems-pipeline/` (`WORKITEM_UI_HOME`). It holds `config.toml` (token, port, default `agent`, `[prices."<model id prefix>"]` overrides of the bundled model prices with `input`, `output`, `cache_write_5m`, `cache_write_1h`, `cache_read` in USD per million tokens (95); mode 0600), `paused.json`, `watch.json`, `mcp/` and `workspaces/<name>/`. Every folder in `workspaces/` named `[A-Za-z0-9_-]+` is a workspace (44). A workspace is personal (not in git; repo paths are absolute) and holds:

- `<dir>/workitem.md`: one item per folder, flat. The folder may hold other files (shown in the Files tab) `questions.json` (61) and `runs.jsonl` (95): one JSON line per Claude item session, written at launch with `session_id`, `started` (Unix seconds), `stage`, `model`, `cwd`, and once the session is over the `usage` (tokens per model) and `ended` read from its transcript. It goes with the item.
- `boards/<board>.json`, plus `boards/<board>/{skills/,watch/,learnings.md}`.
- `skills/`, `watch/`: workspace-level overrides.
- `plans/<id>.md`: planning session records.
- `workspace.toml` (optional): `agent`, `issue_tracker`, `session_ui`, `github_account`, `bkt_context`, `[[watch]]`. An invalid file keeps its last valid version and shows an error in the header.

Handler skills and watch scripts resolve board first, then workspace, then bundled (`locate.rs`), so the UI's stage view shows the file that runs. Handler names are slugs (`[a-z0-9-]+`) resolved to `<name>/SKILL.md`.

## Boards

A board file is JSON. Top-level keys:

- `repo`: absolute path (`~/` expanded) to an existing directory. Left out only for a board whose items change no code (54): no worktrees, no PRs, sessions start in the item folder.
- `entry`: the stage new items start in. `stages`: ordered array, the column order.
- `brief_sections`: the `## Review brief` subsections that `brief: complete` requires.
- Optional: `label` (tab title), `order` (sort fields, 42), `watch` (board watchers), `issue_project` (64), `reviewers` (`org/team` added when a PR is marked ready, 70).

Stage keys: `name`, `label`, one of `handler` (skill name) or `prompt` (inline string) or neither, `auto`, `next` (first entry is the default forward move), `on_enter` (frontmatter values set on entry), `require`, `gate: {label, approve_to, reject_to}`, `on_merge` (on the PR stage: where a merged PR goes), `limit`, `once`, `when`, `model` (60), `learnings`, `writes_code` (104), `order`, `watch`, `issue_state` (72), `actions` (86), `pr_status` (older files).

`writes_code: true` marks a non-development stage whose handler changes code in the item's worktree (or the repo, for an item without one): its prompt names both and says so instead of "Do not change code". It changes only that line (no resume text, no learnings: that is `learnings`). A board without a repo, or a development stage, with it is invalid.

The backend and `workitem-move` know no stage names; roles are keys (16). The API puts `gate`, `pr_watch`, `develops` and `actions` on each item. An invalid file is rejected whole: the last valid version stays in use (`AppState::pipeline`) and the board shows the error (20). A stage whose handler, fixer skills, watch scripts or action skills and scripts do not resolve is flagged on its column header and in the board's problems panel, with the same messages as the stage dialog (`problems` on each board in `pipelines` of `/api/state`, 84). The panel's *Fix with agent* starts a fix session (85). There is no default board and no fallback to the bundled file; *Add board* copies `pipeline.json` with `repo` set and fills in the `issue_state` defaults of the workspace's tracker. The board settings dialog edits `label`, `entry`, `order`, `issue_project`, `reviewers` (73); the stage dialog edits `model` and `require.issue` (76; a successful save closes it, 91) and shows its actions read-only (89); everything else is a file edit. Deleting a board removes its items first (77).

The bundled board: `analyze` (auto, `workitem-analyze`) → `ready_for_development` (gate, requires `issue: linked` and `brief: complete`) → `in_development` (auto, `workitem-start`, requires `approved: true`) → `in_review` (PR stage, `pr-review` watcher, `on_merge: done`, actions *Rebase onto base* and *Merge PR*) → `done` (`age-out --in-stage 7d --merged --delete` watcher, every hour: removes items a week after they got there, 98).

A stage's `actions: [{label, skill | script, when, confirm, args, model}]` are buttons in the detail panel for its items whose frontmatter has every `when` value (raw values, as `run-items` compares). The label is the id, unique within the stage; exactly one of `skill` and `script`; `args` only with a `script`, `model` only with a `skill` (same value rule as a stage's `model`). `POST .../action/{id}` checks stage and `when` again (409 otherwise). A `skill` starts the item's `wi-<dir>` session with that skill, like `/run`, on the action's `model` when it has one, else the stage's (93). A `script` is resolved in `actions/` folders (board, workspace, bundled) and runs once like a column watcher of the stage, with the one item as a JSON object on stdin and a 20 min limit; a failure is a 409 carrying its stderr. Then `pr-status` and the stage's watchers run on the next pass. The bundled `actions/pr merge|rebase` runs `workitem-pr` on the item; the bundled board's Merge needs `pr_state: open` and `pr_merge: mergeable` (the host would merge it now: GitHub's branch rules are met; on Bitbucket, no conflict); Rebase needs `pr_state: open`. Boards made before this have neither until they are added (86).

## Workitems

Flat `key: value` frontmatter, then the body (`## Description`, `## Review brief`, `## Follow-ups` last). Keys:

- `title`, `type` (commitizen type or `analysis`), `source`, `created`, `created_by`, `worktree_needed`, `pr_mode`.
- `board`: required. `stage`: the source of truth, changed only by `workitem-move`. `stage_entered_at`: when the item entered its stage (UTC, `YYYY-MM-DDTHH:MM:SSZ`), written by `workitem-move` on every move (98).
- `approved`, `approved_at`; `analyze_mode` (`validate`, `root_cause`, `clarify`; set by `workitem-analyze` when missing).
- `agent_status`: `working`, `waiting: <what>` (idle on purpose, e.g. CI), `ok`, `blocked: <reason>`. How agents and humans signal each other.
- `session`, `handler_attempts`, `handler_progress`, `handler_handovers` (the last three dropped on every stage change).
- `issue` (`<ref> (<url>)` or `none`), `issue_status`, `issue_status_category` (from the `issue-status` watcher).
- `pr` (URL), and the `pr_*` facts written by `pr-status` (40).
- `parent`, `depends_on: <dir>, ...` (items of the same workspace, any board), `answers_children` (61).

Open follow-ups are unticked `- [ ]` lines under `## Follow-ups`. Agents only append there and never work on them (P11). Any item session (not a create session) also appends one when the human attached to it asks, by a line in the item session protocol, and works on one only when that human asks (96).

## workitem-move

`bin/workitem-move <path to workitem.md> <stage>` is the only way to change `stage:`; `--board <name>` is the only way to change `board:` (lands on that board's `entry`, refused while the item has a live session). It takes a path only; nothing finds items through the current directory (50). On a move it checks that the target is in the current stage's `next` (an item whose stage is not on its board can only move to `entry`), the target's `limit`, and its `require`: `issue: linked`, `brief: complete`, `depends_on: merged` (every dependency has `pr_state: merged` or sits in its board's `on_merge` stage; a missing folder counts as merged), `children: merged` (same over items whose `parent:` is this one; refuses an item with none), any other key compares a frontmatter value. Then it applies `on_enter`, drops `handler_attempts`, `handler_progress` and `handler_handovers`, sets `agent_status: ok` and `stage_entered_at` (98), and runs `workitem-issue set-state` with the stage's `issue_state` (best effort: a failure warns and the move stands).

## Issue trackers

`issue_tracker = "jira" | "github"` per workspace (default `jira`). Skills and `workitem-move` reach the tracker only through `bin/workitem-issue` (module `bin/workitem_tracker.py`): `parse`, `link`, `read`, `search`, `create`, `comment`, `set-state`, `pr-line` (66). GitHub refs are `owner/repo#123`; folders are `<repo>-<n>-<slug>`. A bare `#123` uses the board's `issue_project`. GitHub states are only `assigned` and `closed`; the PR body's `Closes owner/repo#123` closes it on merge. Jira uses jira-cli's credentials, global (69). In a `depends_on` chain only the last item moves the shared issue.

`github_account` per workspace: every session, watcher and backend `gh` call gets `GH_TOKEN` from `gh auth token --user <login>`. If that fails the workspace starts nothing and shows an alert; it never falls back to another account (68).

PR hosts: everything that touches a PR goes through `bin/workitem_pr.py` (83): the watchers import it, skills and the backend run its CLI `bin/workitem-pr <verb> <workitem>` (`conversation [--json]`, `checks`, `failed-log`, `base`, `state`, `comment`, `reply <id>`, `ready`, `add-reviewer`, `merge`, `rebase`). Its one link parser picks the provider from the `pr:` host (82): `bitbucket.org/<workspace>/<slug>/pull-requests/<id>` is Bitbucket Cloud, `<owner>/<repo>/pull/<n>` on any other host GitHub; host case, port, query, fragment and suffixes are ignored. GitHub goes through `gh` with the workspace's token; Bitbucket through the `bkt` CLI, whose credentials `bkt_context` in `workspace.toml` selects (or `WORKITEM_BKT_CONTEXT`) — a changed context is probed when it is saved (`bkt context list` names it, then `bkt api /user` succeeds), fail-closed like the account. Both answer in GitHub's vocabulary. Cloud has no changes-requested verdict, so `pr_approval` is only approved | none, and every build status counts as required. Merge is a squash merge; a GitHub rebase is `gh pr update-branch --rebase`, a Bitbucket one runs locally in a temporary detached worktree of the board repo (fetch base, rebase, `git push --force-with-lease`, abort and clean up on failure), never in the board repo's own checkout. Bitbucket Issues are out of scope: `issue_tracker` stays `jira | github`.

## Sessions

Agents run interactively in tmux; with `session_ui = "chat"` item and planning sessions of a Claude workspace run headless instead (below). The session is the lock: an item has at most one, `wi-<dir>`. Names are global; each session is tagged `@workitem_workspace` when created. Kinds:

- **Item sessions** (`wi-<dir>`): stage handlers, PR fixers, Start session, Discuss brief. They start in the item's worktree (`<workspace>/.worktrees/<repo>-<dir>`, decision 80) when git has one, else in the repo (in the item folder on a board without repo), with `--add-dir` for the workspace (and the repo in a worktree). Env: `WORKITEM`, `WORKITEM_FILE`, `WORKITEM_WORKSPACE`, `WORKITEM_REPO`, and `WORKITEM_WORKTREE` on a board with a repo. A launcher var a session does not set is unset in it, never inherited from the tmux server (83). A stage's `model` becomes `--model`; the `model` of the action that starts the session overrides it for that session only (93).
  A Claude item session is started with `--session-id <uuid>`, tagged `@workitem_run <uuid>` by the tmux call that creates it, then recorded in `runs.jsonl` (95); other agent kinds are not recorded. A run is live while its session carries its id and its pane is alive.
  *Resume last session* (terminal tab, next to *Start agent session*) continues the newest run's conversation (100): shown, and accepted by `POST .../resume`, only without a session, when that run is over and ran in the item's current stage; the request names the run the panel offered (`session_id`) and is refused (409) when a newer one has run since, after which the panel offers that one. It starts `wi-<dir>` as `claude --resume <id> --model <run's model>` with no prompt, in the run's recorded folder, and reopens that run's line (totals dropped, live again) instead of adding one. Refused (409) when the folder or Claude's transcript is gone.
- **Create sessions** (`wi-new-<id>`): run `workitem-create` in the workspace folder with every board's repo added. Shown as toasts (75); items they write carry `created_by:`. A dead one is not reaped (its pane keeps the crash output); × on its *Ended* toast kills it (`DELETE /api/sessions/{workspace}/{name}`).
- **Board fix sessions** (`wi-new-fix-<id>`, 85): *Fix with agent* on a board's problems panel (`POST /api/workspaces/{workspace}/boards/{board}/fix`, 409 without problems). Started and shown like create sessions (`purpose: fix` in `sessions` of `/api/state`); the prompt lists the board's current problems and the agent kills its session when done.
- **Planning sessions** (`wi-plan-<id>`): a conversation with no item, in the workspace folder. The record `plans/<id>.md` (written only through `bin/workitem-plan-note`) is the source of truth; `bin/workitem-plan-guard` refuses edits outside the workspace folder and in its `.worktrees/`. `## Plan` is the record's last section and runs to the end, so a plan may hold `## ` headings (97). Resume continues the recorded agent session (36, 49).

**Chat sessions** (106): `session_ui = "terminal" | "chat"` in `workspace.toml` (default `terminal`; `PUT /api/workspaces/{name}` with `session_ui`; in `workspaces` of `/api/state`). `chat` is refused while the workspace's effective agent is not Claude, and a session of another kind starts in the terminal anyway. It applies to sessions started afterwards, to item and planning sessions only (create and board-fix sessions stay terminal), and a resume stays headless; a chat resume sets the item `blocked: waiting for input` (a plan record `waiting`), not `working`, since no turn runs until the human writes. The session is the same tmux session, name, lock, `@workitem_run` tag and `runs.jsonl` line, but runs `claude -p --input-format stream-json --output-format stream-json --verbose --replay-user-messages` through `launch::LAUNCH_CHAT`: a `tail -n +1 -f` of the input file feeds its stdin through a FIFO, its stdout is appended to the output file, and the script kills `tail` when Claude returns, so the pane dies with the agent and the dispatcher reaps it as usual. The conversation is `<id>.in.jsonl` and `<id>.out.jsonl` (`<id>` the conversation id, also in the session's `@workitem_chat` option) in `<item>/chat/` or `plans/<plan id>.chat/`. The prompt is the first line of the input, as a stream-json user message, not an argument; the input is emptied at each start, the output is appended, and holds the whole conversation (user messages are echoed). The session's `--settings` has a `Stop` hook, `workitem-notify --turn-end`: the end of a turn is the wait for input, with the rules of a notification that is no prompt (`working` → `blocked: waiting for input`; `waiting:` left alone; a plan record `working` → `waiting`). A message to an item in `blocked: waiting for input` sets it `working` again, and the dispatcher reaps a dead chat session in that status like a crashed one, since it can never get the input. A permission prompt is denied headless, so only what the settings allow (the item's `mcp__workitem` tools; a plan's helper and file edits) runs until a permission tool exists.

Prompts: the launcher reads the handler's `SKILL.md` (front matter stripped) or the inline `prompt`, appends the stage block (item path, current stage, allowed next stages) and, for `develops` stages, `learnings: true` stages and fixers, the board's `learnings.md`. The prompt is one argv element, passed through a private temp file because tmux caps command length; never through a shell. A chat session (below) gets it as the first line of its input file instead.

Agents (56): `agent = { kind, command }` in `config.toml` (default) or `workspace.toml` (override); kinds `claude`, `opencode`, `pi`, `omp`. `launch::agent_args` maps folders, model and MCP config per kind; the glue in `agents/<kind>/` does for the others what Claude's hooks do.

Status: `hooks.json` and `bin/workitem-notify` set `blocked` when a session waits for input (for a `waiting` item only on a permission or elicitation prompt). The dispatcher resets a `working` or `waiting` item without a live session to `ok` and reaps dead sessions.

Questions to the parent (61): the backend serves an MCP server per item at `/api/mcp/<workspace>/<dir>` (`ask_parent`, `wait_for_answer`, `list_child_questions`, `answer_child`). A child asks only a parent with `answers_children: true`; the child is `blocked: asking parent: <question>` until answered.

## Dispatcher and watchers

`dispatch.rs` runs every 5s and on every UI action: session housekeeping, then due watchers. A watcher (`{every, command, args}`) is a script run without a shell (one at a time, killed after 10 minutes) with `WORKITEM_*` env vars (no `WORKITEM_REPO` without a repo, 83) and items as JSON on stdin. Rules live in the scripts; they change items only through `workitem-move` and frontmatter writes (`bin/workitem_fields.py`, atomic, retried on a concurrent write). Last starts are in `watch.json`.

- **Column** (a stage's `watch`): gets that column's items, runs in the board's repo. Pausable from the column header (`paused.json`).
- **Board** (top-level `watch`): every item of the board.
- **Workspace** (`[[watch]]` in `workspace.toml`): every item of the workspace, in the workspace folder. `pr-status` and `issue-status` belong only here.

Implicit watchers: `run-items` on an `auto` stage with a handler or prompt; `pull-queue` on an `auto` stage with neither (a queue); `pr-status` every 1m for a workspace with a board that watches PRs.

Bundled scripts: `run-items` (starts handlers via `bin/workitem-run-item` → `POST .../run`; skips items not `ok`, with a session, or missing `when`; honours `once`; blocks after 3 attempts, which start over when the `--progress <key>` field changed since the last start, at most `--max-handovers` (3) times per stage entry, 101), `pull-queue` (moves idle items to `next[0]`, oldest first, until refused), `pr-status` (reads PRs through `workitem_pr.py`, writes `pr_*` facts), `pr-review` (on the PR stage, reads only facts: merged → `on_merge`, closed → blocked, then one fixer at a time for conflicts, red CI (3 per red streak) and unseen comments), `pr-remind` (opt-in re-review reminder), `issue-status`, `age-out` (`--older-than <30d>` from `created` or `--in-stage <7d>` from `stage_entered_at`, which it writes now on an item without one; `--merged` limits it to items whose PR is merged or that have none (a closed or unknown PR stays); then `--to <stage>`, or `--delete` through `POST .../remove` like the UI's Remove, rereading the file and sparing items that left the stage, have a session, open follow-ups, are not `ok` or whose `parent:` still exists, and, with `--older-than` but no `--merged`, any item with a PR; 98).

## UI

One workspace in view. The sidebar has the workspace switcher, Search ⌘K, board tabs with blocked counts, the Plans list, *Learnings*, *Watchers* and *Settings*. The Plans list's + and the palette's *New plan* open the plan composer: a card floating centered over the main area with one text box that grows to 40% of the main area's height and then scrolls, Enter starts and Shift+Enter adds a line, Escape or a click outside closes it except while a start is in flight (the draft is kept per workspace until a session starts there), and a workspace picker beside the send button when more than one workspace is in view (105). Columns are the board's stages, plus an unknown-stage column for items whose stage or board is missing. No drag and drop: moves happen only through rule-checked actions.

- **Active Items:** a sidebar item above the boards opens one page for the workspace in place of the board, with three fixed columns *Blocked*, *Running* (item has a session) and *Open follow-ups*; an item is in the first it matches. The top bar names it and its Board / List toggle applies to it as to a board. Cards carry a header with their board and a stage badge. Kept in the URL as `?page=active`, and remembered per workspace like the board: switching to a workspace reopens it when it was on screen there last (102, 103).
- **Card:** title, issue, `agent_status` chip (waiting on CI is the spinning CI icon instead, or nothing while the PR's own CI icon spins, 86), session icon, PR chips (from `pr_*`), follow-ups and `depends on N` badges.
- **Detail panel:** pills, an alert box when blocked (*Start agent*, *Clear*) or at a gate (*Discuss brief*, *Approve*, reject with comment), the stage's actions that match the item (87; a `skill` one is disabled while the item has a session or is not `ok`, and opens the *Terminal* tab when it starts; the last outcome stays shown after the actions stop matching), and tabs *Brief* (view and edit, refused if the file changed), *Info*, *Follow-ups* (tick and remove the `## Follow-ups` tasks, saved like the brief; the follow-ups chip on a card or in the header opens it, 94), *Files*, *PR*, *Depends on*, *Children*, *Terminal*, *Remove*. A `! <command>` Claude prints in a terminal (here, in the plan panel and on the terminal page) is underlined and clickable: *Run in session* types it into the session, *Copy* puts it on the clipboard (92). Escape closes the panel like a click on the background, except while the terminal has focus, a dialog or menu is open or a native select has focus; in the brief editor and the Info draft it cancels that edit first, and it asks before closing while such an edit has unsaved changes (88).
- **Side panels:** the detail and plan panels are overlays; dragging their left edge (an 8 px handle, `md` and up) resizes them between 320 px and the `<main>` width, the integer width is kept in `localStorage["workload.panel.width"]` for both, and double-clicking the handle restores the responsive default (90). The board never reflows.
- **Costs tab:** one row per recorded Claude item session (run: started, duration and stage; tokens: one total, the input, output, cache write and cache read split on hover; estimated cost), per-model rows when a run used several models, and the item's total on top (95). Tokens come from the session's transcript under `$CLAUDE_CONFIG_DIR/projects` (else `~/.claude/projects`), subagents included, each API message counted once; cost is tokens times the price table, "no price" for an unknown model.
- **Remove** stops the session, removes the worktree (`--force`; uncommitted changes go with it) and deletes the folder; branch and PR stay. A final column's *Clear* removes in bulk.
- **Alerts:** a toast, beep and browser notification when an item becomes blocked (not for the item open while the page has focus); toasts also for an item done and a PR approved (43).
- **Theme:** follows the OS until the top bar's last button switches light/dark; the choice is kept per browser (89).
- **URL:** `#<workspace>/<dir>[/<tab>]?board=<name>`, `#?workspace=<w>&board=<b>`, `?plan=<workspace>/<id>`. With no `board=` (or an unknown one) the board last shown in that workspace is opened, else the first; it is kept per browser in `localStorage["workload.boards"]`.

## Backend

Binds `127.0.0.1` (`WORKITEM_UI_HOST`), port 7373 (`WORKITEM_UI_PORT`). The Host header must be `127.0.0.1` or `localhost` with the server's port, or a name in `WORKITEM_UI_ALLOWED_HOSTS` (comma list of names, IPs or URLs such as `https://foo.bar.com`; only the name counts) with any port or none; remote access binds `0.0.0.0` and lists the machine's name there, or a reverse proxy's public URL, and the server prints one `#token=` URL per accepted name (a URL entry as given). Auth: a random token in `config.toml`; the printed `#token=` URL is posted once to `/api/login` for an `HttpOnly; SameSite=Strict` cookie. Scripts and the MCP server use `Authorization: Bearer <token>`. WebSockets also check that `Origin` is `http://` or `https://` plus the Host.

The frontend polls; the only things pushed are the terminal and chat WebSockets. Routes (`lib.rs`):

- `GET /api/state`: `workspaces`, `pipelines`, `items`, `sessions` and `plans` in one response, the only list read (78, 86).
- `POST /api/workspaces`, `PUT /api/workspaces/{name}`, `/api/agent`, boards (`POST`, `PUT`, `DELETE`), stages (`PUT`, `.../source`, `.../paused`), `.../learnings`.
- `/api/workitems/{workspace}/{dir}` with actions `approve`, `reject`, `brief`, `frontmatter`, `clear-blocked`, `kill-session`, `start`, `run`, `fix`, `session`, `resume`, `discuss`, `action/{id}`, `remove`, plus `pr`, `runs`, `files`, `reveal`, and `chat/message` (`{"text"}`) and `chat/interrupt` (204; 409 without a live chat session), which also exist under `/api/plans/{workspace}/{id}/chat/`.
- `/api/workspaces/{workspace}/create`, `DELETE /api/sessions/{workspace}/{name}`, `/api/plans/{workspace}/{id}` (and `.../resume`, `POST /api/workspaces/{workspace}/plans`), `/api/mcp/{workspace}/{dir}`.
- `/ws/terminal/{workspace}/{dir}`, `/ws/session/{workspace}/{name}`: `tmux attach` on a PTY; closing the socket keeps the session.
- `/ws/chat/{workspace}/{dir}`, `/ws/chat-plan/{workspace}/{id}`: one text frame per line of the chat output file, from its start, then each line as Claude appends it; the live session's conversation, else the newest on disk. Same cookie and Origin checks as the terminal.

`AppState.busy` serialises launches and dispatcher passes. Env: `WORKITEM_UI_HOME`, `_HOST`, `_ALLOWED_HOSTS`, `_PORT`, `_TMUX_SOCKET`, `_SKILLS` (default `~/.claude/skills`), `_CLAUDE`, `_GH`, `_BKT`, `_DISPATCH=off`.

## Non-goals

Remote or multi-user access, drag-and-drop moves, polling issue trackers or Sentry for intake inside the backend (intake is a skill on a loop), a service installer, a desktop shell. Bitbucket Data Center is not a PR host (82 is Cloud only); Bitbucket Issues are out of scope.
