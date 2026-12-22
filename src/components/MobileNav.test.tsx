import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FloatingNavTrigger } from "./MobileNav";
import { NavDrawerProvider, useRegisterHeader } from "./NavDrawerContext";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const Header = () => { useRegisterHeader(); return null; };
const app = (header: boolean) => <NavDrawerProvider>{header && <Header />}<FloatingNavTrigger /></NavDrawerProvider>;
const menu = () => screen.queryByRole("button", { name: "פתיחת תפריט" });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("never flashes a menu button while a screen with a header is loading", () => {
  const { rerender } = render(app(false));
  act(() => { vi.advanceTimersByTime(900); });
  expect(menu()).toBeNull();
  rerender(app(true));
  act(() => { vi.advanceTimersByTime(5000); });
  expect(menu()).toBeNull();
  // Leaving for the next screen starts the wait again.
  rerender(app(false));
  expect(menu()).toBeNull();
});

it("still offers the menu on a screen that has no header", () => {
  render(app(false));
  act(() => { vi.advanceTimersByTime(1000); });
  expect(menu()).toBeInTheDocument();
});
