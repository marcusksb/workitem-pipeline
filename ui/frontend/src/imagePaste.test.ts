import { describe, expect, it } from "vitest";
import { canSendWith, imageFiles, withImages } from "./imagePaste";

describe("withImages", () => {
  it("leaves the text alone without images", () => {
    expect(withImages("fix it", [])).toBe("fix it");
  });
  it("adds one line per image after the text", () => {
    expect(withImages("see this\n", ["/w/attachments/a.png", "/w/attachments/b.jpg"])).toBe("see this\nImage: /w/attachments/a.png\nImage: /w/attachments/b.jpg");
  });
  it("sends images alone", () => {
    expect(withImages("  ", ["/w/attachments/a.png"])).toBe("Image: /w/attachments/a.png");
  });
});

describe("canSendWith", () => {
  it("accepts images without text", () => {
    expect(canSendWith("", 1, false, false)).toBe(true);
    expect(canSendWith("Split auth", 0, false, false)).toBe(true);
    expect(canSendWith("  \n ", 0, false, false)).toBe(false);
  });
  it("waits for an upload and for a send in flight", () => {
    expect(canSendWith("hi", 0, false, true)).toBe(false);
    expect(canSendWith("hi", 0, true, false)).toBe(false);
  });
});

describe("imageFiles", () => {
  it("keeps the image types the backend saves only", () => {
    const files = [new File([""], "a.png", { type: "image/png" }), new File([""], "b.txt", { type: "text/plain" }), new File([""], "c.tiff", { type: "image/tiff" })];
    expect(imageFiles(files as unknown as FileList).map((f) => f.name)).toEqual(["a.png"]);
    expect(imageFiles(null)).toEqual([]);
  });
});
