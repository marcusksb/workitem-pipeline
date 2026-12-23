import { ReactNode, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { api, chatTargetOf } from "./api";
import { Board } from "./Board";
import { Chat } from "./Chat";
import { ActiveItems } from "./ActiveItems";
import { Action, boardNames, itemKey, parseBoards, parseWorkspaces, pickBoard, shownBoard } from "./boardState";
import { DetailPanel } from "./DetailPanel";
import { ActivityToasts } from "./ActivityToasts";
import { Login } from "./Login";
import { PlanPanel } from "./PlanPanel";
import { Plans } from "./Plans";
import { PlanComposer } from "./PlanComposer";
import { QuickSearch } from "./QuickSearch";
import { Sidebar } from "./Sidebar";
import { Terminal } from "./Terminal";
import { TopBar, View } from "./TopBar";
import { useAlerts } from "./useAlerts";
import { useInbox } from "./useInbox";
import { useViewedKey } from "./useViewedKey";
import { NotificationInbox } from "./NotificationInbox";
import { usePolling } from "./usePolling";
import { Item, Plan } from "./types";
import { readRoute, Route, routeHash, Tab } from "./url";

/** Exchanges `#token=…` from the printed URL for the session cookie, then strips it from the address bar. */
async function signInFromUrl(): Promise<void> {
  const token = new URLSearchParams(location.hash.slice(1)).get("token");
  if (!token) return;
  await api.login(token);
  history.replaceState(null, "", location.pathname + location.search);
}

export function useSession() {
  const [state, setState] = useState<"checking" | "in" | "out">("checking");
  const [error, setError] = useState<string>();

  useEffect(() => {
    signInFromUrl()
      .then(() => api.me())
      .then(
        () => setState("in"),
        () => setState("out"),
      );
  }, []);

  const login = (token: string) =>
    api.login(token).then(
      () => {
        setError(undefined);
        setState("in");
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );

  return { state, error, login, expire: () => setState("out") };
}

/** A click outside the open panel that hits no card, control or dialog, and selects no text; it closes the panel. */
function isBackground(target: EventTarget): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("[data-panel], .card, button, a, input, select, textarea, label, [role=dialog], [data-slot=dialog-overlay]")) return false;
  return window.getSelection()?.isCollapsed ?? true;
}

/** Keeps the last non-null value on screen after it goes away, until `done` is called (when its slide-out ends). */
function useLeaving<T>(value: T | null) {
  const last = useRef<T | null>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  if (value) last.current = value;
  const done = () => {
    last.current = null;
    rerender();
  };
  return { shown: last.current, leaving: !value && !!last.current, done };
}

/** Wraps a `.detail` panel so it slides out before it unmounts. */
function Leaving({ leaving, onDone, children }: { leaving: boolean; onDone: () => void; children: ReactNode }) {
  return (
    <div data-panel className={leaving ? "contents leaving" : "contents"} onAnimationEnd={(event) => event.animationName === "detail-out" && onDone()}>
      {children}
    </div>
  );
}

const VIEW_KEY = "workload.view";

function storedView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "board";
  } catch {
    return "board";
  }
}

const BOARDS_KEY = "workload.boards";

function storedBoards(): Record<string, string> {
  try {
    return parseBoards(localStorage.getItem(BOARDS_KEY));
  } catch {
    return {};
  }
}

const ACTIVE_ITEMS_KEY = "workload.activeItems";

function storedActiveItems(): string[] {
  try {
    return parseWorkspaces(localStorage.getItem(ACTIVE_ITEMS_KEY));
  } catch {
    return [];
  }
}

function Main({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [route, setRoute] = useState<Route>(readRoute);
  // One snapshot of everything the board shows, so its parts never disagree.
  const state = usePolling(api.state, 3000, "state", onUnauthorized);
  const { workspaces, pipelines, items, sessions, plans } = state.data ?? {};
  const reload = () => void state.reload();
  const names = (workspaces ?? []).map((w) => w.name);
  // Exactly one workspace is on screen: the one asked for, else the open item's or plan's, else the first.
  const wanted = route.workspace ?? route.item?.workspace ?? route.plan?.workspace;
  const workspace: string | undefined = wanted && names.includes(wanted) ? wanted : names[0];

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const [view, setView] = useState<View>(storedView);
  const chooseView = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // the choice just is not remembered
    }
  };

  const [searching, setSearching] = useState(false);
  useEffect(() => {
    // Capture phase, so a focused terminal does not swallow the shortcut.
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        setSearching((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  /** Navigates to a route, leaving a history entry so Back and Forward walk items and tabs. */
  const navigate = (next: Route) => {
    // The computed flag, not the URL's: a workspace without boards has no Active Items page to keep.
    const hash = routeHash({ workspace, board: route.board, activeItems: activeItems || undefined, ...next });
    if (hash !== location.hash) {
      history.pushState(null, "", hash || location.pathname + location.search);
    }
    setRoute(readRoute());
  };

  const selected = route.item
    ? (items ?? []).find((i) => i.workspace === route.item!.workspace && i.dir === route.item!.dir) ?? null
    : null;
  const selectedPlan = route.plan
    ? (plans ?? []).find((p) => p.workspace === route.plan!.workspace && p.id === route.plan!.id) ?? null
    : null;
  const detailOpen = !!(selected || selectedPlan);
  /** A brief or Info edit has unsaved changes, so Escape must not drop them by closing the panel. */
  const [dirtyEdit, setDirtyEdit] = useState(false);
  // Escape closes the panel like a click on the background, except where it is real input: the
  // terminal's Escape belongs to the agent, the chat keeps its unsent message, a dialog or menu closes on its own, and a native
  // select keeps the key while it has focus.
  useEffect(() => {
    if (!detailOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : document.activeElement;
      if (target?.closest(".terminal, .chat, select, [role=dialog], [role=menu], [role=listbox]")) return;
      if (dirtyEdit && !confirm("Discard your changes?")) return;
      navigate({});
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [detailOpen, route, workspace, dirtyEdit, pipelines]);
  const itemPanel = useLeaving(selected);
  const planPanel = useLeaving(selectedPlan);
  const shown = (items ?? []).filter((item) => item.workspace === workspace);
  const error = state.error;
  const inView = workspace ? [workspace] : [];
  const boardsInView = boardNames(pipelines, inView);
  // Read on navigation only, so a board picked in another tab does not swap this one's board on a re-render.
  const remembered = useMemo(() => (workspace ? storedBoards()[workspace] : undefined), [workspace, route.board]);
  const rememberedActiveItems = useMemo(() => !!workspace && storedActiveItems().includes(workspace), [workspace, route.board, route.activeItems]);
  // Like the board: the URL's choice, else what this workspace showed last.
  const activeItems = (!!route.activeItems || (!route.board && rememberedActiveItems)) && boardsInView.length > 0;
  const pickedBoard = pickBoard(route.board, remembered, boardsInView);
  // The Active Items page has no board: the top bar and the sidebar show none.
  const activeBoard = activeItems ? undefined : pickedBoard;
  // The board, or the Active Items page, on screen is what this workspace opens on next time.
  useEffect(() => {
    if (!workspace || !pickedBoard) return;
    try {
      localStorage.setItem(BOARDS_KEY, JSON.stringify({ ...storedBoards(), [workspace]: pickedBoard }));
      const others = storedActiveItems().filter((name) => name !== workspace);
      localStorage.setItem(ACTIVE_ITEMS_KEY, JSON.stringify(activeItems ? [...others, workspace] : others));
    } catch {
      // the choice just is not remembered
    }
  }, [workspace, pickedBoard, activeItems]);
  // A remembered Active Items page goes into the URL, so Back returns to it after a board tab forgot it.
  useEffect(() => {
    if (!activeItems || route.activeItems) return;
    history.replaceState(null, "", routeHash({ ...route, workspace, activeItems: true }));
    setRoute(readRoute());
  }, [activeItems, route, workspace]);
  /** Opens an item in its workspace, switching to its board only when another one is on screen
   * and its parent is not on this one (children are shown under their parent too). The Active Items
   * page stays for any item of the current workspace. */
  const open = (item: Item, tab?: Tab) => {
    const board = shownBoard(item, pipelines);
    const underParent = shown.some((p) => p.dir === item.parent && shownBoard(p, pipelines) === activeBoard);
    const inWorkspace = item.workspace === workspace;
    const sameView = inWorkspace && (activeItems || board === activeBoard || underParent);
    navigate({ workspace: item.workspace, board: sameView ? route.board : board, activeItems: activeItems && inWorkspace ? true : undefined, item: { workspace: item.workspace, dir: item.dir }, tab });
  };
  const openKey = selected ? itemKey(selected) : undefined;
  const viewedKey = useViewedKey(openKey);
  useAlerts(items, open, openKey, viewedKey);
  const inbox = useInbox(items, pipelines, viewedKey);
  /** The workitems made from a plan that still exist. */
  const planWorkitems = (plan: Plan) => (items ?? []).filter((i) => i.workspace === plan.workspace && plan.workitems.includes(i.dir));
  const openFound = (item: Item) => {
    setSearching(false);
    open(item);
  };
  const [creatingItem, setCreatingItem] = useState(false);
  const [creatingPlan, setCreatingPlan] = useState(false);
  /** The main area, where the plan composer floats. */
  const [mainArea, setMainArea] = useState<HTMLElement | null>(null);
  /** What was typed in the plan composer, per workspace; kept while it is closed, cleared once a session starts. */
  const [planDrafts, setPlanDrafts] = useState<Record<string, string>>({});
  /** What the palette can run, on the same conditions as the buttons it stands in for. */
  const actions: Action[] = [
    ...(workspace && activeBoard ? [{ label: "New workitem", run: () => setCreatingItem(true) }] : []),
    ...(inView.length ? [{ label: "New plan", run: () => setCreatingPlan(true) }] : []),
    ...names.filter((name) => name !== workspace).map((name) => ({ label: `Switch to workspace ${name}`, run: () => navigate({ workspace: name, board: undefined, activeItems: undefined }) })),
  ];
  const onTab = (tab: Tab) =>
    selected && navigate({ item: { workspace: selected.workspace, dir: selected.dir }, tab });

  // Portaled menus and dialogs sit outside the root element, so clicks in them never close the panel.
  return (
    <div className="flex h-screen" onClick={(event) => detailOpen && event.currentTarget.contains(event.target as Node) && isBackground(event.target) && navigate({})}>
      <Sidebar
        workspaces={workspaces ?? []}
        workspace={workspace}
        pipelines={pipelines}
        items={shown}
        board={activeBoard}
        onWorkspace={(name) => navigate({ workspace: name, board: undefined, activeItems: undefined })}
        onBoard={(board) => navigate({ board, activeItems: undefined })}
        activeItems={activeItems}
        onActiveItems={() => navigate({ board: undefined, activeItems: true })}
        onChanged={reload}
      >
        <Plans
          plans={plans ?? []}
          workspaces={inView}
          showWorkspace={false}
          selected={selectedPlan}
          onSelect={(plan) => navigate({ plan: { workspace: plan.workspace, id: plan.id } })}
          onCreating={() => setCreatingPlan(true)}
        />
      </Sidebar>
      <div className="content flex min-w-0 flex-1 flex-col">
        <TopBar
          workspace={workspaces?.find((w) => w.name === workspace)}
          pipelines={pipelines}
          board={activeBoard}
          activeItems={activeItems}
          view={view}
          onView={chooseView}
          onSearch={() => setSearching(true)}
          error={error}
          creating={creatingItem}
          onCreating={setCreatingItem}
          onCreated={reload}
          container={mainArea}
          unread={inbox.unread}
          inboxOpen={inbox.opened}
          onInboxOpen={inbox.setOpen}
          inbox={<NotificationInbox entries={inbox.entries} highlight={inbox.highlight} items={items} onOpen={open} onClose={inbox.close} />}
          boardItems={shown.filter((item) => item.board === activeBoard).length}
          onBoardChanged={reload}
          onBoardDeleted={() => {
            navigate({ workspace, board: undefined, activeItems: undefined });
            reload();
          }}
        />
        {workspaces?.length === 0 && <p className="px-6 pt-4 text-[15px] text-muted-foreground">No workspaces yet. Add a workspace, then a board for each repository.</p>}
        {workspace && pipelines && (pipelines[workspace] ?? []).length === 0 && (
          <p className="px-6 pt-4 text-[15px] text-muted-foreground">No boards in {workspace} yet. Add one for a repository with New board.</p>
        )}
        <main ref={setMainArea} className="relative flex min-h-0 flex-1">
          <div className="min-w-0 flex-1 overflow-auto px-6 py-4 max-md:px-4">
            {activeItems && workspace ? (
              <ActiveItems items={shown} pipelines={pipelines} workspace={workspace} view={view} selected={selected && itemKey(selected)} onSelect={open} />
            ) : (
              <Board items={shown} pipelines={pipelines} workspaces={inView} board={activeBoard} view={view} selected={selected && itemKey(selected)} onSelect={open} showWorkspace={false} sessions={sessions} onChanged={reload} />
            )}
          </div>
          {itemPanel.shown && (
            <Leaving leaving={itemPanel.leaving} onDone={itemPanel.done}>
              <DetailPanel
                key={`${itemPanel.shown.workspace}/${itemPanel.shown.dir}`}
                item={itemPanel.shown}
                items={shown}
                pipelines={pipelines}
                onSelect={open}
                tab={route.tab}
                onTab={onTab}
                onBoard={(board) => navigate({ ...route, board, activeItems: undefined })}
                onClose={() => navigate({})}
                onEditingChange={setDirtyEdit}
                onUnauthorized={onUnauthorized}
              />
            </Leaving>
          )}
          {planPanel.shown && (
            <Leaving leaving={planPanel.leaving} onDone={planPanel.done}>
              <PlanPanel
                key={`${planPanel.shown.workspace}/${planPanel.shown.id}`}
                plan={planPanel.shown}
                workitems={planWorkitems(planPanel.shown)}
                onSelect={open}
                onItemsChanged={reload}
                onClose={() => navigate({})}
                onChanged={reload}
                onUnauthorized={onUnauthorized}
              />
            </Leaving>
          )}
          <ActivityToasts items={items} sessions={sessions} pipelines={pipelines} onOpen={open} openKey={openKey} viewedKey={viewedKey} onWaiting={inbox.addWaiting} />
          {creatingPlan && inView.length > 0 && (
            <PlanComposer
              workspaces={inView}
              container={mainArea}
              drafts={planDrafts}
              onDraft={(draftWorkspace, draft) => setPlanDrafts((drafts) => ({ ...drafts, [draftWorkspace]: draft }))}
              onClose={() => setCreatingPlan(false)}
              onStarted={(planWorkspace, id) => {
                setCreatingPlan(false);
                setPlanDrafts((drafts) => ({ ...drafts, [planWorkspace]: "" }));
                reload();
                navigate({ plan: { workspace: planWorkspace, id } });
              }}
            />
          )}
        </main>
      </div>
      {searching && <QuickSearch items={items ?? []} actions={actions} showWorkspace={(workspaces?.length ?? 0) > 1} onOpen={openFound} onClose={() => setSearching(false)} />}
    </div>
  );
}

export function App() {
  const session = useSession();
  if (session.state === "checking") return null;
  if (session.state === "out") return <Login onSubmit={session.login} error={session.error} />;
  return <Main onUnauthorized={session.expire} />;
}

/** The session page: the agent of an item or planning session as its own page, a chat when the session runs as one. */
export function TerminalPage({ path }: { path: string }) {
  const session = useSession();
  if (session.state === "checking") return null;
  if (session.state === "out") return <Login onSubmit={session.login} error={session.error} />;
  return <SessionPage path={path} onUnauthorized={session.expire} />;
}

function SessionPage({ path, onUnauthorized }: { path: string; onUnauthorized: () => void }) {
  const target = chatTargetOf(path);
  // Only this session's own item or plan: `api.state()` builds every item of every workspace.
  const { data: found, error } = usePolling<{ chat: boolean } | undefined>(() => (!target ? Promise.resolve(undefined) : "plan" in target ? api.plan(target.workspace, target.plan) : api.detail(target.workspace, target.item)), 3000, path, onUnauthorized);
  const chat = target && found?.chat;
  const title = decodeURIComponent(path.replace(/^(terminal|session)\//, ""));
  return target && chat ? (
    <div className="flex h-screen flex-col gap-2 p-3">
      <div className="font-mono text-[14px] text-muted-foreground">{title}</div>
      <Chat target={target} />
    </div>
  ) : (
    <div className="flex h-screen flex-col bg-black">
      <div className="px-2 py-1 font-mono text-[14px] text-[#ccc]">{title}</div>
      {target && !found && !error ? null : <Terminal path={path} />}
    </div>
  );
}
