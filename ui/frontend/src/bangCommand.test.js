import { describe, expect, it, vi } from "vitest";
import { copyText, findBangCommand } from "./bangCommand";
const find = (rows, y = 0, cols = 80) => findBangCommand(rows, cols, y);
describe("findBangCommand", () => {
    it("finds a single row", () => {
        expect(find(["! gh auth login"])).toEqual({ command: "gh auth login", start: { x: 0, y: 0 }, end: { x: 15, y: 0 } });
    });
    it("handles a bullet and indentation", () => {
        expect(find(["⏺ ! cmd --x"])?.command).toBe("cmd --x");
        expect(find(["    ! cmd"])?.start).toEqual({ x: 4, y: 0 });
    });
    it("joins rows wrapped at word boundaries from any row", () => {
        const rows = ["  ! docker run --rm", "    -v /a:/b", "    image:tag"];
        for (const y of [0, 1, 2]) {
            expect(find(rows, y)).toEqual({ command: "docker run --rm -v /a:/b image:tag", start: { x: 2, y: 0 }, end: { x: 13, y: 2 } });
        }
    });
    it("joins a token broken at the last column without a space", () => {
        const rows = ["! curl https://exa", "  mple.com"];
        expect(find(rows, 0, 18)?.command).toBe("curl https://example.com");
    });
    it("stops at a blank row, a dedent and a following command", () => {
        expect(find(["  ! a", "", "  b"])?.command).toBe("a");
        expect(find(["  ! a", "b"])?.command).toBe("a");
        expect(find(["  ! a", "  ! b"])?.command).toBe("a");
        expect(find(["  ! a", "  ! b"], 1)?.command).toBe("b");
        expect(find(["! a", "text at column zero"])?.command).toBe("a");
    });
    it("does not match a row outside the command", () => {
        expect(find(["  ! a", "", "  b"], 2)).toBeNull();
        expect(find(["  ! a", "b"], 1)).toBeNull();
    });
    it("ignores things that are not a bang command", () => {
        for (const row of ["!important", "a != b", "!", "say ! hello", "! "])
            expect(find([row])).toBeNull();
    });
});
describe("copyText", () => {
    const fakeDocument = () => {
        const area = { value: "", style: {}, select: vi.fn(), remove: vi.fn() };
        const document = { createElement: vi.fn(() => area), execCommand: vi.fn(() => true), body: { append: vi.fn() } };
        return { area, document: document };
    };
    it("uses the clipboard API when there is one", async () => {
        const writeText = vi.fn(async () => { });
        const { document } = fakeDocument();
        await copyText("x", { clipboard: { writeText }, document });
        expect(writeText).toHaveBeenCalledWith("x");
    });
    it("falls back to execCommand without a clipboard or when it rejects", async () => {
        for (const clipboard of [undefined, { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) }]) {
            const { area, document } = fakeDocument();
            await copyText("x y", { clipboard, document });
            expect(area.value).toBe("x y");
            expect(document.execCommand).toHaveBeenCalledWith("copy");
            expect(area.remove).toHaveBeenCalled();
        }
    });
});
