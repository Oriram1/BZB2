import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import MapView from "./MapView";

vi.mock("./GoogleMapsProvider", () => ({ useGoogleMaps: () => ({ isLoaded: true, error: null, retry: vi.fn() }) }));
vi.mock("./TaskCard", () => ({ default: () => <div data-testid="task-popup" /> }));

const panTo = vi.fn();
const setZoom = vi.fn();
const listeners = vi.hoisted(() => ({ map: new Map<string, () => void>(), markers: [] as (() => void)[], options: null as Record<string, unknown> | null }));
beforeEach(() => {
  vi.clearAllMocks();
  listeners.map.clear();
  listeners.markers = [];
  vi.stubGlobal("google", { maps: {
    Map: class {
      constructor(_el: unknown, options: Record<string, unknown>) { listeners.options = options; }
      panTo = panTo; setZoom = setZoom; fitBounds = vi.fn();
      addListener = (event: string, handler: () => void) => { listeners.map.set(event, handler); };
    },
    Marker: class {
      setMap = vi.fn();
      addListener = (_event: string, handler: () => void) => { listeners.markers.push(handler); };
    },
    Size: class {},
    Point: class {},
    LatLngBounds: class { extend = vi.fn(); },
    ControlPosition: { TOP_LEFT: 1 },
  } });
});

describe("MapView task card", () => {
  it("pans with one finger and keeps non-drag controls for accessibility", () => {
    render(<MapView tasks={[]} origin={null} onRequestLocation={vi.fn()} />);
    expect(listeners.options).toMatchObject({ gestureHandling: "greedy", clickableIcons: false, cameraControl: true });
  });

  it("closes the open task card when the map itself is tapped", () => {
    const task = { id: 1, lat: 32.6, lng: 35.1, title: "להוציא כלב לטיול" } as unknown as Parameters<typeof MapView>[0]["tasks"][number];
    render(<MapView tasks={[task]} origin={null} onRequestLocation={vi.fn()} />);
    act(() => listeners.markers[0]());
    expect(screen.getByTestId("task-popup")).toBeInTheDocument();
    act(() => listeners.map.get("click")?.());
    expect(screen.queryByTestId("task-popup")).not.toBeInTheDocument();
  });
});

describe("MapView location control", () => {
  it("centres on an available location", () => {
    const position = { lat: 32.1, lng: 34.8 };
    render(<MapView tasks={[]} origin={position} onRequestLocation={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "התמקדות במיקום שלי" }));
    expect(panTo).toHaveBeenCalledWith(position);
    expect(setZoom).toHaveBeenCalledWith(14);
  });

  it("opens the location explanation when no location is available", () => {
    const requestLocation = vi.fn();
    const { rerender } = render(<MapView tasks={[]} origin={null} onRequestLocation={requestLocation} />);
    fireEvent.click(screen.getByRole("button", { name: "התמקדות במיקום שלי" }));
    expect(requestLocation).toHaveBeenCalledOnce();
    expect(panTo).not.toHaveBeenCalled();
    const position = { lat: 32.1, lng: 34.8 };
    rerender(<MapView tasks={[]} origin={position} onRequestLocation={requestLocation} />);
    expect(panTo).toHaveBeenCalledWith(position);
  });
});
