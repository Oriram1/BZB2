import { beforeEach, expect, it, vi } from "vitest";

type Options = { path?: string; search?: string; hash?: string; visible?: boolean; reduced?: boolean; navType?: string };

const fakeWindow = ({ path = "/", search = "", hash = "", visible = true, reduced = false, navType = "navigate" }: Options = {}) => ({
  location: { pathname: path, search, hash },
  document: { visibilityState: visible ? "visible" : "hidden" },
  matchMedia: () => ({ matches: reduced }),
  performance: { getEntriesByType: () => [{ type: navType }] },
}) as unknown as Window;

/** A fresh module each time: "already played" lives in module state and sessionStorage. */
const load = async () => {
  vi.resetModules();
  return import("./BzbIntro");
};

beforeEach(() => window.sessionStorage.clear());

it("plays on the first opening of the front door", async () => {
  const { shouldPlayIntro } = await load();
  expect(shouldPlayIntro(fakeWindow())).toBe(true);
});

it("plays once per tab session: not again after a refresh or a second visit", async () => {
  const first = await load();
  expect(first.shouldPlayIntro(fakeWindow())).toBe(true);
  expect(first.shouldPlayIntro(fakeWindow())).toBe(false);
  const afterRefresh = await load();
  expect(afterRefresh.shouldPlayIntro(fakeWindow())).toBe(false);
});

it("still plays only once when sessionStorage is blocked", async () => {
  const { shouldPlayIntro } = await load();
  const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  expect(shouldPlayIntro(fakeWindow())).toBe(true);
  expect(shouldPlayIntro(fakeWindow())).toBe(false);
  spy.mockRestore();
  vi.restoreAllMocks();
});

it.each<[string, Options]>([
  ["a direct link to another screen", { path: "/tasks" }],
  ["an email or OAuth callback", { hash: "#access_token=x" }],
  ["a return with query parameters", { search: "?code=x" }],
  ["a Back/Forward step", { navType: "back_forward" }],
  ["a hidden tab", { visible: false }],
  ["reduced motion", { reduced: true }],
])("skips %s and marks the opening handled", async (_label, options) => {
  const { shouldPlayIntro } = await load();
  expect(shouldPlayIntro(fakeWindow(options))).toBe(false);
  expect(shouldPlayIntro(fakeWindow())).toBe(false);
});

it("maps time to frames at 16 FPS and runs out of frames by 2250ms", async () => {
  const { frameAt, INTRO_MS } = await load();
  expect(frameAt(0)).toBe(0);
  expect(frameAt(62)).toBe(0);
  expect(frameAt(63)).toBe(1);
  expect(frameAt(2_187)).toBe(34);
  expect(frameAt(INTRO_MS)).toBe(36);
});
