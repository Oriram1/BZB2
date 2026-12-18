import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ChargesSwitch from "./ChargesSwitch";

const state = vi.hoisted(() => ({ enabled: true, calls: [] as { name: string; args?: unknown }[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (name: string, args?: unknown) => {
    state.calls.push({ name, args });
    if (name === "admin_set_charges_enabled") {
      state.enabled = (args as { _enabled: boolean })._enabled;
      return Promise.resolve({ data: { changed: true, subscriptions_moved: 0 }, error: null });
    }
    return Promise.resolve({ data: { charges_enabled: state.enabled, charges_paused_at: state.enabled ? null : "2026-12-18T10:00:00Z" }, error: null });
  },
} }));
// The UI kit's <ui-switch> web component does not run under jsdom.
vi.mock("@/components/ui/switch", () => ({
  Switch: ({ id, checked, disabled, onCheckedChange }: { id: string; checked: boolean; disabled?: boolean; onCheckedChange: (value: boolean) => void }) => (
    <button type="button" role="switch" id={id} aria-checked={checked} disabled={disabled} onClick={() => onCheckedChange(!checked)} />
  ),
}));
vi.mock("@/lib/taskFees", () => ({ invalidateTaskFees: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

beforeEach(() => { state.enabled = true; state.calls = []; });
afterEach(cleanup);

it("pauses every charge only after the admin confirms", async () => {
  render(<ChargesSwitch />);
  const toggle = await screen.findByRole("switch", { name: "חיובים באתר" });
  expect(toggle).toBeChecked();

  fireEvent.click(toggle);
  expect(await screen.findByText("להשהות את כל החיובים באתר?")).toBeInTheDocument();
  expect(state.calls.some((call) => call.name === "admin_set_charges_enabled")).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "להשהות חיובים" }));
  await waitFor(() => expect(state.calls).toContainEqual({ name: "admin_set_charges_enabled", args: { _enabled: false } }));
  expect(await screen.findByText(/החיובים מושהים/)).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "חיובים באתר" })).not.toBeChecked();
});
