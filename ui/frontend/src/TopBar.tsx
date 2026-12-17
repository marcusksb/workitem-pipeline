import { ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { boardLabel, boardOfWorkspace, repoName } from "./boardState";
import { BoardSettings } from "./BoardSettings";
import { IconMoon, IconPlus, IconSearch, IconSettings, IconSun } from "./icons";
import { useTheme } from "./theme";
import { Pipelines, Workspace } from "./types";
import { NewWorkitemDialog } from "./Workspaces";
import { NotificationBell } from "./NotificationBell";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

export type View = "board" | "list";

type Props = {
  workspace: Workspace | undefined;
  pipelines: Pipelines | undefined;
  /** The board on screen. */
  board: string | undefined;
  /** The Active Items page is on screen; it has no board but the same Board / List toggle. */
  activeItems: boolean;
  view: View;
  onView: (view: View) => void;
  onSearch: () => void;
  error: string | undefined;
  /** Whether the New workitem dialog is open; App owns it so the palette can open it too. */
  creating: boolean;
  onCreating: (creating: boolean) => void;
  /** Called once a workitem session was started. */
  onCreated: () => void;
  /** How many workitems are on the board on screen. */
  boardItems: number;
  /** Called once the board's settings were saved. */
  onBoardChanged: () => void;
  /** Called once the board on screen was deleted. */
  onBoardDeleted: () => void;
  /** The main area, where the New workitem dialog floats. */
  container?: HTMLElement | null;
  /** Unread entries of the notification inbox, counted on the bell. */
  unread: number;
  inboxOpen: boolean;
  onInboxOpen: (open: boolean) => void;
  /** The inbox panel, shown under the bell. */
  inbox: ReactNode;
};

/** The bar above the board: which board and repo, Search, Board or List, New workitem, Board settings, the notification bell and the light/dark toggle. */
export function TopBar({ workspace, pipelines, board, activeItems, view, onView, onSearch, error, creating, onCreating, onCreated, boardItems, onBoardChanged, onBoardDeleted, container, unread, inboxOpen, onInboxOpen, inbox }: Props) {
  const [editing, setEditing] = useState(false);
  const theme = useTheme();
  const themeLabel = theme.dark ? "Switch to light mode" : "Switch to dark mode";
  const [draft, setDraft] = useState("");
  const pipeline = workspace && board ? boardOfWorkspace(pipelines, workspace.name, board)?.pipeline : undefined;
  const repo = pipeline?.repo;
  return (
    <header className="top-bar flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-5 py-2">
      <div className="flex min-w-0 flex-[1_1_160px] items-baseline gap-2">
        <h1 className="truncate text-sm font-semibold">{activeItems ? "Active Items" : workspace && board ? boardLabel(pipelines, workspace.name, board) : (workspace?.name ?? "Workload")}</h1>
        {repo && (
          <span className="truncate font-mono text-[13.5px] text-muted-foreground" title={repo}>
            {repoName(repo)}
          </span>
        )}
      </div>
      {error && <span className="text-[15px] text-destructive">{error}</span>}
      <Button variant="secondary" className="h-[30px] gap-2 px-2 font-normal text-muted-foreground" onClick={onSearch} title="Find a workitem by title, issue key or PR number">
        <IconSearch />
        Search
        <kbd className="rounded border border-border px-1 font-sans text-[13px]">{isMac ? "⌘" : "Ctrl+"}K</kbd>
      </Button>
      {(board || activeItems) && (
        <div role="group" aria-label="View" className="flex rounded-[7px] bg-muted p-0.5">
          {(["board", "list"] as const).map((v) => (
            <Button
              key={v}
              variant="ghost"
              aria-pressed={view === v}
              className={cn("h-[26px] px-2.5 capitalize hover:bg-transparent", view === v && "bg-card text-foreground shadow-xs hover:bg-card")}
              onClick={() => onView(v)}
            >
              {v}
            </Button>
          ))}
        </div>
      )}
      {workspace && board && (
        <Button variant="primary" className="h-[30px] px-3" onClick={() => onCreating(true)}>
          <IconPlus />
          New workitem
        </Button>
      )}
      {pipeline && (
        <Button
          variant="secondary"
          className="size-[30px] p-0 text-muted-foreground"
          aria-label="Board settings"
          title="Board settings: label, entry stage, sort order, issue project and reviewers; delete the board"
          onClick={() => setEditing(true)}
        >
          <IconSettings />
        </Button>
      )}
      <NotificationBell unread={unread} open={inboxOpen} onOpenChange={onInboxOpen}>
        {inbox}
      </NotificationBell>
      <Button variant="secondary" className="size-[30px] p-0 text-muted-foreground" aria-label={themeLabel} title={themeLabel} onClick={theme.toggle}>
        {theme.dark ? <IconSun /> : <IconMoon />}
      </Button>
      {editing && workspace && board && pipeline && (
        <BoardSettings
          workspace={workspace.name}
          board={board}
          pipeline={pipeline}
          items={boardItems}
          onClose={() => setEditing(false)}
          onChanged={onBoardChanged}
          onDeleted={onBoardDeleted}
        />
      )}
      {creating && workspace && board && (
        <NewWorkitemDialog
          workspace={workspace}
          pipelines={pipelines}
          board={board}
          input={draft}
          container={container}
          onInput={setDraft}
          onClose={() => onCreating(false)}
          onCreated={() => {
            onCreating(false);
            setDraft("");
            onCreated();
          }}
        />
      )}
    </header>
  );
}
