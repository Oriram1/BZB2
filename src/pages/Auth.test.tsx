import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import Auth from "./Auth";

const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth.value }));
vi.mock("@/components/AuthLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

const show = (value: Record<string, unknown>) => {
  auth.value = value;
  render(
    <MemoryRouter initialEntries={["/auth"]}>
      <Routes>
        <Route path="/auth" element={<Auth />} />
        <Route path="/" element={<p>front door</p>} />
      </Routes>
    </MemoryRouter>,
  );
};
const welcome = () => screen.queryByRole("heading", { level: 1 });

afterEach(cleanup);

it("welcomes a guest", () => {
  show({ user: null, loading: false });
  expect(welcome()).toHaveTextContent("ברוכים הבאים ל-BZB");
});

it("fetches Google's sign-in ahead of the screens that show its button", () => {
  show({ user: null, loading: false });
  expect(document.querySelector('script[src="https://accounts.google.com/gsi/client"]')).not.toBeNull();
});

it("sends someone who is signed in past the welcome screen", () => {
  show({ user: { id: "u" }, loading: false });
  expect(screen.getByText("front door")).toBeInTheDocument();
});

it("does not flash the welcome screen while the account loads", () => {
  show({ user: null, loading: true });
  expect(welcome()).toBeNull();
  expect(screen.queryByText("front door")).toBeNull();
});

it("keeps the parents' information closed until it is asked for", () => {
  show({ user: null, loading: false });
  expect(screen.queryByText(/אין צורך לפתוח חשבון נפרד/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "מידע להורים" }));
  expect(screen.getByRole("dialog", { name: "מידע להורים" })).toHaveTextContent("אין צורך לפתוח חשבון נפרד");
  fireEvent.click(screen.getByRole("button", { name: "הבנתי" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
