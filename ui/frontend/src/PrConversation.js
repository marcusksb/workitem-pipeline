import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api } from "./api";
import { markdownLinks } from "./markdownLinks";
import { ErrorText, Muted } from "./parts";
import { usePolling } from "./usePolling";
const LABELS = { comment: "commented", review: "reviewed", inline: "commented inline" };
function Note({ note }) {
    const verdict = note.state?.replace("_", " ").toLowerCase();
    return (_jsxs("article", { className: "my-2 rounded-md border border-border px-3 py-2 [&>:last-child]:mb-0", children: [_jsxs("div", { className: "flex flex-wrap gap-2 text-[14px] text-muted-foreground", children: [_jsx("strong", { children: note.author }), _jsx("span", { children: verdict && note.state !== "COMMENTED" ? verdict : LABELS[note.kind] }), note.path && _jsx("code", { className: "text-[14px]", children: note.path }), _jsx("time", { dateTime: note.at, children: note.at && new Date(note.at).toLocaleString() })] }), _jsx(Markdown, { remarkPlugins: [remarkGfm], components: markdownLinks, children: note.body })] }));
}
/** PR description, then comments, review summaries and inline comments, newest first. */
export function PrConversation({ item, onUnauthorized }) {
    const { data, error } = usePolling(() => api.prConversation(item), 30000, `${item.workspace}/${item.dir}/${item.pr}`, onUnauthorized);
    if (error)
        return _jsx(ErrorText, { children: error });
    if (!data)
        return _jsx(Muted, { children: "Loading\u2026" });
    return (_jsxs(_Fragment, { children: [_jsx("h3", { children: "Description" }), data.body.trim() ? _jsx(Markdown, { remarkPlugins: [remarkGfm], components: markdownLinks, children: data.body }) : _jsx("p", { children: "No description." }), _jsxs("h3", { children: ["Comments (", data.notes.length, ")"] }), data.notes.map((note, i) => (_jsx(Note, { note: note }, `${note.at}-${i}`)))] }));
}
