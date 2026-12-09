import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Dialog as Root, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
/** Modal dialog, open while it is mounted. Escape, the close button or a click outside call
 * `onClose`, which may refuse (for example to keep unsaved changes) by not unmounting it. */
export function Dialog({ title, onClose, className, children }) {
    return (_jsx(Root, { open: true, onOpenChange: (open) => !open && onClose(), children: _jsxs(DialogContent, { className: className, "aria-describedby": undefined, children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: title }) }), children] }) }));
}
/** A dialog's form: fields stacked, the submit button at the bottom right. */
export function DialogForm({ className, ...props }) {
    return _jsx("form", { className: cn("grid gap-3 [&>button[type=submit]]:justify-self-end", className), ...props });
}
/** A textarea's `onKeyDown` that submits its form on Enter; Shift+Enter adds a line, and an IME
 * composition keeps its Enter. */
export function submitOnEnter(e) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        e.currentTarget.form?.requestSubmit();
    }
}
/** A labelled control. */
export function Field({ label, children }) {
    return (_jsxs("label", { className: "grid gap-1.5 text-[15px] font-medium text-muted-foreground", children: [label, children] }));
}
/** A radio button or checkbox with its text to the right. */
export function Choice({ children }) {
    return _jsx("label", { className: "flex cursor-pointer items-center gap-2 text-[15px] [&>input]:accent-primary", children: children });
}
