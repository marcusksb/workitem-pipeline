---
name: workitem-remove
description: Delete a workitem from a workspace. Shows what will be removed (workitem folder, worktree, branch, open PR), asks for confirmation, then deletes the folder and its pipeline state. Use when asked to "remove workitem X", "delete the workitem", "drop X from the pipeline".
---

# Workitem Remove

Deletes ONE workitem. Input: workitem directory name or issue key, in the workspace folder (`$WORKITEM_WORKSPACE`, else ask; items are `<workspace>/<dir>/workitem.md`). If none is given, list the workspace's items (title, board, stage) and ask which one.

This is destructive. The workitem file is not in git, so it cannot be recovered. Always ask before deleting, unless the caller states the user already confirmed (the web UI does, and says which parts to remove).

## Steps

1. Find the workitem: `<workspace>/<dir>/`. Match an issue key by directory prefix, a name by substring. No match or more than one → say so and stop. Never delete a path outside the workspace folder. Its repo is the `repo` of its board (`<workspace>/boards/<board>.json`); run git commands there.
2. Read the frontmatter and collect what exists:
   - **Folder:** the workitem directory (list its files).
   - **Session:** `tmux has-session -t =wi-<dir>` succeeds: an agent is working on it. Say so and stop unless the user insists.
   - **Worktree:** the one `git worktree list` shows ending in `/<repo-name>-<dir>` (`<workspace>/.worktrees/`, or next to the repo for older items). Note if it has uncommitted changes (`git -C <path> status --short`).
   - **Branch:** the branch checked out in that worktree, or the `pr:` head branch.
   - **PR:** the `pr:` URL and its state (`python3 ~/.claude/skills/workitem-pipeline/bin/workitem-pr state <workitem>`).
   - **Children and dependents:** other workitems whose frontmatter has `parent: <dir>` (`grep -l '^parent: <dir>$' <workspace>/*/workitem.md`) or names `<dir>` in `depends_on:`. They are not deleted. Remove the dangling `parent:` line, and `<dir>` from `depends_on:`, in each of them after the folder is deleted, and report it.
3. Show the user this list, and the item's `stage`. If `stage` is `in_development` or `in_review`, or the PR is open, or the worktree has uncommitted changes, say that clearly first.
4. Ask what to remove, with the workitem folder as the default:
   - **Folder only (default).** Worktree, branch and PR stay.
   - **Folder + worktree.** Run `bin/teardown_worktree` inside the worktree first (drops its test databases, per `AGENTS.md`), then `git worktree remove <path>`. Never use `--force`. If git refuses because of local changes, report it and stop.
   - The local branch and the PR are never removed by this skill. Tell the user what is left so they can close the PR themselves.
5. Delete the folder: `rm -r <workspace>/<dir>` (not `rm -rf`, and only after the user said yes).
   Then, for each name in its `attachments:` frontmatter (comma-separated images pasted in the web UI, `<uuid>.<ext>`): `rm <workspace>/attachments/<name>`, unless another `<workspace>/*/workitem.md` or `<workspace>/plans/*.md` still lists it in its `attachments:` or names it in its text (`grep -l '<name>'`). Skip a name with a `/`.
6. Report one line per thing removed, and one line for anything left behind (branch, PR).

## Rules

- No confirmation, no deletion. A general "remove workitems" request is not a yes for a specific item.
- Do not close PRs, delete remote branches, or touch the issue tracker.
- Remove one workitem per run.
