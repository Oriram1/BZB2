import { afterEach, beforeEach, expect, it, vi } from "vitest";

const geocodeAddress = vi.hoisted(() => vi.fn());
vi.mock("./geocodeAddress", () => ({ geocodeAddress }));

type GeocodeResult = { formatted_address: string; types: string[]; geometry: { location_type: string; location: { lat: () => number; lng: () => number } } };

const result = (address: string, types: string[], locationType: string): GeocodeResult => ({
  formatted_address: address,
  types,
  geometry: { location_type: locationType, location: { lat: () => 32.08, lng: () => 34.81 } },
});

function stubMaps(search: () => Promise<unknown>) {
  let reply: [GeocodeResult[] | null, string] = [[], "ZERO_RESULTS"];
  const searchByText = vi.fn(search);
  const geocode = vi.fn((_request: unknown, callback: (results: GeocodeResult[] | null, status: string) => void) => callback(...reply));
  const google = {
    maps: {
      importLibrary: async () => ({ Place: { searchByText } }),
      Geocoder: class { geocode = geocode; },
      GeocoderLocationType: { ROOFTOP: "ROOFTOP", RANGE_INTERPOLATED: "RANGE_INTERPOLATED", APPROXIMATE: "APPROXIMATE" },
    },
  };
  vi.stubGlobal("google", google);
  return { searchByText, geocode, reply: (results: GeocodeResult[] | null, status: string) => { reply = [results, status]; } };
}

beforeEach(() => { vi.resetModules(); geocodeAddress.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); });

it("falls back to the geocoder when the Places API is refused, and keeps a street address precise", async () => {
  const maps = stubMaps(() => Promise.reject(new Error("PERMISSION_DENIED")));
  maps.reply([result("הרצל 10, רמת גן, ישראל", ["street_address"], "ROOFTOP")], "OK");
  const { searchTaskPlaces } = await import("./searchTaskPlaces");

  const places = await searchTaskPlaces("ליד הרצל 10 רמת גן");
  expect(places).toEqual([{ name: "הרצל 10, רמת גן, ישראל", formattedAddress: "הרצל 10, רמת גן, ישראל", lat: 32.08, lng: 34.81, precise: true }]);
  expect(maps.geocode.mock.calls[0][0]).toMatchObject({ address: "הרצל 10 רמת גן" });

  // A refused Places API is not asked again on the next search.
  await searchTaskPlaces("רמת גן");
  expect(maps.searchByText).toHaveBeenCalledTimes(1);
});

it("marks a city answer from the geocoder as an area that still needs a pin", async () => {
  const maps = stubMaps(() => Promise.resolve({ places: [] }));
  maps.reply([result("רמת גן, ישראל", ["locality", "political"], "APPROXIMATE")], "OK");
  const { searchTaskPlaces } = await import("./searchTaskPlaces");

  const [place] = await searchTaskPlaces("רמת גן");
  expect(place.precise).toBe(false);
  expect(geocodeAddress).not.toHaveBeenCalled();
});

it("uses the server geocoder only when the browser geocoder fails", async () => {
  const maps = stubMaps(() => Promise.resolve({ places: [] }));
  maps.reply(null, "REQUEST_DENIED");
  geocodeAddress.mockResolvedValue({ formattedAddress: "רמת גן", lat: 32, lng: 34 });
  const { searchTaskPlaces } = await import("./searchTaskPlaces");

  expect(await searchTaskPlaces("רמת גן")).toEqual([{ formattedAddress: "רמת גן", name: "רמת גן", lat: 32, lng: 34, precise: false }]);
});
