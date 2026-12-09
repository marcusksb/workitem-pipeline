import { describe, expect, it } from "vitest";
import { formatCost, formatDuration, formatTokens, resumable } from "./runStats";
describe("run statistics formats", () => {
    it("shortens token counts", () => {
        expect(formatTokens(999)).toBe("999");
        expect(formatTokens(1234)).toBe("1.2k");
        expect(formatTokens(45_678)).toBe("46k");
        expect(formatTokens(2_500_000)).toBe("2.50M");
        expect(formatTokens(9_999)).toBe("10k");
        expect(formatTokens(999_999)).toBe("1.00M");
        expect(formatTokens(9_999_999)).toBe("10.0M");
    });
    it("shows cost in USD, a lower bound, or no price", () => {
        expect(formatCost(1.234)).toBe("$1.23");
        expect(formatCost(0.004)).toBe("<$0.01");
        expect(formatCost(0)).toBe("$0.00");
        expect(formatCost(2, true)).toBe("≥ $2.00");
        expect(formatCost(null)).toBe("no price");
    });
    it("shows durations", () => {
        expect(formatDuration(45)).toBe("45s");
        expect(formatDuration(720)).toBe("12m");
        expect(formatDuration(7500)).toBe("2h 5m");
    });
});
describe("resumable", () => {
    const run = (stage, live = false) => ({ session_id: "s", started: 1, ended: null, stage, live, models: [], total: {} });
    it("offers the newest run when it is over and of the current stage", () => {
        expect(resumable([run("in_development")], "in_development")).toBeDefined();
    });
    it("offers nothing without runs, for a live run, or a run of another stage", () => {
        expect(resumable([], "in_development")).toBeUndefined();
        expect(resumable([run("in_development", true)], "in_development")).toBeUndefined();
        expect(resumable([run("analyze")], "in_development")).toBeUndefined();
        // Only the newest counts.
        expect(resumable([run("analyze"), run("in_development")], "in_development")).toBeUndefined();
    });
});
