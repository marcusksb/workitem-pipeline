import { describe, expect, it } from "vitest";
import { canSend, composerHeight, composerWorkspace } from "./composerState";
describe("composerHeight", () => {
    it("grows with the content", () => {
        expect(composerHeight(120, 1000)).toEqual({ height: 120, scrolls: false });
    });
    it("stops at 40% of the main area and scrolls from there", () => {
        expect(composerHeight(400, 1000)).toEqual({ height: 400, scrolls: false });
        expect(composerHeight(900, 1000)).toEqual({ height: 400, scrolls: true });
    });
    it("never goes below its minimum", () => {
        expect(composerHeight(10, 1000, 48)).toEqual({ height: 48, scrolls: false });
        expect(composerHeight(100, 50, 48)).toEqual({ height: 48, scrolls: true });
    });
});
describe("canSend", () => {
    it("needs text and no request in flight", () => {
        expect(canSend("Split auth", false)).toBe(true);
        expect(canSend("  \n ", false)).toBe(false);
        expect(canSend("Split auth", true)).toBe(false);
    });
});
describe("composerWorkspace", () => {
    it("keeps the picked workspace while it is in view, else takes the first", () => {
        expect(composerWorkspace("b", ["a", "b"])).toBe("b");
        expect(composerWorkspace(undefined, ["a", "b"])).toBe("a");
        expect(composerWorkspace("gone", ["a", "b"])).toBe("a");
    });
});
