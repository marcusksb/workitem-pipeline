import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { agentLine } from "./boardState";
import { ci } from "./ReviewStrip";
import { TONE_TEXT } from "./tone";
import { cn } from "@/lib/utils";
/** One line with a coloured dot: blocked, waiting (for what), or needs approval at a gate. Waiting on CI is the spinning CI icon alone. */
export function AgentStatus({ item, className }) {
    const line = agentLine(item);
    if (!line)
        return null;
    if (line.ci) {
        return (_jsx("span", { role: "img", "aria-label": line.label, title: line.label, className: cn("agent-status inline-flex [&>svg]:size-3.5 motion-safe:animate-spin", TONE_TEXT[line.tone], className), children: ci(0).pending.glyph }));
    }
    return (_jsxs("span", { className: cn("agent-status flex min-w-0 items-start gap-1.5 text-xs font-medium", TONE_TEXT[line.tone], className), title: line.label, children: [_jsx("span", { className: "mt-[5px] size-1.5 shrink-0 rounded-full bg-current", "aria-hidden": "true" }), _jsx("span", { className: "line-clamp-2 [overflow-wrap:anywhere]", children: line.label })] }));
}
