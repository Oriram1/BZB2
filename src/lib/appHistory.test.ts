import { expect, it } from "vitest";
import { hasPreviousAppScreen } from "./appHistory";

it("has a previous screen only after an in-app step", () => {
  expect(hasPreviousAppScreen({ idx: 0 })).toBe(false);
  expect(hasPreviousAppScreen({ idx: 2 })).toBe(true);
});

it("treats a page with no router state as the first screen", () => {
  expect(hasPreviousAppScreen(null)).toBe(false);
  expect(hasPreviousAppScreen({})).toBe(false);
});
