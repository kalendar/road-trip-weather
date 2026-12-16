const assert = require("node:assert/strict");
const test = require("node:test");
const { planTrip } = require("../src/planner");
const { resolveCity } = require("../src/city-catalog");
const { parseLocalDeparture, timeZoneFor } = require("../src/local-departure");
const cityRows = require("../public/census-cities.json");
const { zones, cities } = require("../src/city-time-zones.json");

const chicago = resolveCity("Chicago, IL");
const denver = resolveCity("Denver, CO");
const columbus = resolveCity("Columbus, OH");
const saltLake = resolveCity("Salt Lake City, UT");
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const itinerary = () => ({
  from: columbus.name,
  to: chicago.name,
  departureTime: `${day(1)}T12:00Z`,
  onwardLegs: [
    { to: denver.name, departureTime: `${day(2)}T08:00` },
    { to: saltLake.name, departureTime: `${day(3)}T08:00` }
  ]
});

test("ships a time zone for every Census city", () => {
  assert.equal(Object.keys(cities).length, cityRows.length);
  assert.ok(cityRows.every(([id]) => zones[cities[id]]));
  for (const zone of zones) new Intl.DateTimeFormat("en-US", { timeZone: zone });
});

function mockRoutes(t, cities) {
  const paths = [];
  let weatherCalls = 0;
  t.mock.method(global, "fetch", async (url) => {
    if (url.hostname === "router.project-osrm.org") {
      paths.push(url.pathname.split("/").at(-1));
      const coordinates = paths.at(-1).split(";").map((point) => point.split(",").map(Number));
      return Response.json({ routes: [{
        distance: 160934.4, duration: 7200,
        geometry: { coordinates },
        legs: [{ annotation: { distance: [160934.4], duration: [7200] } }]
      }] });
    }
    assert.equal(url.hostname, "api.open-meteo.com");
    weatherCalls += 1;
    const count = url.searchParams.get("latitude").split(",").length;
    return Response.json(Array.from({ length: count }, () => ({})));
  });
  return {
    paths,
    expectedPaths: cities.slice(1).map((city, index) =>
      `${cities[index].lon},${cities[index].lat};${city.lon},${city.lat}`),
    weatherCalls: () => weatherCalls
  };
}

test("chains destinations, uses each stopover's clock, and sums driving time without layovers", async (t) => {
  const mock = mockRoutes(t, [columbus, chicago, denver, saltLake]);
  const input = itinerary();
  const plan = await planTrip(input);
  assert.deepEqual(mock.paths, mock.expectedPaths);
  assert.equal(mock.weatherCalls(), 3);
  assert.equal(plan.legs.length, 3);
  assert.equal(plan.from.id, columbus.id);
  assert.equal(plan.to.id, saltLake.id);
  assert.equal(plan.route.distanceMiles, 300);
  assert.equal(plan.route.durationMinutes, 316);
  assert.equal(plan.legs[0].departureTime, new Date(input.departureTime).toISOString());
  assert.equal(plan.legs[1].departureTimeZone, "America/Chicago");
  assert.equal(plan.legs[2].departureTimeZone, "America/Denver");
  assert.equal(plan.legs[1].departureTime,
    parseLocalDeparture(input.onwardLegs[0].departureTime, chicago, "America/Chicago", 2).toISOString());
  assert.equal(plan.legs[2].departureTime,
    parseLocalDeparture(input.onwardLegs[1].departureTime, denver, "America/Denver", 3).toISOString());
  assert.equal(plan.arrivalTime, plan.legs[2].samples.at(-1).eta);
  assert.equal(plan.legs[1].samples[1].elapsedMinutes, 30);
});

test("rejects a departure before arrival and does not fetch forecasts for an overlapping itinerary", async (t) => {
  const mock = mockRoutes(t, [columbus, chicago, denver]);
  const input = itinerary();
  input.onwardLegs = [{
    to: denver.name,
    departureTime: chicagoLocalValue(new Date(Date.parse(input.departureTime) + 30 * 60000))
  }];
  await assert.rejects(planTrip(input), /Leg 2 leaves Chicago, IL before the estimated arrival/);
  assert.equal(mock.weatherCalls(), 0);
});

function chicagoLocalValue(date) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).format(date).replace(" ", "T");
}

test("resolves real local departures across DST and rejects skipped or repeated times", () => {
  const zone = timeZoneFor(chicago);
  const parse = (date) => parseLocalDeparture(date, chicago, zone, 2);
  assert.equal(parse("2027-01-03T08:00").toISOString(), "2027-01-03T14:00:00.000Z");
  assert.equal(parse("2027-07-03T08:00").toISOString(), "2027-07-03T13:00:00.000Z");
  assert.throws(() => parse("2027-03-14T02:30"), /does not exist/);
  assert.throws(() => parse("2027-11-07T01:30"), /occurs twice/);
  assert.equal(timeZoneFor(resolveCity("Phoenix, AZ")), "America/Phoenix");
});
