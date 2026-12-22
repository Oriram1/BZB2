import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Login from "./Login";

const mocks = vi.hoisted(() => ({ signIn: vi.fn(), reset: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signInWithPassword: mocks.signIn, resetPasswordForEmail: mocks.reset, getUser: async () => ({ data: { user: { id: "u" } } }) } },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null, roles: [], loading: false }) }));
vi.mock("@/lib/activityLog", () => ({ logUserActivity: vi.fn() }));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/AuthLayout", () => ({ default: ({ title, children }: { title: string; children: React.ReactNode }) => <><h1>{title}</h1>{children}</> }));

const show = (state?: unknown) => render(
  <MemoryRouter initialEntries={[{ pathname: "/login", state }]}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/task/:id" element={<p>task page</p>} />
      <Route path="/" element={<p>front door</p>} />
    </Routes>
  </MemoryRouter>,
);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: "התחברות" }));
const fill = () => { type("כתובת אימייל", " dana@example.test "); type("סיסמה", "Example!123"); };

beforeEach(() => { mocks.signIn.mockReset().mockResolvedValue({ error: null }); mocks.reset.mockReset().mockResolvedValue({ error: null }); });
afterEach(cleanup);

it("reports missing and malformed details beside their fields without calling the server", () => {
  show();
  submit();
  expect(document.getElementById("email-error")).toHaveTextContent("חסרה כתובת אימייל");
  expect(document.getElementById("password-error")).toHaveTextContent("חסרה סיסמה");
  type("כתובת אימייל", "dana@");
  submit();
  expect(document.getElementById("email-error")).toHaveTextContent("לא נראית תקינה");
  expect(mocks.signIn).not.toHaveBeenCalled();
});

it("shows wrong credentials in the form and lets the person try again", async () => {
  mocks.signIn.mockResolvedValue({ error: { message: "Invalid login credentials" } });
  show();
  fill();
  submit();
  await waitFor(() => expect(document.getElementById("login-error")).toHaveTextContent("האימייל או הסיסמה לא נכונים"));
  expect(screen.getByRole("button", { name: "התחברות" })).toBeEnabled();
});

it("signs in once on a double submit and returns to the page the guest came from", async () => {
  show({ from: "/task/7" });
  expect(screen.getByText(/כדי להמשיך צריך להתחבר/)).toBeInTheDocument();
  fill();
  submit();
  fireEvent.submit(document.querySelector("form")!);
  expect(await screen.findByText("task page")).toBeInTheDocument();
  expect(mocks.signIn).toHaveBeenCalledTimes(1);
  expect(mocks.signIn).toHaveBeenCalledWith({ email: "dana@example.test", password: "Example!123" });
});

it("never returns to another site", async () => {
  show({ from: "//evil.example" });
  fill();
  submit();
  expect(await screen.findByText("front door")).toBeInTheDocument();
});

it("needs a valid address before sending a reset link, then confirms without saying the account exists", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "שכחתי סיסמה" }));
  expect(document.getElementById("email-error")).toBeInTheDocument();
  expect(mocks.reset).not.toHaveBeenCalled();
  type("כתובת אימייל", "dana@example.test");
  fireEvent.click(screen.getByRole("button", { name: "שכחתי סיסמה" }));
  expect(await screen.findByRole("status")).toHaveTextContent("אם יש חשבון עם הכתובת הזו");
});
