const { resolveCity } = require("./city-catalog");
const { timeZoneFor, parseLocalDeparture, formatArrival } = require("./local-departure");
const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";
const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
const USER_AGENT = "BetterDriveWeather/0.1 (local road trip weather planner)";
const METERS_PER_MILE = 1609.344;
const MAX_WEATHER_POINTS = 72;
const SPEED_LIMIT_OFFSET_MPH = 7;
const DEFAULT_INTERVAL_MINUTES = 30;
const FETCH_TIMEOUT_MS = 10000;
const QUARTER_HOUR_SECONDS = 900;
const HOUR_SECONDS = 3600;
const FORECAST_DAYS = 16;
const FORECAST_FIELDS = ["weather_code", "temperature_2m", "wind_speed_10m", "visibility"];

const weatherCodes = {
  0: "Clear",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  56: "Freezing drizzle",
  57: "Freezing drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Rain showers",
  81: "Rain showers",
  82: "Heavy rain showers",
  85: "Snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorms",
  96: "Thunderstorms with hail",
  99: "Thunderstorms with hail"
};

function parseDeparture(value) {
  if (!value) {
    return new Date();
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Departure time is not a valid date.");
  }
  if (date.getTime() < Date.now() - 60000) {
    throw new Error("Departure time cannot be in the past.");
  }
  return date;
}

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

function haversineMeters(a, b) {
  const radiusMeters = 6371000;
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 2 * radiusMeters * Math.asin(Math.sqrt(h));
}

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || FETCH_TIMEOUT_MS);

  const response = await fetch(url, {
    ...options,
    signal: controller.signal,
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
      ...(options.headers || {})
    }
  }).finally(() => clearTimeout(timeout));

  if (!response.ok) {
    throw new Error(`${url.hostname} returned HTTP ${response.status}.`);
  }

  try {
    return await response.json();
  } catch (error) {
    throw new Error(`${url.hostname} returned a non-JSON response.`);
  }
}

function buildFallbackRoute(from, to) {
  const distanceMeters = haversineMeters(from, to) * 1.18;
  const assumedMph = 58 + SPEED_LIMIT_OFFSET_MPH;
  const durationSeconds = Math.max(1800, (distanceMeters / METERS_PER_MILE / assumedMph) * 3600);

  return {
    provider: "fallback",
    distanceMeters,
    durationSeconds,
    coordinates: [
      [from.lon, from.lat],
      [to.lon, to.lat]
    ],
    segmentDurations: [durationSeconds],
    segmentDistances: [distanceMeters],
    warnings: ["Routing service was unavailable, so the route is estimated from endpoint distance."]
  };
}

function addSpeedOffset(segmentDistances, segmentDurations) {
  return segmentDurations.map((duration, index) => {
    const distanceMiles = (segmentDistances[index] || 0) / METERS_PER_MILE;
    if (!distanceMiles || !duration) {
      return duration || 0;
    }

    const baselineMph = distanceMiles / (duration / 3600);
    const assumedMph = Math.max(5, baselineMph + SPEED_LIMIT_OFFSET_MPH);
    return (distanceMiles / assumedMph) * 3600;
  });
}

async function routeBetween(from, to) {
  const coordinatePair = `${from.lon},${from.lat};${to.lon},${to.lat}`;
  const url = new URL(`${OSRM_URL}/${coordinatePair}`);
  url.searchParams.set("overview", "full");
  url.searchParams.set("geometries", "geojson");
  url.searchParams.set("annotations", "duration,distance");

  try {
    const data = await fetchJson(url);
    const route = data.routes && data.routes[0];
    if (!route || !route.geometry || !Array.isArray(route.geometry.coordinates)) {
      throw new Error("No route was returned.");
    }

    const annotation = route.legs && route.legs[0] && route.legs[0].annotation;
    const coordinates = route.geometry.coordinates;
    const segmentDistances = annotation && Array.isArray(annotation.distance)
      ? annotation.distance
      : deriveSegmentDistances(coordinates);
    const segmentDurations = annotation && Array.isArray(annotation.duration)
      ? annotation.duration
      : segmentDistances.map((distance) => (distance / route.distance) * route.duration);
    const adjustedSegmentDurations = addSpeedOffset(segmentDistances, segmentDurations);

    return {
      provider: "osrm",
      distanceMeters: route.distance,
      durationSeconds: adjustedSegmentDurations.reduce((total, duration) => total + duration, 0),
      coordinates,
      segmentDistances,
      segmentDurations: adjustedSegmentDurations,
      warnings: []
    };
  } catch (error) {
    const fallback = buildFallbackRoute(from, to);
    fallback.warnings.push(`OSRM routing failed: ${error.message}`);
    return fallback;
  }
}

function deriveSegmentDistances(coordinates) {
  const distances = [];
  for (let index = 0; index < coordinates.length - 1; index += 1) {
    distances.push(
      haversineMeters(
        { lon: coordinates[index][0], lat: coordinates[index][1] },
        { lon: coordinates[index + 1][0], lat: coordinates[index + 1][1] }
      )
    );
  }
  return distances;
}

function interpolateCoordinate(a, b, ratio) {
  return {
    lon: a[0] + (b[0] - a[0]) * ratio,
    lat: a[1] + (b[1] - a[1]) * ratio
  };
}

function sampleRoute(route, departure, intervalMinutes) {
  const samples = [];
  const intervalSeconds = intervalMinutes * 60;
  const targetTimes = [];

  for (let seconds = 0; seconds < route.durationSeconds; seconds += intervalSeconds) {
    targetTimes.push(seconds);
  }
  if (targetTimes[targetTimes.length - 1] !== route.durationSeconds) {
    targetTimes.push(route.durationSeconds);
  }

  let segmentIndex = 0;
  let elapsedBeforeSegment = 0;
  let distanceBeforeSegment = 0;

  for (const targetSeconds of targetTimes) {
    while (
      segmentIndex < route.segmentDurations.length - 1 &&
      elapsedBeforeSegment + route.segmentDurations[segmentIndex] < targetSeconds
    ) {
      elapsedBeforeSegment += route.segmentDurations[segmentIndex];
      distanceBeforeSegment += route.segmentDistances[segmentIndex];
      segmentIndex += 1;
    }

    const segmentDuration = route.segmentDurations[segmentIndex] || 1;
    const segmentDistance = route.segmentDistances[segmentIndex] || 0;
    const ratio = Math.max(0, Math.min(1, (targetSeconds - elapsedBeforeSegment) / segmentDuration));
    const fromCoordinate = route.coordinates[segmentIndex] || route.coordinates[0];
    const toCoordinate = route.coordinates[segmentIndex + 1] || route.coordinates[route.coordinates.length - 1];
    const coordinate = interpolateCoordinate(fromCoordinate, toCoordinate, ratio);
    const eta = new Date(departure.getTime() + targetSeconds * 1000);
    const speedMph = segmentDuration > 0 ? (segmentDistance / METERS_PER_MILE) / (segmentDuration / 3600) : 0;

    samples.push({
      index: samples.length,
      eta: eta.toISOString(),
      elapsedMinutes: Math.round(targetSeconds / 60),
      distanceMiles: round((distanceBeforeSegment + segmentDistance * ratio) / METERS_PER_MILE, 1),
      speedMph: round(speedMph, 0),
      lat: round(coordinate.lat, 5),
      lon: round(coordinate.lon, 5)
    });
  }

  return samples;
}

function riskFromWeather(code, windMph, precipitationProbability, visibilityMeters) {
  if ([65, 67, 75, 82, 86, 95, 96, 99].includes(code) || windMph >= 35 || (visibilityMeters !== null && visibilityMeters < 1000)) {
    return "high";
  }
  if ([45, 48, 55, 57, 63, 66, 73, 80, 81, 85].includes(code) || windMph >= 25 || precipitationProbability >= 50) {
    return "moderate";
  }
  return [code, windMph, precipitationProbability, visibilityMeters].includes(null) ? "unknown" : "low";
}

function forecastHorizon() {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return today.getTime() / 1000 + FORECAST_DAYS * 24 * HOUR_SECONDS;
}

function forecastUrlForSamples(samples, horizon) {
  const url = new URL(OPEN_METEO_URL);
  url.searchParams.set("latitude", samples.map((sample) => sample.lat).join(","));
  url.searchParams.set("longitude", samples.map((sample) => sample.lon).join(","));
  url.searchParams.set("minutely_15", [...FORECAST_FIELDS, "is_day"].join(","));
  url.searchParams.set("hourly", [...FORECAST_FIELDS, "is_day", "precipitation_probability"].join(","));
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("wind_speed_unit", "mph");
  url.searchParams.set("timezone", "GMT");
  url.searchParams.set("timeformat", "unixtime");

  const first = Date.parse(samples[0].eta) / 1000;
  const last = Date.parse(samples[samples.length - 1].eta) / 1000;
  for (const [suffix, step] of [["hour", HOUR_SECONDS], ["minutely_15", QUARTER_HOUR_SECONDS]]) {
    const start = Math.floor(first / step) * step;
    const end = Math.min(Math.ceil(last / step) * step, horizon - step);
    url.searchParams.set(`start_${suffix}`, new Date(start * 1000).toISOString().slice(0, 16));
    url.searchParams.set(`end_${suffix}`, new Date(end * 1000).toISOString().slice(0, 16));
  }
  return url;
}

function forecastValue(series, field, index) {
  const value = series?.[field]?.[index];
  return Number.isFinite(value) ? value : null;
}

function forecastAt(series, target, step) {
  const forecastTime = Math.round(target / step) * step;
  const index = series?.time?.indexOf(forecastTime) ?? -1;
  if (index < 0 || !FORECAST_FIELDS.some((field) => forecastValue(series, field, index) !== null)) {
    return null;
  }
  return { series, index, forecastTime, step, code: forecastValue(series, "weather_code", index) };
}

function weatherFromForecastData(sample, data) {
  const target = Date.parse(sample.eta) / 1000;
  const quarter = forecastAt(data?.minutely_15, target, QUARTER_HOUR_SECONDS);
  const hour = forecastAt(data?.hourly, target, HOUR_SECONDS);
  const forecast = quarter?.code != null ? quarter : hour?.code != null ? hour : quarter || hour;
  if (!forecast) {
    return { ...sample, weather: null, weatherError: "No forecast available for this time and location." };
  }

  const { series, index, forecastTime, step, code } = forecast;
  const temperature = forecastValue(series, "temperature_2m", index);
  const windMph = forecastValue(series, "wind_speed_10m", index);
  const visibilityMeters = forecastValue(series, "visibility", index);
  const daylight = forecastValue(series, "is_day", index);
  // The probability at an hour boundary describes the hour ending at that boundary.
  const probabilityTime = Math.ceil(target / HOUR_SECONDS) * HOUR_SECONDS;
  const probabilityIndex = data.hourly?.time?.indexOf(probabilityTime) ?? -1;
  const precipitationProbability = forecastValue(data.hourly, "precipitation_probability", probabilityIndex);

  return {
    ...sample,
    weather: {
      forecastTime: new Date(forecastTime * 1000).toISOString(),
      forecastIntervalMinutes: step / 60,
      summary: weatherCodes[code] || "Unknown",
      code,
      isDay: daylight === null ? null : daylight === 1,
      temperatureF: temperature === null ? null : round(temperature, 0),
      precipitationProbability,
      precipitationProbabilityEndTime: precipitationProbability === null ? null : new Date(probabilityTime * 1000).toISOString(),
      windMph: windMph === null ? null : round(windMph, 0),
      visibilityMiles: visibilityMeters === null ? null : round(visibilityMeters / METERS_PER_MILE, 1),
      risk: riskFromWeather(code in weatherCodes ? code : null, windMph, precipitationProbability, visibilityMeters)
    }
  };
}

async function forecastsForSamples(samples, horizon) {
  const data = await fetchJson(forecastUrlForSamples(samples, horizon), { timeoutMs: 15000 });
  const forecasts = Array.isArray(data) ? data : [data];
  if (forecasts.length !== samples.length) {
    throw new Error("Weather forecast count did not match route sample count.");
  }

  return samples.map((sample, index) => weatherFromForecastData(sample, forecasts[index]));
}

async function attachWeather(samples, warnings) {
  if (samples.length > MAX_WEATHER_POINTS) {
    warnings.push(`Weather was fetched for the first ${MAX_WEATHER_POINTS} route points to stay within public API limits.`);
  }

  const horizon = forecastHorizon();
  const limitedSamples = samples.slice(0, MAX_WEATHER_POINTS);
  const eligible = limitedSamples.filter((sample) => Date.parse(sample.eta) / 1000 < horizon);
  let enriched = [];
  if (eligible.length > 0) {
    try {
      enriched = await forecastsForSamples(eligible, horizon);
    } catch (error) {
      warnings.push(`Batched weather lookup failed: ${error.message}`);
      enriched = await Promise.all(eligible.map(async (sample) => {
        try {
          const [result] = await forecastsForSamples([sample], horizon);
          return result;
        } catch (error) {
          warnings.push(`Weather lookup failed near mile ${sample.distanceMiles}: ${error.message}`);
          return { ...sample, weather: null, weatherError: error.message };
        }
      }));
    }
  }

  return enriched.concat(
    limitedSamples.slice(eligible.length).map((sample) => ({
      ...sample,
      weather: null,
      weatherError: "Outside the available forecast window."
    })),
    samples.slice(MAX_WEATHER_POINTS)
  );
}

function summarize(samples) {
  const counts = samples.reduce(
    (accumulator, sample) => {
      const risk = sample.weather && sample.weather.risk;
      if (risk && risk !== "unknown") {
        accumulator[risk] += 1;
      }
      return accumulator;
    },
    { low: 0, moderate: 0, high: 0 }
  );

  const worstRisk = counts.high > 0 ? "high" : counts.moderate > 0 ? "moderate" : counts.low === samples.length ? "low" : "unknown";
  return {
    worstRisk,
    riskCounts: counts
  };
}

function downsampleCoordinates(coordinates, limit = 420) {
  if (coordinates.length <= limit) {
    return coordinates;
  }

  const result = [];
  const stride = (coordinates.length - 1) / (limit - 1);
  for (let index = 0; index < limit; index += 1) {
    result.push(coordinates[Math.round(index * stride)]);
  }
  return result;
}

async function completeLeg({ from, to, departure, route, departureTimeZone }, intervalMinutes) {
  const warnings = [...route.warnings];
  const samples = sampleRoute(route, departure, intervalMinutes);
  const samplesWithWeather = await attachWeather(samples, warnings);

  return {
    generatedAt: new Date().toISOString(),
    from,
    to,
    departureTime: departure.toISOString(),
    arrivalTime: samples.at(-1).eta,
    ...(departureTimeZone ? { departureTimeZone } : {}),
    intervalMinutes,
    route: {
      provider: route.provider,
      distanceMiles: round(route.distanceMeters / METERS_PER_MILE, 1),
      durationMinutes: Math.round(route.durationSeconds / 60),
      averageSpeedMph: route.durationSeconds > 0 ? round((route.distanceMeters / METERS_PER_MILE) / (route.durationSeconds / 3600), 0) : 0,
      speedLimitOffsetMph: SPEED_LIMIT_OFFSET_MPH,
      coordinates: downsampleCoordinates(route.coordinates).map(([lon, lat]) => [round(lon, 5), round(lat, 5)])
    },
    summary: summarize(samplesWithWeather),
    samples: samplesWithWeather,
    warnings
  };
}

async function mapWithConcurrency(items, limit, fn) {
  const output = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(items.length, limit) }, async () => {
    while (next < items.length) {
      const index = next++;
      output[index] = await fn(items[index]);
    }
  }));
  return output;
}

async function planTrip(input = {}) {
  const from = resolveCity(input.from || input.departureCity, input.fromCityId, "Departure city");
  const to = resolveCity(input.to || input.destinationCity, input.toCityId, "Destination city");
  const departure = parseDeparture(input.departureTime || input.leaveAt);
  const requestedInterval = Number(input.intervalMinutes || DEFAULT_INTERVAL_MINUTES);
  const intervalMinutes = Number.isFinite(requestedInterval)
    ? Math.max(15, Math.min(120, requestedInterval))
    : DEFAULT_INTERVAL_MINUTES;
  const onwardLegs = input.onwardLegs ?? [];
  if (!Array.isArray(onwardLegs)) throw new Error("Onward legs must be a list.");

  const legs = [{ from, to, departure }];
  for (const [index, leg] of onwardLegs.entries()) {
    const legNumber = index + 2;
    const origin = legs.at(-1).to;
    const destination = resolveCity(leg?.to, leg?.toCityId, `Leg ${legNumber} destination`);
    const departureTimeZone = timeZoneFor(origin);
    const nextDeparture = parseLocalDeparture(leg?.departureTime, origin, departureTimeZone, legNumber);
    if (nextDeparture < legs.at(-1).departure) {
      throw new Error(`Leg ${legNumber} leaves ${origin.name} before the previous leg even departs.`);
    }
    legs.push({ from: origin, to: destination, departure: nextDeparture, departureTimeZone });
  }

  const routes = await mapWithConcurrency(legs, 4, ({ from, to }) => routeBetween(from, to));
  for (const [index, leg] of legs.entries()) {
    leg.route = routes[index];
    if (index === 0) continue;
    const previous = legs[index - 1];
    const arrival = new Date(previous.departure.getTime() + previous.route.durationSeconds * 1000);
    if (leg.departure < arrival) {
      const localArrival = formatArrival(arrival, leg.departureTimeZone);
      throw new Error(`Leg ${index + 1} leaves ${leg.from.name} before the estimated arrival (${localArrival}). Choose a later departure.`);
    }
  }

  if (legs.length === 1) return completeLeg(legs[0], intervalMinutes);

  const planned = await mapWithConcurrency(legs, 3, (leg) => completeLeg(leg, intervalMinutes));
  return {
    generatedAt: new Date().toISOString(),
    from,
    to: planned.at(-1).to,
    departureTime: planned[0].departureTime,
    arrivalTime: planned.at(-1).arrivalTime,
    intervalMinutes,
    route: {
      provider: planned.every((leg) => leg.route.provider === "osrm") ? "osrm" : "mixed",
      distanceMiles: round(planned.reduce((total, leg) => total + leg.route.distanceMiles, 0)),
      durationMinutes: Math.round(routes.reduce((total, route) => total + route.durationSeconds, 0) / 60)
    },
    summary: summarize(planned.flatMap((leg) => leg.samples)),
    legs: planned,
    warnings: planned.flatMap((leg, index) => leg.warnings.map((warning) => `Leg ${index + 1}: ${warning}`))
  };
}

module.exports = {
  planTrip,
  weatherCodes
};
