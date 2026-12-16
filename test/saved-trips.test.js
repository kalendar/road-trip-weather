const assert = require("node:assert/strict");
const test = require("node:test");
const { nextDayDeparture, sameItinerary, readSavedTrips, saveItinerary, removeItinerary } = require("../public/saved-trips");

const itinerary = {
  from: "Hurricane, WV", fromCityId: "1", to: "Columbus, OH", toCityId: "2",
  departureTime: "2027-04-01T12:30:00.000Z",
  onwardLegs: [
    { to: "Chicago, IL", toCityId: "3", departureTime: "2027-04-02T08:30" },
    { to: "Madison, WI", toCityId: "4", departureTime: "2027-04-03T08:30" }
  ]
};

function memoryStorage() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value)
  };
}

test("advances a calendar day without changing the clock time through month, year, or daylight-saving changes", () => {
  assert.equal(nextDayDeparture("2027-12-31T08:30"), "2028-01-01T08:30");
  assert.equal(nextDayDeparture("2028-02-28T21:00"), "2028-02-29T21:00");
  assert.equal(nextDayDeparture("2027-03-13T02:30"), "2027-03-14T02:30");
  assert.equal(nextDayDeparture("2027-02-30T21:00"), "");
  assert.equal(nextDayDeparture(""), "");
});

test("only saves itinerary inputs and preserves the exact city IDs and ordered departures", () => {
  const storage = memoryStorage();
  saveItinerary(storage, { ...itinerary, weather: [{ temperature: 72 }], samples: [{}] });
  assert.deepEqual(readSavedTrips(storage), [itinerary]);
  assert.equal(sameItinerary(readSavedTrips(storage)[0], itinerary), true);
});

test("keeps separate schedules, deduplicates identical trips, and removes only the selected one", () => {
  const storage = memoryStorage();
  const other = { ...itinerary, departureTime: "2027-04-01T13:30:00.000Z" };
  saveItinerary(storage, itinerary);
  saveItinerary(storage, other);
  saveItinerary(storage, itinerary);
  assert.deepEqual(readSavedTrips(storage), [itinerary, other]);
  removeItinerary(storage, itinerary);
  assert.deepEqual(readSavedTrips(storage), [other]);
});

test("reports corrupted storage and rejects incomplete trips", () => {
  assert.throws(() => readSavedTrips({ getItem: () => "{}" }), /could not be read/);
  assert.throws(() => saveItinerary(memoryStorage(), { ...itinerary, toCityId: undefined }), /could not be saved/);
});
