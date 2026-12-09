import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { waitingFor } from "./boardState";
import { IconSnooze } from "./icons";
import { Badge } from "@/components/ui/badge";
export function WaitingChip({ item }) {
    return (_jsxs(Badge, { title: waitingFor(item) || "waiting", children: [_jsx(IconSnooze, {}), " waiting"] }));
}
