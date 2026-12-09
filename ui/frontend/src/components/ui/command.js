import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Command as CommandPrimitive } from "cmdk";
import { IconSearch } from "@/icons";
import { cn } from "@/lib/utils";
function Command({ className, ...props }) {
    return _jsx(CommandPrimitive, { "data-slot": "command", className: cn("flex w-full flex-col overflow-hidden text-popover-foreground", className), ...props });
}
function CommandInput({ className, ...props }) {
    return (_jsxs("div", { "data-slot": "command-input-wrapper", className: "flex h-11 items-center gap-2 border-b border-border px-3 text-muted-foreground", children: [_jsx(IconSearch, {}), _jsx(CommandPrimitive.Input, { "data-slot": "command-input", className: cn("h-full w-full bg-transparent text-[16px] text-foreground outline-none placeholder:text-muted-foreground", className), ...props })] }));
}
function CommandList({ className, ...props }) {
    return _jsx(CommandPrimitive.List, { "data-slot": "command-list", className: cn("max-h-[50vh] scroll-py-1 overflow-y-auto overflow-x-hidden", className), ...props });
}
function CommandEmpty(props) {
    return _jsx(CommandPrimitive.Empty, { "data-slot": "command-empty", className: "py-6 text-center text-[15px] text-muted-foreground", ...props });
}
function CommandGroup({ className, ...props }) {
    return (_jsx(CommandPrimitive.Group, { "data-slot": "command-group", className: cn("[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[13px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground", className), ...props }));
}
function CommandItem({ className, ...props }) {
    return (_jsx(CommandPrimitive.Item, { "data-slot": "command-item", className: cn("relative flex cursor-pointer select-none flex-col items-start gap-1 rounded-md px-2 py-1.5 text-[15px] outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-primary/10", className), ...props }));
}
export { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem };
