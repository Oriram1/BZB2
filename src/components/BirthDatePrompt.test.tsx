import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BirthDatePrompt from "./BirthDatePrompt";

const { rpc, auth } = vi.hoisted(() => ({
  rpc: vi.fn(),
  auth: { user: { id: "test-user" }, roles: ["tasker"], profile: { gender: "female" }, loading: false, signOut: vi.fn() },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/lib/roleAgeLimits", () => ({
  useRoleAgeLimits: () => ({ data: { bee: { min_age: 14, max_age: 21 }, tasker: { min_age: 14, max_age: null } } }),
}));

/** A birth date that turns `years` old today in Israel. */
const bornYearsAgo = (years: number) => {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  // 29 February has no counterpart in most years; the 28th gives the same age.
  return `${Number(today.slice(0, 4)) - years}${today.slice(4).replace("-02-29", "-02-28")}`;
};

describe("BirthDatePrompt", () => {
  beforeEach(() => { rpc.mockReset(); auth.profile.gender = "female"; });

  it("requests a missing birth date and saves it", async () => {
    rpc.mockResolvedValueOnce({ data: { has_birth_date: false }, error: null })
      .mockResolvedValueOnce({ error: null });
    render(<BirthDatePrompt />);
    expect(await screen.findByRole("heading", { name: "השלימי תאריך לידה" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("תאריך לידה"), { target: { value: "1990-05-10" } });
    fireEvent.click(screen.getByRole("button", { name: "שמירת תאריך לידה" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_my_birth_date", { _birth_date: "1990-05-10" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("accepts age 14 and refuses age 13", async () => {
    rpc.mockResolvedValueOnce({ data: { has_birth_date: false }, error: null })
      .mockResolvedValueOnce({ error: null });
    render(<BirthDatePrompt />);
    const input = await screen.findByLabelText("תאריך לידה");
    fireEvent.change(input, { target: { value: bornYearsAgo(13) } });
    fireEvent.click(screen.getByRole("button", { name: "שמירת תאריך לידה" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("מגיל 14");
    expect(rpc).toHaveBeenCalledTimes(1);
    fireEvent.change(input, { target: { value: bornYearsAgo(14) } });
    fireEvent.click(screen.getByRole("button", { name: "שמירת תאריך לידה" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_my_birth_date", { _birth_date: bornYearsAgo(14) }));
  });

  it("keeps the dialog open when saving fails", async () => {
    auth.profile.gender = "male";
    rpc.mockResolvedValueOnce({ data: { has_birth_date: false }, error: null })
      .mockResolvedValueOnce({ error: { message: "failure" } });
    render(<BirthDatePrompt />);
    expect(await screen.findByRole("heading", { name: "השלם תאריך לידה" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("תאריך לידה"), { target: { value: "1990-05-10" } });
    fireEvent.click(screen.getByRole("button", { name: "שמירת תאריך לידה" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("לא הצלחנו לשמור");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
