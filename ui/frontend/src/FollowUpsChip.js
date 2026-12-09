import { jsx as _jsx } from "react/jsx-runtime";
import { Badge } from "@/components/ui/badge";
/** Count of the item's open follow-ups; the tooltip lists them. A button when `onClick` is set; it opens the Follow-ups tab. */
export function FollowUpsChip({ followUps, onClick }) {
    if (followUps.length === 0)
        return null;
    const label = `${followUps.length} follow-up${followUps.length === 1 ? "" : "s"}`;
    const title = followUps.map((f) => `• ${f}`).join("\n");
    return onClick ? (_jsx(Badge, { asChild: true, variant: "wait", className: "chip follow-ups cursor-pointer hover:bg-working/10", children: _jsx("button", { title: title, onClick: (event) => {
                // On a card, the click must not also select the card's default tab.
                event.stopPropagation();
                onClick();
            }, children: label }) })) : (_jsx(Badge, { variant: "wait", className: "chip follow-ups", title: title, children: label }));
}
