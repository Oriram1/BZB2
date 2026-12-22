import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import InstallPrompt from "./InstallPrompt";

const upsert = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }));
const user = vi.hoisted(() => ({ id: "u" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => true }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }), upsert }) },
}));

const safari = (version: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Mobile/15E148 Safari/604.1`;
const show = (path: string, version = "26.1") => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(safari(version));
  render(<MemoryRouter initialEntries={[path]}><InstallPrompt /></MemoryRouter>);
};
const openSteps = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "איך מוסיפים?" }));
  return within(screen.getByRole("dialog", { name: "הוספת BZB למסך הבית" })).getAllByRole("listitem");
};

beforeEach(() => { upsert.mockClear(); localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("starts from the three dots on Safari 26, where Share is hidden", async () => {
  show("/tasks");
  const steps = await openSteps();
  expect(steps).toHaveLength(4);
  expect(within(steps[0]).getByRole("img", { name: "שלוש נקודות" })).toBeInTheDocument();
});

it("starts from Share on an older Safari", async () => {
  show("/tasks", "17.5");
  const steps = await openSteps();
  expect(steps).toHaveLength(3);
  expect(steps[0]).toHaveTextContent("שיתוף בסרגל הדפדפן");
});

it("returns to the small card when the steps are closed, and remembers an answer", async () => {
  show("/tasks");
  await openSteps();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(upsert).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "לא עכשיו" }));
  expect(screen.queryByText("BZB גם במסך הבית")).toBeNull();
  expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "u", dismiss_count: 1 }));
});

it("stays off screens that have their own button at the bottom", async () => {
  show("/task/1");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByText("BZB גם במסך הבית")).toBeNull();
});
