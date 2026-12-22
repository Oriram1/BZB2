import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { onboardingSeen } from "@/lib/onboarding";
import Onboarding from "./Onboarding";

vi.mock("@/components/AuthLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

const WIDTH = 300;
beforeEach(() => {
  localStorage.clear();
  // jsdom has no layout: a page is 300px wide and scrolling lands at once.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(WIDTH);
  HTMLElement.prototype.scrollTo = function (this: HTMLElement, options: ScrollToOptions) {
    Object.defineProperty(this, "scrollLeft", { value: options.left, configurable: true });
    fireEvent.scroll(this);
  } as typeof HTMLElement.prototype.scrollTo;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); Reflect.deleteProperty(HTMLElement.prototype, "scrollTo"); });

const show = () => render(
  <MemoryRouter initialEntries={["/onboarding"]}>
    <Routes>
      <Route path="/onboarding" element={<Onboarding />} />
      <Route path="/auth" element={<p>welcome</p>} />
      <Route path="/tasks" element={<p>tasks</p>} />
    </Routes>
  </MemoryRouter>,
);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("walks through the three steps to the welcome screen, once", () => {
  show();
  expect(screen.getByRole("heading", { level: 2, name: "מפרסמים מטלה" })).toBeInTheDocument();
  press("הבא");
  expect(screen.getByRole("heading", { level: 2, name: "מוצאים עבודה קרוב לבית" })).toBeInTheDocument();
  press("הבא");
  expect(screen.getByRole("status")).toHaveTextContent("שלב 3 מתוך 3");
  expect(screen.getByRole("link", { name: "צפייה במטלות ללא הרשמה" })).toHaveAttribute("href", "/tasks");
  expect(onboardingSeen()).toBe(false);
  press("בואו נתחיל");
  expect(screen.getByText("welcome")).toBeInTheDocument();
  expect(onboardingSeen()).toBe(true);
});

it("can be skipped from the first step", () => {
  show();
  fireEvent.click(screen.getByRole("link", { name: "דילוג" }));
  expect(screen.getByText("welcome")).toBeInTheDocument();
  expect(onboardingSeen()).toBe(true);
});

it("follows a swipe and plays a scene only when it is reached", () => {
  const { container } = show();
  const states = () => [...container.querySelectorAll(".bee-scene")].map((scene) => scene.getAttribute("data-state"));
  expect(states()).toEqual(["active", "pending", "pending"]);
  screen.getByRole("group", { name: "שלבי ההיכרות" }).scrollTo({ left: -WIDTH });
  expect(states()).toEqual(["seen", "active", "pending"]);
  press("שלב 1: מפרסמים מטלה");
  expect(states()).toEqual(["active", "seen", "pending"]);
});
