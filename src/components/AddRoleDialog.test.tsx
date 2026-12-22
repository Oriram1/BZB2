import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AddRoleDialog } from "./AddRoleDialog";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), switchTo: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/lib/roleAgeLimits", () => ({
  useRoleAgeLimits: () => ({ data: { bee: { min_age: 14, max_age: 99 }, tasker: { min_age: 18, max_age: 99 } }, isError: false }),
  ageRangeText: () => "לגילאי 18 עד 99",
}));
vi.mock("@/hooks/useRoleSwitch", () => ({
  roleSwitchQuestion: (current: string, target: string) => `${current} -> ${target}`,
  useRoleSwitch: () => ({ switching: false, switchTo: mocks.switchTo }),
}));

const status = (over: object) => ({ data: { has_birth_date: true, eligible: true, bee_eligible: true, ...over }, error: null });
const show = (target: "bee" | "tasker") => {
  const onCancel = vi.fn();
  const onDone = vi.fn();
  render(<MemoryRouter><AddRoleDialog current={target === "bee" ? "tasker" : "bee"} target={target} onCancel={onCancel} onDone={onDone} /></MemoryRouter>);
  return { onCancel, onDone };
};

beforeEach(() => { mocks.rpc.mockReset(); mocks.switchTo.mockReset().mockResolvedValue(true); });
afterEach(cleanup);

it("asks a publisher about performing, and adds the role", async () => {
  mocks.rpc.mockResolvedValue(status({}));
  const { onDone } = show("bee");
  expect(screen.getByRole("heading", { name: "החשבון כבר רשום" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "ביטול" })).toBeInTheDocument();
  const add = screen.getByRole("button", { name: "הוספת תפקיד" });
  await waitFor(() => expect(add).toBeEnabled());
  fireEvent.click(add);
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  expect(mocks.switchTo).toHaveBeenCalledWith("bee");
});

it("asks a performer about publishing, and leaves on back", () => {
  mocks.rpc.mockResolvedValue(status({}));
  const { onCancel } = show("tasker");
  expect(screen.getByRole("heading", { name: "להרשם גם כמציע?" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "חזרה" }));
  expect(onCancel).toHaveBeenCalledOnce();
  expect(mocks.switchTo).not.toHaveBeenCalled();
});

it("does not add a role outside the age range", async () => {
  mocks.rpc.mockResolvedValue(status({ eligible: false }));
  show("tasker");
  expect(await screen.findByRole("alert")).toHaveTextContent("הגיל השמור בחשבון מחוץ לטווח");
  expect(screen.getByRole("button", { name: "הוספת תפקיד" })).toBeDisabled();
});

it("saves a missing birth date before adding the role", async () => {
  mocks.rpc.mockImplementation(async (name: string) => (name === "my_guardian_status" ? status({ has_birth_date: false }) : { data: null, error: null }));
  show("tasker");
  const input = await screen.findByLabelText(/תאריך לידה/);
  fireEvent.click(screen.getByRole("button", { name: "הוספת תפקיד" }));
  expect(mocks.switchTo).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "1990-01-01" } });
  fireEvent.click(screen.getByRole("button", { name: "הוספת תפקיד" }));
  await waitFor(() => expect(mocks.switchTo).toHaveBeenCalledWith("tasker"));
  expect(mocks.rpc).toHaveBeenCalledWith("set_my_birth_date", { _birth_date: "1990-01-01" });
});
