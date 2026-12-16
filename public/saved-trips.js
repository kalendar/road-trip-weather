(function (root) {
  const storageKey = "road-trip-weather.saved-trips.v1";
  const localTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

  function nextDayDeparture(value) {
    if (typeof value !== "string" || !localTimePattern.test(value)) return "";
    const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value.slice(0, 10)) return "";
    date.setUTCDate(date.getUTCDate() + 1);
    const nextDate = date.toISOString().split("T")[0];
    return nextDate.length === 10 ? `${nextDate}T${value.slice(11)}` : "";
  }

  function itineraryDetails(trip) {
    return {
      from: trip.from,
      fromCityId: trip.fromCityId,
      to: trip.to,
      toCityId: trip.toCityId,
      departureTime: trip.departureTime,
      onwardLegs: (trip.onwardLegs || []).map(({ to, toCityId, departureTime }) => ({ to, toCityId, departureTime }))
    };
  }

  function sameItinerary(a, b) {
    return JSON.stringify(itineraryDetails(a)) === JSON.stringify(itineraryDetails(b));
  }

  function isSavedTrip(trip) {
    const hasText = (value) => typeof value === "string" && value.trim() !== "";
    return trip && hasText(trip.from) && hasText(trip.fromCityId) && hasText(trip.to) &&
      hasText(trip.toCityId) && hasText(trip.departureTime) && Number.isFinite(Date.parse(trip.departureTime)) &&
      Array.isArray(trip.onwardLegs) && trip.onwardLegs.every((leg) =>
        leg && hasText(leg.to) && hasText(leg.toCityId) && typeof leg.departureTime === "string" &&
        localTimePattern.test(leg.departureTime));
  }

  function readSavedTrips(storage) {
    const value = JSON.parse(storage.getItem(storageKey) || "[]");
    if (!Array.isArray(value)) throw new Error("Saved trips could not be read.");
    return value.filter(isSavedTrip);
  }

  function saveItinerary(storage, trip) {
    const itinerary = itineraryDetails(trip);
    if (!isSavedTrip(itinerary)) throw new Error("This trip could not be saved.");
    const trips = readSavedTrips(storage).filter((saved) => !sameItinerary(saved, itinerary));
    storage.setItem(storageKey, JSON.stringify([itinerary, ...trips]));
  }

  function removeItinerary(storage, trip) {
    const trips = readSavedTrips(storage).filter((saved) => !sameItinerary(saved, trip));
    storage.setItem(storageKey, JSON.stringify(trips));
  }

  const helpers = { nextDayDeparture, sameItinerary, readSavedTrips, saveItinerary, removeItinerary };
  if (typeof module === "object" && module.exports) module.exports = helpers;
  else root.savedTripTools = helpers;
})(globalThis);
