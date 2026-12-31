import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import AppEntry from "./AppEntry";

const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth.value }));

const signedIn = (activeRole: string | null, roles: string[] = activeRole ? [activeRole] : [], appMetadata = {}) =>
  ({ user: { id: "u", app_metadata: appMetadata }, roles, activeRole, loading: false });

const renderAt = () => render(
  <MemoryRouter initialEntries={["/"]}>
    <Routes>
      <Route path="/" element={<AppEntry />} />
      {["/auth", "/tasks", "/create-task", "/guardian-consent"].map((path) => (
        <Route key={path} path={path} element={<p>page {path}</p>} />
      ))}
    </Routes>
  </MemoryRouter>,
);

afterEach(cleanup);

const guest = { user: null, roles: [], activeRole: null, loading: false };

it("sends a guest to the welcome screen, also on the first visit", () => {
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

it("ignores a guardian flag the account wrote into its own metadata", () => {
  auth.value = { user: { id: "u", user_metadata: { requested_guardian_flow: true } }, roles: [], activeRole: null, loading: false };
  renderAt();
  expect(screen.getByText("page /tasks")).toBeInTheDocument();
});
