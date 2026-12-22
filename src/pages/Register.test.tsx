import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ageOnDate } from "@/lib/birthDate";
import { markOnboardingSeen } from "@/lib/onboarding";
import { ROUTES } from "@/lib/routes";
import Register from "./Register";

const mocks = vi.hoisted(() => ({ signUp: vi.fn(), geocode: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { signUp: mocks.signUp },
    from: () => ({ select: () => ({ eq: async () => ({ count: 0 }) }) }),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null, roles: [], role: null, activeRole: null, loading: false, refreshUserState: vi.fn() }),
}));
vi.mock("@/lib/roleAgeLimits", () => ({
  useRoleAgeLimits: () => ({ data: { bee: { min_age: 14, max_age: 21 }, tasker: { min_age: 18, max_age: null } }, isError: false }),
  ageRangeText: (limit: { min_age: number }) => `מגיל ${limit.min_age}`,
}));
vi.mock("@/lib/billing", async (original) => ({ ...(await original<object>()), usePlans: () => ({ plans: {}, data: {} }) }));
vi.mock("@/lib/geocodeAddress", () => ({ geocodeAddress: mocks.geocode }));
vi.mock("@/components/tasks/GoogleMapPicker", () => ({ default: () => null }));
vi.mock("@/components/GoogleAuthButton", () => ({ default: ({ role }: { role?: string }) => <p>google:{role ?? "none"}</p> }));
vi.mock("@/components/AuthLayout", () => ({ default: ({ headerTitle, children }: { headerTitle: string; children: React.ReactNode }) => <><h1>{headerTitle}</h1>{children}</> }));

const show = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path={ROUTES.register} element={<Register />} /></Routes>
  </MemoryRouter>,
);
const submit = () => fireEvent.click(screen.getByRole("button", { name: "יצירת חשבון" }));
const error = (field: string) => document.getElementById(`${field}-error`);
const fill = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
const publisher = () => screen.getByRole("radio", { name: "פרסום מטלות" });
const performer = () => screen.getByRole("radio", { name: "ביצוע מטלות" });
/** A birth date that makes the person exactly this old today. */
const bornYearsAgo = (years: number) => {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  const date = `${Number(today.slice(0, 4)) - years}-${today.slice(5).replace("02-29", "02-28")}`;
  expect(ageOnDate(date, today)).toBe(years);
  return date;
};
const fillRest = () => {
  fill("firstName", "דנה"); fill("lastName", "בדיקה"); fill("address", "תל אביב");
  fill("email", " dana@example.test "); fill("phone", "0501234567"); fill("password", "Example!123");
  fireEvent.click(screen.getByRole("radio", { name: "נקבה" }));
  fireEvent.click(document.getElementById("terms")!);
};

beforeEach(() => {
  localStorage.clear();
  markOnboardingSeen();
  mocks.signUp.mockReset();
  mocks.geocode.mockReset().mockResolvedValue({ formattedAddress: "תל אביב", lat: 32, lng: 34 });
});
afterEach(cleanup);

it("asks for the birth date before the role", () => {
  show("/register");
  expect(screen.getByRole("heading", { level: 1, name: "יצירת חשבון" })).toBeInTheDocument();
  expect(screen.getByText("google:none")).toBeInTheDocument();
  expect(publisher()).toBeDisabled();
  expect(performer()).toBeDisabled();
  submit();
  expect(error("age")).toHaveTextContent("חסר תאריך לידה");
  expect(error("role")).toBeNull();
  expect(mocks.signUp).not.toHaveBeenCalled();
});

it.each([
  [14, "bee"], [17, "bee"], [18, "both"], [21, "both"], [22, "tasker"], [40, "tasker"],
])("at %i opens only the allowed roles (%s)", (years, open) => {
  show("/register");
  fill("age", bornYearsAgo(years));
  expect(performer().hasAttribute("disabled")).toBe(open === "tasker");
  expect(publisher().hasAttribute("disabled")).toBe(open === "bee");
  // A single open role is chosen for the person; two are left to them.
  expect(performer()).toHaveAttribute("aria-checked", String(open === "bee"));
  expect(publisher()).toHaveAttribute("aria-checked", String(open === "tasker"));
});

it("asks for a choice when the age allows both roles", () => {
  show("/register");
  fill("age", bornYearsAgo(20));
  submit();
  expect(error("role")).toHaveTextContent("צריך לבחור תפקיד");
  fireEvent.click(performer());
  expect(error("role")).toBeNull();
  expect(performer()).toHaveAttribute("aria-checked", "true");
});

it("drops a chosen role that a corrected birth date no longer allows", () => {
  show("/register");
  fill("age", bornYearsAgo(20));
  fireEvent.click(publisher());
  fill("age", bornYearsAgo(16));
  expect(publisher()).toHaveAttribute("aria-checked", "false");
  expect(performer()).toHaveAttribute("aria-checked", "true");
});

it("explains when no role is open at this age", () => {
  show("/register");
  fill("age", bornYearsAgo(10));
  expect(error("age")).toHaveTextContent("אי אפשר לפתוח חשבון בגיל הזה");
  submit();
  expect(mocks.signUp).not.toHaveBeenCalled();
});

it("offers the other role when the address names one this age cannot have", () => {
  show("/register/tasker");
  fill("age", bornYearsAgo(16));
  expect(error("age")).toHaveTextContent("הגיל לא מתאים לתפקיד הזה");
  fireEvent.click(screen.getByRole("link", { name: "בגיל הזה אפשר להירשם לביצוע מטלות" }));
  expect(screen.getByRole("heading", { level: 1, name: "יצירת חשבון לביצוע מטלות" })).toBeInTheDocument();
  expect(error("age")).toBeNull();
  expect(screen.getByText("google:bee")).toBeInTheDocument();
});

it("sends one sign-up even when submit is pressed again while the address is looked up", async () => {
  let found: (value: null) => void = () => {};
  mocks.geocode.mockReturnValue(new Promise((resolve) => { found = resolve; }));
  mocks.signUp.mockResolvedValue({ data: { user: null, session: null }, error: { message: "Database error saving new user" } });
  show("/register");
  fill("age", bornYearsAgo(30));
  fillRest();
  const form = document.querySelector("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(mocks.geocode).toHaveBeenCalledTimes(1);
  found(null);
  await waitFor(() => expect(error("form")).toHaveTextContent("לא ניתן ליצור חשבון עם הפרטים האלה"));
  expect(mocks.signUp).toHaveBeenCalledTimes(1);
  expect(mocks.signUp.mock.calls[0][0]).toMatchObject({ email: "dana@example.test", options: { data: { app_role: "tasker" } } });
  await waitFor(() => expect(screen.getByRole("button", { name: "יצירת חשבון" })).toBeEnabled());
});

it("shows a refused password beside the password field", async () => {
  mocks.signUp.mockResolvedValue({ data: { user: null, session: null }, error: { message: "Password is compromised" } });
  show("/register/worker");
  fill("age", bornYearsAgo(16));
  fillRest();
  submit();
  await waitFor(() => expect(error("password")).toHaveTextContent("אינה בטוחה לשימוש"));
  expect(error("form")).toBeNull();
});

it.each([
  ["/register/worker", "bee"],
  ["/register/bee", "bee"],
  ["/register/tasker", "tasker"],
  ["/register/proposer", "tasker"],
])("does not ask again when %s already names the role", (path, role) => {
  show(path);
  expect(screen.queryByRole("radio", { name: "פרסום מטלות" })).not.toBeInTheDocument();
  expect(screen.getByText(`google:${role}`)).toBeInTheDocument();
});

const introduction = () => screen.queryByRole("heading", { level: 1, name: "היכרות עם BZB" });
const skip = () => fireEvent.click(screen.getByRole("button", { name: "דילוג" }));

it("introduces BZB before the form when the address is a publisher's, once", () => {
  localStorage.clear();
  show("/register/tasker");
  expect(introduction()).toBeInTheDocument();
  skip();
  expect(introduction()).toBeNull();
  expect(document.getElementById("age")).toBeInTheDocument();
  cleanup();
  show("/register/tasker");
  expect(introduction()).toBeNull();
});

it("introduces BZB once the birth date makes a publisher, and keeps what was typed", () => {
  localStorage.clear();
  show("/register");
  fill("firstName", "דנה");
  fill("age", bornYearsAgo(30));
  expect(introduction()).toBeNull();
  fireEvent.blur(document.getElementById("age")!);
  expect(introduction()).toBeInTheDocument();
  skip();
  expect(document.getElementById("firstName")).toHaveValue("דנה");
  expect(document.getElementById("age")).toHaveValue(bornYearsAgo(30));
});

it("does not introduce BZB to a performer", () => {
  localStorage.clear();
  show("/register/worker");
  fill("age", bornYearsAgo(16));
  fireEvent.blur(document.getElementById("age")!);
  expect(introduction()).toBeNull();
});
