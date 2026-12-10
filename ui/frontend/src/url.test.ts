import { describe, expect, it } from "vitest";
import { readRoute, routeHash } from "./url";

describe("readRoute", () => {
  it("parses item, item with tab, and percent-encoded segments", () => {
    expect(readRoute("#app/x-1")).toEqual({ item: { workspace: "app", dir: "x-1" } });
    expect(readRoute("#app/x-1/agent")).toEqual({
      item: { workspace: "app", dir: "x-1" },
      tab: "agent",
    });
    expect(readRoute("#app/x-1/follow-ups")).toEqual({ item: { workspace: "app", dir: "x-1" }, tab: "follow-ups" });
    expect(readRoute("#app/x-1/costs")).toEqual({ item: { workspace: "app", dir: "x-1" }, tab: "costs" });
    expect(readRoute("#app/x-1/children")).toEqual({ item: { workspace: "app", dir: "x-1" }, tab: "children" });
    expect(readRoute("#my%20proj/a%2Fb/files")).toEqual({
      item: { workspace: "my proj", dir: "a/b" },
      tab: "files",
    });
  });

  it("reads the old terminal tab as the agent tab", () => {
    expect(readRoute("#app/x-1/terminal")).toEqual({ item: { workspace: "app", dir: "x-1" }, tab: "agent" });
    expect(routeHash({ item: { workspace: "app", dir: "x-1" }, tab: "agent" })).toBe("#app/x-1/agent");
  });

  it("reads the board, with or without an item", () => {
    expect(readRoute("#?board=research")).toEqual({ board: "research" });
    expect(readRoute("#app/x-1/pr?board=my%20board")).toEqual({ item: { workspace: "app", dir: "x-1" }, tab: "pr", board: "my board" });
  });

  it("reads the workspace filter next to the board", () => {
    expect(readRoute("#?workspace=my%20proj")).toEqual({ workspace: "my proj" });
    expect(readRoute("#app/x-1?workspace=app&board=research")).toEqual({ item: { workspace: "app", dir: "x-1" }, workspace: "app", board: "research" });
  });

  it("yields an empty route for the empty, incomplete, or malformed hash", () => {
    expect(readRoute("")).toEqual({});
    expect(readRoute("#")).toEqual({});
    expect(readRoute("#only-workspace")).toEqual({});
    expect(readRoute("#app/x/nope")).toEqual({ item: { workspace: "app", dir: "x" } });
    expect(readRoute("#token=abc")).toEqual({});
  });
});

describe("routeHash", () => {
  it("round-trips routes and encodes special characters", () => {
    expect(routeHash({ item: { workspace: "app", dir: "x-1" } })).toBe("#app/x-1");
    expect(routeHash({ item: { workspace: "app", dir: "x-1" }, tab: "pr" })).toBe("#app/x-1/pr");
    const hash = routeHash({ item: { workspace: "my proj", dir: "a/b" }, tab: "brief" });
    expect(readRoute(hash)).toEqual({ item: { workspace: "my proj", dir: "a/b" }, tab: "brief" });
  });

  it("maps an empty route to no hash", () => {
    expect(routeHash({})).toBe("");
  });

  it("keeps the board with and without an item", () => {
    expect(routeHash({ board: "research" })).toBe("#?board=research");
    const route = { item: { workspace: "app", dir: "x-1" }, tab: "pr" as const, board: "my board" };
    expect(readRoute(routeHash(route))).toEqual(route);
  });

  it("keeps the workspace unless the item or plan already names it", () => {
    expect(routeHash({ workspace: "app" })).toBe("#?workspace=app");
    expect(routeHash({ item: { workspace: "a b", dir: "x-1" }, workspace: "a b", board: "research" })).toBe("#a%20b/x-1?board=research");
    expect(routeHash({ plan: { workspace: "app", id: "0a1b2c" }, workspace: "app" })).toBe("#?plan=app%2F0a1b2c");
    const route = { item: { workspace: "a b", dir: "x-1" }, workspace: "web", board: "research" };
    expect(readRoute(routeHash(route))).toEqual(route);
  });

  it("keeps an open plan, even when its workspace name has a slash", () => {
    const route = { workspace: "app", plan: { workspace: "team/app", id: "0a1b2c" } };
    expect(readRoute(routeHash(route))).toEqual(route);
    expect(readRoute("#?plan=app%2F")).toEqual({});
    expect(readRoute("#?plan=abc")).toEqual({});
  });
});

describe("page=active", () => {
  it("round-trips next to a workspace and an item", () => {
    const route = { item: { workspace: "app", dir: "x-1" }, tab: "follow-ups" as const, activeItems: true };
    expect(routeHash(route)).toBe("#app/x-1/follow-ups?page=active");
    expect(readRoute(routeHash(route))).toEqual(route);
    expect(readRoute("#?workspace=app&page=active")).toEqual({ workspace: "app", activeItems: true });
  });
});
