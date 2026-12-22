import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RoleSwitchNotice } from "./RoleSwitchNotice";
import { showRoleNotice } from "@/lib/roleNotice";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("names the new role and closes by itself", () => {
  render(<RoleSwitchNotice />);
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  act(() => showRoleNotice("tasker"));
  expect(screen.getByRole("status")).toHaveTextContent("עברתם לתפקיד מציע מטלות");
  act(() => { vi.advanceTimersByTime(2500); });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("closes early on a tap", () => {
  render(<RoleSwitchNotice />);
  act(() => showRoleNotice("bee"));
  expect(screen.getByRole("status")).toHaveTextContent("עברתם לתפקיד מבצע מטלות");
  fireEvent.click(document.body);
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});
