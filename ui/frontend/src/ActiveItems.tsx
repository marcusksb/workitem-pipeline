import { boardColors, boardLabel, boardNames, itemKey, activeItemsSections, openDependencies, shownBoard, stageTitle } from "./boardState";
import { Card } from "./Board";
import { Item, Pipelines } from "./types";
import { Tab } from "./url";

type Props = {
  /** The items of the workspace on screen, of every board. */
  items: Item[];
  pipelines: Pipelines | undefined;
  workspace: string;
  selected: string | null;
  onSelect: (item: Item, tab?: Tab) => void;
};

/** What needs a look in the workspace: blocked items, running ones and the ones with open follow-ups. */
export function ActiveItems({ items, pipelines, workspace, selected, onSelect }: Props) {
  const sections = activeItemsSections(items, pipelines);
  const colors = boardColors(boardNames(pipelines, [workspace]));
  const groups = [
    { key: "blocked", title: "Blocked", items: sections.blocked },
    { key: "running", title: "Running", items: sections.running },
    { key: "follow-ups", title: "Open follow-ups", items: sections.followUps },
  ];
  return (
    <div className="active-items flex max-w-[720px] flex-col gap-4">
      <h2 className="text-lg font-semibold">Active Items</h2>
      {groups.map(({ key, title, items: inSection }) => (
        <section key={key} className="active-items-section flex flex-col gap-1.5 rounded-[10px] bg-[color-mix(in_srgb,var(--foreground)_4%,var(--background))] p-1.5" data-section={key} aria-labelledby={`active-items-${key}`}>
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
  );
}
