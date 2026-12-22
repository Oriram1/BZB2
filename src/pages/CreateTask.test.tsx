import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import CreateTask from "./CreateTask";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
vi.mock("@/lib/taskFees", () => ({ useTaskFees: () => null, feeText: () => "" }));
vi.mock("@/lib/taskBilling", () => ({
  fetchPublishQuote: async () => null, payTaskOnce: vi.fn(), startTaskCardSetup: vi.fn(), TASK_DRAFT_KEY: "test-draft",
}));
const policy = vi.hoisted(() => ({ assistantEnabled: false }));
vi.mock("../../supabase/functions/_shared/aiPolicy", () => policy);
afterEach(() => { policy.assistantEnabled = false; });
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock("@/components/PageHeader", () => ({ default: ({ onBack }: { onBack?: () => void }) => <button onClick={onBack}>חזרה למסך הקודם</button> }));
vi.mock("@/components/tasks/GoogleMapPicker", () => ({ default: () => null }));
afterEach(cleanup);

it("keeps the assistant text when returning from the self-filling form", () => {
  policy.assistantEnabled = true;
  render(<MemoryRouter><CreateTask /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText("תיאור המטלה"), { target: { value: "צריך עזרה בגינה" } });
  fireEvent.click(screen.getByRole("button", { name: "אמלא בעצמי" }));
  expect(screen.getByRole("radiogroup", { name: "בחירת קטגוריה" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "חזרה למסך הקודם" }));
  expect(screen.getByLabelText("תיאור המטלה")).toHaveValue("צריך עזרה בגינה");
});

it("opens the self-filling form when the provider is paused", () => {
  render(<MemoryRouter><CreateTask /></MemoryRouter>);
  expect(screen.getByRole("radiogroup", { name: "בחירת קטגוריה" })).toBeInTheDocument();
  expect(screen.queryByLabelText("תיאור המטלה")).toBeNull();
});

it("returns to the assistant from the form's own back button", () => {
  policy.assistantEnabled = true;
  render(<MemoryRouter><CreateTask /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "אמלא בעצמי" }));
  fireEvent.click(screen.getByRole("button", { name: "הקודם" }));
  expect(screen.getByLabelText("תיאור המטלה")).toBeVisible();
});

it("moves on only once category, title, short description and pay are filled", () => {
  render(<MemoryRouter><CreateTask /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "הבא" }));
  expect(screen.queryByLabelText("תאריך")).toBeNull();

  fireEvent.click(screen.getByRole("radio", { name: "הנדימן" }));
  fireEvent.change(screen.getByLabelText("מה צריך לעשות?"), { target: { value: "תיקון ברז" } });
  fireEvent.change(screen.getByLabelText("תיאור קצר (עד 120 תווים)"), { target: { value: "ברז מטפטף" } });
  fireEvent.change(screen.getByLabelText("תשלום מוצע"), { target: { value: "100" } });
  fireEvent.click(screen.getByRole("button", { name: "הבא" }));
  expect(screen.getByLabelText("תאריך")).toBeInTheDocument();
});
