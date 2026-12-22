import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ApplyDialog from "./ApplyDialog";

const images: { onload: (() => void) | null; onerror: (() => void) | null; src: string }[] = [];
const context = { clearRect: vi.fn(), drawImage: vi.fn() };
/** Column and row of the last drawn cell. */
const lastCell = () => { const call = context.drawImage.mock.lastCall!; return [call[1] / 310, call[2] / 129]; };

beforeEach(() => {
  images.length = 0;
  vi.stubGlobal("Image", class { onload = null; onerror = null; src = ""; constructor() { images.push(this); } });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); context.drawImage.mockClear(); });

const send = async (ok = true) => {
  const onOpenChange = vi.fn();
  render(<MemoryRouter><ApplyDialog open onOpenChange={onOpenChange} taskName="ניקיון" onSubmit={() => Promise.resolve(ok)} /></MemoryRouter>);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "שליחת מועמדות" })); });
  return onOpenChange;
};
const canvas = () => document.querySelector("canvas");

it("fetches the scene while the form is open and plays it once after sending", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  await send();
  expect(images).toHaveLength(2);
  expect(images[0].src).toBe(images[1].src);
  expect(screen.getByRole("heading", { name: "המועמדות נשלחה" })).toBeInTheDocument();
  act(() => images[1].onload?.());
  act(() => { vi.advanceTimersByTime(40); });
  expect(lastCell()).toEqual([0, 0]);
  act(() => { vi.advanceTimersByTime(3_000); });
  expect(lastCell()).toEqual([6, 6]);
  const draws = context.drawImage.mock.calls.length;
  act(() => { vi.advanceTimersByTime(3_000); });
  expect(context.drawImage).toHaveBeenCalledTimes(draws);
});

it("shows only the last frame when motion is reduced", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  await send();
  act(() => images[1].onload?.());
  expect(context.drawImage).toHaveBeenCalledTimes(1);
  expect(lastCell()).toEqual([6, 6]);
});

it("keeps the check mark when the scene is slow to load", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await send();
  expect(canvas()).not.toBeNull();
  act(() => { vi.advanceTimersByTime(700); });
  expect(canvas()).toBeNull();
  expect(document.querySelector("svg.lucide-circle-check, svg.lucide-check-circle-2, svg.lucide-circle-check-big")).not.toBeNull();
  expect(screen.getByRole("heading", { name: "המועמדות נשלחה" })).toBeInTheDocument();
});

it("plays nothing when the application was not stored", async () => {
  const onOpenChange = await send(false);
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(canvas()).toBeNull();
});
