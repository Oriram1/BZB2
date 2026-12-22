import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { markOnboardingSeen } from "@/lib/onboarding";
import AppEntry from "./AppEntry";

const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth.value }));

const signedIn = (activeRole: string | null, roles: string[] = activeRole ? [activeRole] : [], metadata = {}) =>
  ({ user: { id: "u", user_metadata: metadata }, roles, activeRole, loading: false });

const renderAt = () => render(
  <MemoryRouter initialEntries={["/"]}>
    <Routes>
      <Route path="/" element={<AppEntry />} />
      {["/auth", "/onboarding", "/tasks", "/create-task", "/guardian-consent"].map((path) => (
        <Route key={path} path={path} element={<p>page {path}</p>} />
      ))}
    </Routes>
  </MemoryRouter>,
);

afterEach(() => { cleanup(); localStorage.clear(); });

const guest = { user: null, roles: [], activeRole: null, loading: false };

it("introduces the app to a guest on the first visit", () => {
  auth.value = guest;
  renderAt();
  expect(screen.getByText("page /onboarding")).toBeInTheDocument();
});

it("sends a guest who saw the introduction to the welcome screen", () => {
  markOnboardingSeen();
  auth.value = guest;
  renderAt();
  expect(screen.getByText("page /auth")).toBeInTheDocument();
});

it("does not introduce the app to someone who signed out", () => {
  auth.value = signedIn("bee");
  renderAt();
  cleanup();
  auth.value = guest;
  renderAt();
  expect(screen.getByText("page /auth")).toBeInTheDocument();
});

it("opens the publish screen for a publisher at once, without waiting on the logo", () => {
  auth.value = signedIn("tasker");
  renderAt();
  expect(screen.getByText("page /create-task")).toBeInTheDocument();
});

it("opens the available tasks for a performer", () => {
  auth.value = signedIn("bee");
  renderAt();
  expect(screen.getByText("page /tasks")).toBeInTheDocument();
});

it("waits for the account to load before choosing a screen", () => {
  auth.value = { user: null, roles: [], activeRole: null, loading: true };
  renderAt();
  expect(screen.queryByText(/^page /)).not.toBeInTheDocument();
});

it("takes a publisher sign-up that waits for a parent to the consent screen", () => {
  auth.value = signedIn(null, [], { requested_guardian_flow: true });
  renderAt();
  expect(screen.getByText("page /guardian-consent")).toBeInTheDocument();
});
