import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { boardColors, boardLabel, boardNames, itemKey, activeItemsSections, openDependencies, shownBoard, stageTitle } from "./boardState";
import { Card } from "./Board";
import { cn } from "@/lib/utils";
/** What needs a look in the workspace: blocked items, running ones and the ones with open follow-ups, as three fixed columns. */
export function ActiveItems({ items, pipelines, workspace, view, selected, onSelect }) {
    const sections = activeItemsSections(items, pipelines);
    const colors = boardColors(boardNames(pipelines, [workspace]));
    const groups = [
        { key: "blocked", title: "Blocked", items: sections.blocked },
        { key: "running", title: "Running", items: sections.running },
        { key: "follow-ups", title: "Open follow-ups", items: sections.followUps },
    ];
    return (_jsx("div", { className: "active-items", children: _jsx("div", { "data-view": view, className: cn("group/board gap-2.5", view === "list" ? "flex flex-col" : "grid auto-cols-[minmax(240px,1fr)] grid-flow-col"), children: groups.map(({ key, title, items: inSection }) => (_jsxs("section", { className: "active-items-section flex min-h-[120px] flex-col gap-1.5 rounded-[10px] bg-[color-mix(in_srgb,var(--foreground)_4%,var(--background))] p-1.5 group-data-[view=list]/board:min-h-0", "data-section": key, "aria-labelledby": `active-items-${key}`, children: [_jsxs("h3", { id: `active-items-${key}`, className: "flex min-h-8 items-center gap-2 pl-1.5 text-[15px] font-semibold", children: [title, _jsx("span", { className: "text-xs font-normal text-muted-foreground", children: inSection.length })] }), inSection.length === 0 && _jsx("p", { className: "pl-1.5 pb-1 text-[15px] text-muted-foreground", children: "None" }), inSection.map((item) => {
                        const board = shownBoard(item, pipelines);
                        const parent = item.parent ? items.find((p) => p.workspace === item.workspace && p.dir === item.parent) : undefined;
                        return (_jsx(Card, { item: item, selected: selected === itemKey(item), onSelect: () => onSelect(item), showWorkspace: false, waitsOn: openDependencies(item, items, pipelines), onDependencies: () => onSelect(item, "dependencies"), onFollowUps: () => onSelect(item, "follow-ups"), onParent: parent ? () => onSelect(parent) : undefined, where: stageTitle(item, pipelines), boardHeader: { label: boardLabel(pipelines, item.workspace, board), color: colors[board] } }, itemKey(item)));
                    })] }, key))) }) }));
}
