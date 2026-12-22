import { geocodeAddress } from "./geocodeAddress";

export interface TaskPlace {
  formattedAddress: string;
  name: string;
  lat: number;
  lng: number;
  precise: boolean;
}

const broadTypes = new Set(["locality", "administrative_area_level_1", "administrative_area_level_2", "country", "postal_code", "neighborhood", "sublocality", "route", "sublocality_level_1", "sublocality_level_2"]);
/** Geocoder answers that name a building or a spot, not an area. */
const preciseGeocodeTypes = new Set(["street_address", "premise", "subpremise", "establishment", "point_of_interest", "intersection", "airport", "park", "transit_station"]);
const GEOCODE_TIMEOUT_MS = 5_000;

/**
 * The Places API (New) has to be switched on for the Maps key separately from
 * Maps and Geocoding. Until it is, every search is refused; after the first
 * refusal this page stops asking and goes straight to the geocoder, which the
 * key does allow.
 */
let placesUnavailable = false;

async function searchPlaces(textQuery: string): Promise<TaskPlace[]> {
  const { Place } = await google.maps.importLibrary("places") as google.maps.PlacesLibrary;
  const { places } = await Place.searchByText({
    textQuery,
    fields: ["displayName", "formattedAddress", "location", "types"],
    language: "he",
    region: "il",
    maxResultCount: 5,
  });
  return places.flatMap((place): TaskPlace[] => {
    if (!place.location || !place.formattedAddress) return [];
    return [{
      name: place.displayName || place.formattedAddress,
      formattedAddress: place.formattedAddress,
      lat: place.location.lat(),
      lng: place.location.lng(),
      precise: !!place.types?.length && !place.types.some((type) => broadTypes.has(type)),
    }];
  });
}

/** Every match the geocoder has, each marked precise when it is a street address or a named place. */
function geocodePlaces(address: string): Promise<TaskPlace[] | null> {
  if (typeof google.maps.Geocoder !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    // A key that cannot geocode never calls back; don't leave the search spinning.
    const timer = setTimeout(() => resolve(null), GEOCODE_TIMEOUT_MS);
    new google.maps.Geocoder().geocode({ address, region: "IL", language: "he" }, (results, status) => {
      clearTimeout(timer);
      if (status === "ZERO_RESULTS") return resolve([]);
      if (status !== "OK" || !results) return resolve(null);
      resolve(results.slice(0, 5).map((result) => ({
        name: result.formatted_address,
        formattedAddress: result.formatted_address,
        lat: result.geometry.location.lat(),
        lng: result.geometry.location.lng(),
        precise: result.geometry.location_type === google.maps.GeocoderLocationType.ROOFTOP
          || result.geometry.location_type === google.maps.GeocoderLocationType.RANGE_INTERPOLATED
          || result.types.some((type) => preciseGeocodeTypes.has(type)),
      })));
    });
  });
}

export async function searchTaskPlaces(query: string): Promise<TaskPlace[]> {
  if (!window.google?.maps) throw new Error("המפה עדיין לא זמינה. אפשר לנסות שוב בעוד רגע.");
  const textQuery = query.replace(/(^|\s)(?:ליד|בסמוך ל|בקרבת)\s+/g, "$1").trim();

  if (!placesUnavailable) {
    try {
      const candidates = await searchPlaces(textQuery);
      if (candidates.length) return candidates;
    } catch {
      placesUnavailable = true;
    }
  }

  const geocoded = await geocodePlaces(textQuery);
  if (geocoded) return geocoded;
  // Last resort: the server geocoder. Its single answer may be a city centre,
  // so it always asks for a pin on the map.
  const address = await geocodeAddress(textQuery);
  return address ? [{ ...address, name: address.formattedAddress, precise: false }] : [];
}
