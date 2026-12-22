import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import GoogleAuthButton from "./GoogleAuthButton";

const google = vi.hoisted(() => ({ ready: undefined as (() => void) | undefined }));
vi.mock("@/lib/googleAuth", () => ({
  consumeGoogleSignupRole: vi.fn(),
  startGoogleAuth: (_role: unknown, _container: unknown, options: { onReady: () => void }) => {
    google.ready = options.onReady;
    return new Promise(() => undefined);
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ fetchUserRoles: vi.fn() }));
vi.mock("@/components/AddRoleDialog", () => ({ AddRoleDialog: () => null }));

afterEach(() => { cleanup(); vi.useRealTimers(); });

it("says that Google is still loading only when the wait is noticeable", () => {
  vi.useFakeTimers();
  render(<MemoryRouter><GoogleAuthButton /></MemoryRouter>);
  const button = screen.getByRole("button");
  expect(button).toHaveTextContent("התחברות עם Google");
  act(() => { vi.advanceTimersByTime(700); });
  expect(button).toBeDisabled();
  expect(button).toHaveTextContent("Google בטעינה, עוד רגע...");
  act(() => google.ready?.());
  expect(button).toBeEnabled();
  expect(button).toHaveTextContent("התחברות עם Google");
});
