import { boardColors, boardLabel, boardNames, itemKey, needsInputSections, openDependencies, shownBoard, stageTitle } from "./boardState";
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
export function NeedsInput({ items, pipelines, workspace, selected, onSelect }: Props) {
  const sections = needsInputSections(items, pipelines);
  const colors = boardColors(boardNames(pipelines, [workspace]));
  const groups = [
    { key: "blocked", title: "Blocked", items: sections.blocked },
    { key: "running", title: "Running", items: sections.running },
    { key: "follow-ups", title: "Open follow-ups", items: sections.followUps },
  ];
  return (
    <div data-view="board" className="board group/board flex max-w-[720px] flex-col gap-4">
      <h1 className="text-lg font-semibold">Needs input</h1>
      {groups.map(({ key, title, items: inSection }) => (
        <section key={key} className="column flex flex-col gap-1.5 rounded-[10px] bg-[color-mix(in_srgb,var(--foreground)_4%,var(--background))] p-1.5" data-section={key} aria-labelledby={`needs-input-${key}`}>
          <h2 id={`needs-input-${key}`} className="flex min-h-8 items-center gap-2 pl-1.5 text-[15px] font-semibold">
            {title}
            <span className="text-xs font-normal text-muted-foreground">{inSection.length}</span>
          </h2>
          {inSection.length === 0 && <p className="pl-1.5 pb-1 text-[15px] text-muted-foreground">None</p>}
          {inSection.map((item) => {
            const board = shownBoard(item, pipelines);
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
