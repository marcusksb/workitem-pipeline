import { boardColors, boardLabel, boardNames, itemKey, activeItemsSections, openDependencies, shownBoard, stageTitle } from "./boardState";
import { Card } from "./Board";
import type { View } from "./TopBar";
import { Item, Pipelines } from "./types";
import { Tab } from "./url";
import { cn } from "@/lib/utils";

type Props = {
  /** The items of the workspace on screen, of every board. */
  items: Item[];
  pipelines: Pipelines | undefined;
  workspace: string;
  /** Columns side by side or stacked rows, like a board. */
  view: View;
  selected: string | null;
  onSelect: (item: Item, tab?: Tab) => void;
};

/** What needs a look in the workspace: blocked items, running ones and the ones with open follow-ups, as three fixed columns. */
export function ActiveItems({ items, pipelines, workspace, view, selected, onSelect }: Props) {
  const sections = activeItemsSections(items, pipelines);
  const colors = boardColors(boardNames(pipelines, [workspace]));
  const groups = [
    { key: "blocked", title: "Blocked", items: sections.blocked },
    { key: "running", title: "Running", items: sections.running },
    { key: "follow-ups", title: "Open follow-ups", items: sections.followUps },
  ];
  return (
    <div className="active-items flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Active Items</h2>
      <div data-view={view} className={cn("group/board gap-2.5", view === "list" ? "flex flex-col" : "grid auto-cols-[minmax(240px,1fr)] grid-flow-col")}>
        {groups.map(({ key, title, items: inSection }) => (
          <section key={key} className="active-items-section flex min-h-[120px] flex-col gap-1.5 rounded-[10px] bg-[color-mix(in_srgb,var(--foreground)_4%,var(--background))] p-1.5 group-data-[view=list]/board:min-h-0" data-section={key} aria-labelledby={`active-items-${key}`}>
            <h3 id={`active-items-${key}`} className="flex min-h-8 items-center gap-2 pl-1.5 text-[15px] font-semibold">
              {title}
              <span className="text-xs font-normal text-muted-foreground">{inSection.length}</span>
            </h3>
            {inSection.length === 0 && <p className="pl-1.5 pb-1 text-[15px] text-muted-foreground">None</p>}
            {inSection.map((item) => {
              const board = shownBoard(item, pipelines);
              const parent = item.parent ? items.find((p) => p.workspace === item.workspace && p.dir === item.parent) : undefined;
              return (
                <Card
                  key={itemKey(item)}
                  item={item}
                  selected={selected === itemKey(item)}
                  onSelect={() => onSelect(item)}
                  showWorkspace={false}
                  waitsOn={openDependencies(item, items, pipelines)}
                  onDependencies={() => onSelect(item, "dependencies")}
                  onFollowUps={() => onSelect(item, "follow-ups")}
                  onParent={parent ? () => onSelect(parent) : undefined}
                  where={stageTitle(item, pipelines)}
                  boardHeader={{ label: boardLabel(pipelines, item.workspace, board), color: colors[board] }}
                />
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
