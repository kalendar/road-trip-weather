const { DateTime } = require("luxon");
const { zones, cities } = require("./city-time-zones.json");

function timeZoneFor(city) {
  const zone = zones[cities[city.id]];
  if (!zone) throw new Error(`Time zone unavailable for ${city.name}.`);
  return zone;
}

function parseLocalDeparture(value, city, timeZone, legNumber) {
  const label = `Leg ${legNumber} departure from ${city.name}`;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error(`${label} needs a local date and time.`);
  }
  const departure = DateTime.fromISO(value, { zone: timeZone });
  if (!departure.isValid) throw new Error(`${label} is not a valid date and time.`);
  if (departure.toFormat("yyyy-MM-dd'T'HH:mm") !== value) {
    throw new Error(`${label} does not exist because the clocks change. Choose a different time.`);
  }
  if (departure.getPossibleOffsets().length > 1) {
    throw new Error(`${label} occurs twice because the clocks change. Choose a different time.`);
  }
  return departure.toJSDate();
}

function formatArrival(date, zone) {
  return DateTime.fromJSDate(date, { zone, locale: "en-US" }).toLocaleString({
    ...DateTime.DATETIME_MED_WITH_WEEKDAY,
    timeZoneName: "short"
  });
}

module.exports = { timeZoneFor, parseLocalDeparture, formatArrival };
