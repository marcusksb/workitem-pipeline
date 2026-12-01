import { describe, expect, it } from "vitest";
import { toggleTask } from "./boardState";
import { addFollowUp, editFollowUp, parseFollowUps, removeFollowUp } from "./followUpList";

const body = "# T\n\n- [ ] not a follow-up\n\n## Follow-ups\n\n- [ ] one\n  - [x] nested done\n* [X] two\n\n## Other\n\n- [ ] outside\n";

describe("parseFollowUps", () => {
  it("lists open and done task lines of the section only", () => {
    expect(parseFollowUps(body).map(({ text, done }) => [text, done])).toEqual([
      ["one", false],
      ["nested done", true],
      ["two", true],
    ]);
  });
  it("gives bullet offsets that toggleTask accepts", () => {
    const [, nested] = parseFollowUps(body);
    expect(toggleTask(body, nested.offset)).toContain("  - [ ] nested done");
  });
  it("is empty without the section", () => {
    expect(parseFollowUps("# T\n\n- [ ] x\n")).toEqual([]);
  });
  it("handles an empty last section", () => {
    expect(parseFollowUps("# T\n\n## Follow-ups")).toEqual([]);
  });
});

describe("addFollowUp", () => {
  it("creates the section at the end", () => {
    expect(addFollowUp("# T\n\ntext\n", "x")).toBe("# T\n\ntext\n\n## Follow-ups\n\n- [ ] x\n");
  });
  it("appends to the last section", () => {
    expect(addFollowUp("# T\n\n## Follow-ups\n\n- [ ] a\n", "b")).toBe("# T\n\n## Follow-ups\n\n- [ ] a\n- [ ] b\n");
  });
  it("appends before a following heading, keeping the blank line", () => {
    expect(addFollowUp(body, "three")).toBe(body.replace("* [X] two\n", "* [X] two\n- [ ] three\n"));
  });
  it("appends to an empty section", () => {
    expect(addFollowUp("# T\n\n## Follow-ups\n", "a")).toBe("# T\n\n## Follow-ups\n\n- [ ] a\n");
  });
});

describe("editFollowUp", () => {
  it("keeps indent, bullet and checkbox", () => {
    const [, nested, two] = parseFollowUps(body);
    expect(editFollowUp(body, nested.offset, "renamed")).toContain("  - [x] renamed\n");
    expect(editFollowUp(body, two.offset, "2")).toContain("* [X] 2\n");
  });
  it("refuses an offset outside the section", () => {
    expect(editFollowUp(body, body.indexOf("- [ ] not"), "x")).toBeUndefined();
    expect(editFollowUp(body, body.indexOf("- [ ] outside"), "x")).toBeUndefined();
  });
});

describe("removeFollowUp", () => {
  it("deletes only that line", () => {
    const [one] = parseFollowUps(body);
    expect(removeFollowUp(body, one.offset)).toBe(body.replace("- [ ] one\n", ""));
  });
  it("deletes a last line without a newline", () => {
    const text = "## Follow-ups\n\n- [ ] a\n- [ ] b";
    expect(removeFollowUp(text, parseFollowUps(text)[1].offset)).toBe("## Follow-ups\n\n- [ ] a\n");
  });
  it("refuses an offset outside the section", () => {
    expect(removeFollowUp(body, body.indexOf("- [ ] outside"))).toBeUndefined();
  });
});
