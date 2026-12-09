import { describe, expect, it } from "vitest";
import { MAX_ATTACHMENT_BYTES, addFiles, attachmentError, canSend, composerHeight, composerWorkspace, formatSize } from "./composerState";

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

const file = (name: string, size = 3, lastModified = 1) => new File(["x".repeat(size)], name, { lastModified });

describe("addFiles", () => {
  it("appends new files and skips one already attached", () => {
    const a = file("a.png");
    const files = addFiles([a], [file("a.png"), file("b.txt"), file("a.png", 4)]);
    expect(files.map((f) => [f.name, f.size])).toEqual([["a.png", 3], ["b.txt", 3], ["a.png", 4]]);
  });
});

describe("attachmentError", () => {
  it("refuses files over the limit together", () => {
    expect(attachmentError([])).toBeUndefined();
    expect(attachmentError([file("a", MAX_ATTACHMENT_BYTES)])).toBeUndefined();
    expect(attachmentError([file("a", MAX_ATTACHMENT_BYTES), file("b", 1)])).toMatch(/limit is 24 MB/);
  });
  it("keeps the send button off while they are too large", () => {
    expect(canSend("Plan", false, [file("a", MAX_ATTACHMENT_BYTES + 1)])).toBe(false);
  });
});

describe("formatSize", () => {
  it("reads like a person writes it", () => {
    expect(formatSize(812)).toBe("812 B");
    expect(formatSize(14 * 1024)).toBe("14 KB");
    expect(formatSize(3.2 * 1024 * 1024)).toBe("3.2 MB");
    expect(formatSize(24 * 1024 * 1024)).toBe("24 MB");
  });
});
