import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ManualCategoryPicker from "./ManualCategoryPicker";

afterEach(cleanup);

it("shows the seven categories in the design order and reports the chosen one", () => {
  const onSelect = vi.fn();
  const { rerender } = render(<ManualCategoryPicker value="" onSelect={onSelect} />);

  const picker = screen.getByRole("radiogroup", { name: "בחירת קטגוריה" });
  const tiles = within(picker).getAllByRole("radio");
  expect(tiles.map((tile) => tile.textContent)).toEqual([
    "עבודות בית", "הנדימן", "בייביסיטר", "חיות מחמד", "גינון", "לימודים", "אחר",
  ]);
  expect(within(picker).queryByRole("radio", { checked: true })).toBeNull();
  fireEvent.click(within(picker).getByRole("radio", { name: "חיות מחמד" }));
  expect(onSelect).toHaveBeenCalledOnce();
  expect(onSelect).toHaveBeenCalledWith("pets");

  rerender(<ManualCategoryPicker value="pets" onSelect={onSelect} />);
  expect(within(picker).getByRole("radio", { checked: true })).toHaveTextContent("חיות מחמד");
});
