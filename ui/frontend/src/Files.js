import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, fileUrl, Unauthorized } from "./api";
import { markdownLinks } from "./markdownLinks";
import { usePolling } from "./usePolling";
import { IconExternal, IconFolder } from "./icons";
import { ErrorText, Muted, prose, scroll } from "./parts";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
const linkClass = "inline-flex cursor-pointer items-center gap-1 text-[15px] text-primary no-underline hover:underline";
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|ico)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v|ogv)$/i;
const MARKDOWN = /\.(md|markdown)$/i;
const HTML = /\.html?$/i;
/** Larger files are only offered to open, not previewed. */
const MAX_PREVIEW = 1024 * 1024;
const sizeLabel = (size) => size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;
/** Fetches a text file again whenever its size changes; a NUL byte marks it as binary. */
function useText(url, size, onUnauthorized) {
    const [text, setText] = useState();
    useEffect(() => {
        setText(undefined);
        if (!url)
            return;
        let stopped = false;
        fetch(url)
            .then(async (response) => {
            if (response.status === 401)
                throw new Unauthorized();
            if (!response.ok)
                throw new Error(response.statusText);
            const body = await response.text();
            return body.includes("\0") ? { binary: true } : { text: body };
        })
            .then((value) => !stopped && setText(value), (e) => {
            if (stopped)
                return;
            if (e instanceof Unauthorized)
                onUnauthorized();
            else
                setText({ error: e instanceof Error ? e.message : String(e) });
        });
        return () => {
            stopped = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [url, size]);
    return text;
}
function Preview({ item, file, onUnauthorized }) {
    const url = fileUrl(item, file.path);
    const image = IMAGE.test(file.path);
    const video = VIDEO.test(file.path);
    const html = HTML.test(file.path);
    const tooBig = file.size > MAX_PREVIEW;
    const text = useText(image || video || html || tooBig ? undefined : url, file.size, onUnauthorized);
    const [revealError, setRevealError] = useState();
    useEffect(() => setRevealError(undefined), [url]);
    const reveal = () => api.reveal(item, file.path).then(() => setRevealError(undefined), (e) => (e instanceof Unauthorized ? onUnauthorized() : setRevealError(e instanceof Error ? e.message : String(e))));
    return (_jsxs("div", { className: "file-preview grid gap-2", children: [_jsxs("p", { className: "flex flex-wrap items-center gap-2", children: [_jsx("code", { className: "font-mono text-[14px] [overflow-wrap:anywhere] text-muted-foreground", children: file.path }), _jsx(Badge, { children: sizeLabel(file.size) }), _jsxs("span", { className: "ml-auto inline-flex gap-3", children: [_jsxs("button", { className: linkClass, onClick: () => void reveal(), children: [_jsx(IconFolder, {}), "Show in Finder"] }), _jsxs("a", { className: linkClass, href: url, target: "_blank", rel: "noreferrer", children: [_jsx(IconExternal, {}), "Open"] })] })] }), revealError && _jsx(ErrorText, { children: revealError }), image ? (_jsx("img", { className: "max-w-full rounded border border-border", src: url, alt: file.path })) : video ? (_jsx("video", { className: "max-w-full rounded border border-border", src: url, controls: true })) : tooBig ? (_jsx(Muted, { children: "Too large to preview; open it instead." })) : html ? (_jsx("iframe", { className: "h-[70vh] w-full rounded border border-border bg-white", sandbox: "allow-scripts", src: url, title: file.path })) : !text ? (_jsx(Muted, { children: "Loading\u2026" })) : "error" in text ? (_jsx(ErrorText, { children: text.error })) : "binary" in text ? (_jsx(Muted, { children: "Binary file; open it instead." })) : MARKDOWN.test(file.path) ? (_jsx("div", { className: cn(prose, "border-t border-border pt-2"), children: _jsx(Markdown, { remarkPlugins: [remarkGfm], components: markdownLinks, children: text.text }) })) : (_jsx("pre", { className: "overflow-auto rounded-md border border-border bg-muted px-3 py-2.5 font-mono text-[14px] whitespace-pre", children: text.text }))] }));
}
/** The files of the workitem folder: a list, and a preview of the one picked. */
export function Files({ item, onUnauthorized }) {
    const key = `${item.workspace}/${item.dir}`;
    const { data: files, error } = usePolling(() => api.files(item), 3000, key, onUnauthorized);
    const [picked, setPicked] = useState();
    useEffect(() => setPicked(undefined), [key]);
    const file = files?.find((f) => f.path === picked);
    return (_jsxs("div", { className: cn("grid content-start gap-3", scroll), children: [error && _jsx(ErrorText, { children: error }), !files && !error && _jsx(Muted, { children: "Loading\u2026" }), files && files.length === 0 && _jsx(Muted, { children: "No files." }), files && files.length > 0 && (_jsx("ul", { className: "file-list overflow-clip rounded-lg border border-border", children: files.map((f) => (_jsx("li", { className: "border-border not-first:border-t", children: _jsxs("button", { className: cn("flex w-full cursor-pointer justify-between gap-3 px-2.5 py-1 text-left font-mono text-[14px] hover:bg-primary/8", f.path === picked && "bg-primary/16 hover:bg-primary/16"), onClick: () => setPicked(f.path), children: [_jsx("span", { className: "[overflow-wrap:anywhere]", children: f.path }), _jsx("small", { className: "whitespace-nowrap text-muted-foreground", children: sizeLabel(f.size) })] }) }, f.path))) })), file && _jsx(Preview, { item: item, file: file, onUnauthorized: onUnauthorized })] }));
}
