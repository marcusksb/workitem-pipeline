import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal as XTerm } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import { terminalUrl } from "./api";
import { copyText, findBangCommand } from "./bangCommand";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { isBrowserTabShortcut } from "./terminalKeys";
/** xterm.js attached to the item's tmux session. Unmounting detaches; the agent keeps running.
 *  tmux repaints in place, so xterm has no scrollback; the scrollbar drives tmux's history instead,
 *  unless the program in the pane takes the mouse. */
export function Terminal({ path }) {
    const container = useRef(null);
    const track = useRef(null);
    const scrollTo = useRef(() => { });
    const [scrollback, setScrollback] = useState({ history: 0, position: 0 });
    const [rows, setRows] = useState(24);
    const [bang, setBang] = useState(null);
    const runBang = useRef(() => { });
    const focusTerm = useRef(() => { });
    useEffect(() => {
        const term = new XTerm({ cursorBlink: true, fontFamily: "Menlo, monospace", fontSize: 15, scrollback: 0 });
        const fit = new FitAddon();
        term.loadAddon(fit);
        term.loadAddon(new WebLinksAddon());
        term.open(container.current);
        focusTerm.current = () => term.focus();
        fit.fit();
        setRows(term.rows);
        const socket = new WebSocket(terminalUrl(path, term.cols, term.rows));
        socket.binaryType = "arraybuffer";
        const encoder = new TextEncoder();
        const sendSize = () => {
            if (socket.readyState === WebSocket.OPEN) {
                socket.send(JSON.stringify({ cols: term.cols, rows: term.rows }));
            }
        };
        let latest = { history: 0, position: 0 };
        let frame = 0;
        let exact = 0; // position with the fraction that small trackpad deltas add up to
        let lastLocal = 0;
        scrollTo.current = (line) => {
            exact = Math.max(0, Math.min(latest.history, line));
            lastLocal = Date.now();
            const position = Math.round(exact);
            if (position === latest.position)
                return;
            latest = { ...latest, position };
            setScrollback(latest);
            // At most one request per frame; wheel and drag events arrive faster than tmux can follow.
            if (frame === 0) {
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    if (socket.readyState === WebSocket.OPEN)
                        socket.send(JSON.stringify({ scroll: latest.position }));
                });
            }
        };
        socket.onmessage = (event) => {
            if (typeof event.data === "string") {
                const next = JSON.parse(event.data);
                // The poll can report a position older than the one just requested; keep ours meanwhile.
                if (Date.now() - lastLocal < 500)
                    next.position = latest.position;
                else
                    exact = next.position;
                latest = next;
                setScrollback(latest);
            }
            else {
                term.write(new Uint8Array(event.data));
            }
        };
        const lineHeight = () => container.current.clientHeight / term.rows;
        term.attachCustomWheelEventHandler((event) => {
            // A full-screen program that tracks the mouse (Claude Code does) scrolls itself and leaves
            // tmux no history, so xterm passes the wheel through tmux to it.
            if (term.modes.mouseTrackingMode !== "none")
                return true;
            const lines = event.deltaMode === 0 ? event.deltaY / lineHeight() : event.deltaMode === 1 ? event.deltaY : event.deltaY * term.rows;
            scrollTo.current(exact - lines);
            return false;
        });
        // Shift+PageUp/PageDown scroll history; browser tab shortcuts (Ctrl+Tab, Ctrl+PageUp/PageDown)
        // go to the browser, since xterm would send and cancel them; other keys go to the agent.
        term.attachCustomKeyEventHandler((event) => {
            if (isBrowserTabShortcut(event))
                return false;
            if (event.type !== "keydown" || !event.shiftKey || (event.key !== "PageUp" && event.key !== "PageDown"))
                return true;
            scrollTo.current(exact + (event.key === "PageUp" ? 1 : -1) * Math.max(1, term.rows - 1));
            return false;
        });
        let touchY = null;
        const screen = container.current;
        const onTouchStart = (event) => (touchY = event.touches[0].clientY);
        const onTouchMove = (event) => {
            if (touchY === null)
                return;
            const y = event.touches[0].clientY;
            scrollTo.current(exact + (y - touchY) / lineHeight());
            touchY = y;
            event.preventDefault();
        };
        screen.addEventListener("touchstart", onTouchStart, { passive: true });
        screen.addEventListener("touchmove", onTouchMove, { passive: false });
        // Claude Code prints `! <command>` for the user to run; make it clickable (Run or Copy).
        const links = term.registerLinkProvider({
            provideLinks(line, callback) {
                const buffer = term.buffer.active;
                const lines = Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i)?.translateToString(true) ?? "");
                const found = findBangCommand(lines, term.cols, line - 1);
                if (!found)
                    return callback(undefined);
                callback([
                    {
                        text: found.command,
                        range: { start: { x: found.start.x + 1, y: found.start.y + 1 }, end: { x: found.end.x, y: found.end.y + 1 } },
                        activate: (event) => setBang({ command: found.command, x: event.clientX, y: event.clientY }),
                    },
                ]);
            },
        });
        // `!` goes alone so Claude Code enters bash mode instead of reading a pasted chunk, and Enter
        // goes alone so a long command is not taken as a paste containing a newline.
        runBang.current = (command) => {
            const send = (text) => socket.readyState === WebSocket.OPEN && socket.send(encoder.encode(text));
            send("!");
            setTimeout(() => send(command), 50);
            setTimeout(() => send("\r"), 100);
        };
        socket.onclose = () => term.write("\r\n[disconnected]\r\n");
        term.onData((data) => {
            if (socket.readyState === WebSocket.OPEN)
                socket.send(encoder.encode(data));
        });
        const observer = new ResizeObserver(() => {
            fit.fit();
            setRows(term.rows);
            sendSize();
        });
        observer.observe(container.current);
        term.focus();
        return () => {
            links.dispose();
            cancelAnimationFrame(frame);
            observer.disconnect();
            screen.removeEventListener("touchstart", onTouchStart);
            screen.removeEventListener("touchmove", onTouchMove);
            socket.close();
            term.dispose();
        };
    }, [path]);
    // Thumb size and offset as fractions of the track; position 0 is the live bottom.
    const total = scrollback.history + rows;
    const thumb = rows / total;
    const top = (1 - scrollback.position / Math.max(1, scrollback.history)) * (1 - thumb);
    const dragTo = (event) => {
        const box = track.current.getBoundingClientRect();
        const fraction = (event.clientY - box.top - (thumb * box.height) / 2) / (box.height * (1 - thumb));
        scrollTo.current((1 - Math.max(0, Math.min(1, fraction))) * scrollback.history);
    };
    return (_jsxs("div", { className: "terminal", children: [_jsx("div", { className: "terminal-screen", ref: container }), scrollback.history > 0 && (_jsx("div", { className: "terminal-scrollbar", ref: track, onPointerDown: (event) => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    dragTo(event);
                }, onPointerMove: (event) => event.buttons === 1 && dragTo(event), children: _jsx("div", { className: "terminal-thumb", style: { height: `${thumb * 100}%`, top: `${top * 100}%` } }) })), _jsxs(DropdownMenu, { open: bang !== null, onOpenChange: (open) => !open && setBang(null), children: [_jsx(DropdownMenuTrigger, { asChild: true, children: _jsx("span", { className: "fixed size-0", style: { left: bang?.x ?? 0, top: bang?.y ?? 0 } }) }), _jsxs(DropdownMenuContent, { align: "start", onCloseAutoFocus: (event) => {
                            event.preventDefault();
                            focusTerm.current();
                        }, children: [_jsx("div", { className: "max-w-[28rem] truncate px-2 py-1 font-mono text-xs text-muted-foreground", title: bang?.command, children: bang?.command }), _jsx(DropdownMenuItem, { onSelect: () => bang && runBang.current(bang.command), children: "Run in session" }), _jsx(DropdownMenuItem, { onSelect: () => bang && void copyText(bang.command), children: "Copy" })] })] })] }));
}
