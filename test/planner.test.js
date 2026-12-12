const assert = require("node:assert/strict");
const test = require("node:test");
const { planTrip } = require("../src/planner");

const trip = {
  from: "Hurricane, WV",
  fromCityId: "5439532",
  to: "Columbus, OH",
  toCityId: "3918000"
};

function mockProviders(t, forecast) {
  t.mock.method(global, "fetch", async (url) => {
    const json = (data) => new Response(JSON.stringify(data));
    if (url.hostname === "router.project-osrm.org") {
      assert.ok(url.pathname.endsWith("/-82.016672,38.432265;-82.98518,39.987367"));
      return json({ routes: [{
        distance: 16093.44,
        duration: 3600,
        geometry: { coordinates: [[-82.016672, 38.432265], [-82.98518, 39.987367]] },
        legs: [{ annotation: { distance: [16093.44], duration: [3600] } }]
      }] });
    }
    assert.equal(url.hostname, "api.open-meteo.com");
    const locations = url.searchParams.get("longitude").split(",").map(Number);
    const data = locations.map((lon, index) => forecast(url.searchParams, lon, index));
    return json(data.length === 1 ? data[0] : data);
  });
}

function departureAt(hour, minute, daysFromNow = 1) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysFromNow);
  date.setUTCHours(hour, minute, 0, 0);
  return date.toISOString();
}

function series(params, suffix, step, values) {
  const first = Date.parse(`${params.get(`start_${suffix}`)}Z`) / 1000;
  const last = Date.parse(`${params.get(`end_${suffix}`)}Z`) / 1000;
  const time = Array.from({ length: (last - first) / step + 1 }, (_, index) => first + index * step);
  return { time, ...Object.fromEntries(Object.entries(values).map(([key, value]) => [
    key, time.map((timestamp, index) => typeof value === "function" ? value(timestamp, index) : value)
  ])) };
}

test("keeps 15-minute forecasts and the correct precipitation hour when sampling is explicitly set to 15 minutes", async (t) => {
  const departure = departureAt(23, 45);
  const midnight = Date.parse(departure) / 1000 + 900;
  mockProviders(t, (params, lon, index) => {
    assert.equal(params.get("timeformat"), "unixtime");
    assert.equal(params.get("timezone"), "GMT");
    assert.ok(params.get("minutely_15").includes("is_day"));
    return {
      minutely_15: series(params, "minutely_15", 900, {
        weather_code: index === 0 ? 0 : 71, temperature_2m: 32 + index, is_day: 0,
        wind_speed_10m: 0, visibility: 16093
      }),
      hourly: series(params, "hour", 3600, {
        weather_code: 63, temperature_2m: 50,
        precipitation_probability: (timestamp) => timestamp === midnight ? 81 : 12
      })
    };
  });
  const plan = await planTrip({ ...trip, departureTime: departure, intervalMinutes: 15 });
  assert.equal(plan.route.provider, "osrm");
  assert.equal(plan.from.id, trip.fromCityId);
  assert.equal(plan.to.id, trip.toCityId);
  assert.equal(plan.samples[0].lon, -82.01667);
  assert.equal(plan.samples.at(-1).lon, -82.98518);
  assert.deepEqual(plan.samples.map((sample) => sample.weather.temperatureF), [32, 33, 34, 35]);
  assert.deepEqual(plan.samples.map((sample) => sample.weather.precipitationProbability), [81, 81, 12, 12]);
  assert.equal(plan.samples[0].weather.isDay, false);
  assert.equal(plan.samples[0].weather.forecastTime, departure);
  assert.equal(plan.samples[0].weather.forecastIntervalMinutes, 15);
  assert.equal(plan.samples[0].weather.code, 0);
  assert.equal(plan.samples[0].weather.windMph, 0);
  assert.equal(plan.samples[1].weather.code, 71);
  assert.equal(plan.samples[1].weather.forecastTime, new Date(midnight * 1000).toISOString());
});

test("defaults to 30-minute checkpoints and includes a destination between intervals", async (t) => {
  mockProviders(t, (params) => ({
    minutely_15: series(params, "minutely_15", 900, { temperature_2m: 32, weather_code: 0 }),
    hourly: series(params, "hour", 3600, { precipitation_probability: 0 })
  }));
  const departure = departureAt(12, 0);
  const plan = await planTrip({ ...trip, departureTime: departure });
  assert.equal(plan.intervalMinutes, 30);
  assert.deepEqual(plan.samples.map((sample) => sample.elapsedMinutes), [0, 30, plan.route.durationMinutes]);
  assert.equal(Date.parse(plan.samples[1].eta) - Date.parse(departure), 30 * 60000);
  assert.equal(plan.samples.at(-1).lon, -82.98518);
  assert.ok(plan.samples.every((sample) => sample.weather.forecastIntervalMinutes === 15));
});

test("falls back to hourly conditions without inventing missing metrics or marking a missing forecast low risk", async (t) => {
  mockProviders(t, (params, lon, index) => ({
    minutely_15: series(params, "minutely_15", 900, { temperature_2m: null, weather_code: null }),
    hourly: series(params, "hour", 3600, {
      weather_code: index === 0 ? 0 : null, temperature_2m: null,
      precipitation_probability: null, wind_speed_10m: null, visibility: null, is_day: 1
    })
  }));
  const plan = await planTrip({ ...trip, departureTime: departureAt(12, 45) });
  const [first, second] = plan.samples;
  assert.equal(first.weather.forecastIntervalMinutes, 60);
  assert.equal(first.weather.forecastTime, departureAt(13, 0));
  assert.equal(first.weather.isDay, true);
  for (const key of ["temperatureF", "windMph", "precipitationProbability", "visibilityMiles"]) {
    assert.equal(first.weather[key], null);
  }
  assert.equal(first.weather.risk, "unknown");
  assert.equal(second.weather, null);
  assert.equal(plan.summary.worstRisk, "unknown");
  assert.deepEqual(plan.warnings, []);
});

test("does not request a forecast beyond the provider's horizon", async (t) => {
  mockProviders(t, () => assert.fail("Forecast request should have been skipped"));
  const plan = await planTrip({ ...trip, departureTime: departureAt(12, 0, 16) });
  assert.ok(plan.samples.every((sample) => sample.weather === null && /outside/i.test(sample.weatherError)));
  assert.equal(plan.summary.worstRisk, "unknown");
});

test("rejects unsupported or mismatched city selections before requesting a route", async (t) => {
  const fetch = t.mock.method(global, "fetch", () => assert.fail("No request expected"));
  await assert.rejects(planTrip({ ...trip, to: "Columbus, GA" }), /valid destination city/);
  await assert.rejects(planTrip({ from: "Anchorage, AK", to: trip.to }), /not a Census place/);
  assert.equal(fetch.mock.callCount(), 0);
});
