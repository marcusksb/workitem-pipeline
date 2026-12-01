import { describe, expect, it } from "vitest";
import { cellWidth, isRawCopy, type Row, unwrapRows } from "./terminalCopy";

// Whole rows, all selected.
const rows = (...lines: string[]): Row[] => lines.map((text) => ({ text, selected: text, wrapped: false }));
const pad = (text: string, width: number) => text + "x".repeat(width - text.length);

describe("unwrapRows", () => {
  it("joins a row whose next word would not have fit, dropping the continuation indent", () => {
    const long = pad("⏺ The line ", 105);
    expect(unwrapRows(rows(long, "  was just wrapped here."), 107)).toBe(`${long} was just wrapped here.`);
  });

  it("keeps the break before and after an empty line", () => {
    const long = pad("a ", 105);
    expect(unwrapRows(rows(long, "", "  next paragraph"), 107)).toBe(`${long}\n\n  next paragraph`);
    expect(unwrapRows(rows(pad("b ", 93), ""), 107)).toBe(`${pad("b ", 93)}\n`);
  });

  it("keeps short lines and list items apart", () => {
    expect(unwrapRows(rows("- one", "- two", "short line", "another"), 80)).toBe("- one\n- two\nshort line\nanother");
  });

  it("keeps the break when the next word would have fit", () => {
    const line = pad("x ", 70);
    expect(unwrapRows(rows(line, "fits"), 80)).toBe(`${line}\nfits`);
  });

  it("joins a code line that ends near the edge (the known false join)", () => {
    const code = pad("const value = ", 78);
    expect(unwrapRows(rows(code, "return value;"), 80)).toBe(`${code} return value;`);
  });

  it("joins rows xterm wrapped itself with nothing", () => {
    expect(unwrapRows([{ text: "abc", selected: "abc", wrapped: false }, { text: "def", selected: "def", wrapped: true }], 3)).toBe("abcdef");
  });

  it("counts wide characters as two cells", () => {
    const cjk = "漢".repeat(39); // 78 cells, 39 characters
    expect(unwrapRows(rows(cjk, "next"), 80)).toBe(`${cjk} next`);
    expect(unwrapRows(rows("a".repeat(39), "next"), 80)).toBe(`${"a".repeat(39)}\nnext`);
  });

  it("decides on whole rows when the selection starts or ends inside one", () => {
    const long = pad("The line ", 105);
    const selection: Row[] = [
      { text: long, selected: long.slice(100), wrapped: false },
      { text: "  was just wrapped here.", selected: "  was just", wrapped: false },
    ];
    expect(unwrapRows(selection, 107)).toBe(`${long.slice(100)} was just`);
  });

  it("gives xterm's own text with cols Infinity", () => {
    expect(unwrapRows(rows(pad("a ", 105) + "  ", "  b"), Infinity)).toBe(`${pad("a ", 105)}\n  b`);
  });
});

describe("cellWidth", () => {
  it("counts wide characters and emoji twice", () => {
    expect(cellWidth("ab")).toBe(2);
    expect(cellWidth("日本")).toBe(4);
    expect(cellWidth("🙂")).toBe(2);
  });
});

const key = (mods: { ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean }, code = "KeyC") => ({
  code,
  ctrlKey: !!mods.ctrl,
  shiftKey: !!mods.shift,
  altKey: !!mods.alt,
  metaKey: !!mods.meta,
});

describe("isRawCopy", () => {
  it("is Alt+Cmd+C on a Mac and Alt+Ctrl+C elsewhere", () => {
    expect(isRawCopy(key({ alt: true, meta: true }), true)).toBe(true);
    expect(isRawCopy(key({ alt: true, ctrl: true }), false)).toBe(true);
    expect(isRawCopy(key({ alt: true, ctrl: true }), true)).toBe(false);
    expect(isRawCopy(key({ alt: true, meta: true }), false)).toBe(false);
  });

  it("leaves plain copy and other keys alone", () => {
    expect(isRawCopy(key({ meta: true }), true)).toBe(false);
    expect(isRawCopy(key({ ctrl: true }), false)).toBe(false);
    expect(isRawCopy(key({ alt: true, meta: true, shift: true }), true)).toBe(false);
    expect(isRawCopy(key({ alt: true, meta: true }, "KeyV"), true)).toBe(false);
  });
});
