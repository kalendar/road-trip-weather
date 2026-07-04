const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";
const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
const USER_AGENT = "BetterDriveWeather/0.1 (local road trip weather planner)";
const METERS_PER_MILE = 1609.344;
const MAX_WEATHER_POINTS = 72;
const SPEED_LIMIT_OFFSET_MPH = 7;
const DEFAULT_INTERVAL_MINUTES = 15;
const FETCH_TIMEOUT_MS = 10000;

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

function required(value, label) {
  if (!value || String(value).trim() === "") {
    throw new Error(`${label} is required.`);
  }
  return String(value).trim();
}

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

async function geocodeCity(query) {
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("q", query);

  const results = await fetchJson(url);
  if (!Array.isArray(results) || results.length === 0) {
    throw new Error(`Could not find coordinates for "${query}".`);
  }

  const result = results[0];
  const address = result.address || {};
  const compactName = [address.city || address.town || address.village || result.name, address.state, address.country]
    .filter(Boolean)
    .join(", ");

  return {
    query,
    name: compactName || result.display_name || query,
    lat: Number(result.lat),
    lon: Number(result.lon)
  };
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

function nearestHourlyIndex(times, targetDate) {
  let bestIndex = 0;
  let bestDelta = Infinity;
  for (let index = 0; index < times.length; index += 1) {
    const time = new Date(`${times[index]}Z`);
    const delta = Math.abs(time.getTime() - targetDate.getTime());
    if (delta < bestDelta) {
      bestDelta = delta;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function riskFromWeather(code, windMph, precipitationProbability, visibilityMeters) {
  if ([65, 67, 75, 82, 86, 95, 96, 99].includes(code) || windMph >= 35 || visibilityMeters < 1000) {
    return "high";
  }
  if ([45, 48, 55, 57, 63, 66, 73, 80, 81, 85].includes(code) || windMph >= 25 || precipitationProbability >= 50) {
    return "moderate";
  }
  return "low";
}

function forecastUrlForSamples(samples) {
  const url = new URL(OPEN_METEO_URL);
  url.searchParams.set("latitude", samples.map((sample) => sample.lat).join(","));
  url.searchParams.set("longitude", samples.map((sample) => sample.lon).join(","));
  url.searchParams.set("hourly", "temperature_2m,precipitation_probability,weather_code,wind_speed_10m,visibility");
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("wind_speed_unit", "mph");
  url.searchParams.set("timezone", "GMT");
  url.searchParams.set("forecast_days", "16");
  return url;
}

function weatherFromForecastData(sample, data) {
  const hourly = data.hourly || {};
  if (!Array.isArray(hourly.time) || hourly.time.length === 0) {
    throw new Error("Weather forecast did not include hourly data.");
  }

  const weatherIndex = nearestHourlyIndex(hourly.time, new Date(sample.eta));
  const forecastDate = new Date(`${hourly.time[weatherIndex]}Z`);
  const forecastDeltaMinutes = Math.abs(forecastDate.getTime() - new Date(sample.eta).getTime()) / 60000;
  if (forecastDeltaMinutes > 120) {
    throw new Error("Requested pass-through time is outside the available hourly forecast window.");
  }

  const code = hourly.weather_code[weatherIndex];
  const windMph = hourly.wind_speed_10m[weatherIndex];
  const precipitationProbability = hourly.precipitation_probability[weatherIndex] ?? 0;
  const visibilityMeters = hourly.visibility[weatherIndex] ?? 10000;

  return {
    forecastTime: forecastDate.toISOString(),
    summary: weatherCodes[code] || "Unknown",
    code,
    temperatureF: round(hourly.temperature_2m[weatherIndex], 0),
    precipitationProbability,
    windMph: round(windMph, 0),
    visibilityMiles: round(visibilityMeters / METERS_PER_MILE, 1),
    risk: riskFromWeather(code, windMph, precipitationProbability, visibilityMeters)
  };
}

async function forecastForSample(sample) {
  const data = await fetchJson(forecastUrlForSamples([sample]));
  return weatherFromForecastData(sample, Array.isArray(data) ? data[0] : data);
}

async function forecastsForSamples(samples) {
  if (samples.length === 0) {
    return [];
  }

  const data = await fetchJson(forecastUrlForSamples(samples), { timeoutMs: 15000 });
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

  const limitedSamples = samples.slice(0, MAX_WEATHER_POINTS);
  try {
    const forecasts = await forecastsForSamples(limitedSamples);
    return limitedSamples.map((sample, index) => ({
      ...sample,
      weather: forecasts[index]
    })).concat(samples.slice(MAX_WEATHER_POINTS));
  } catch (error) {
    warnings.push(`Batched weather lookup failed: ${error.message}`);
  }

  const enriched = await Promise.all(limitedSamples.map(async (sample) => {
    try {
      return {
        ...sample,
        weather: await forecastForSample(sample)
      };
    } catch (error) {
      warnings.push(`Weather lookup failed near mile ${sample.distanceMiles}: ${error.message}`);
      return {
        ...sample,
        weather: null,
        weatherError: error.message
      };
    }
  }));

  return enriched.concat(samples.slice(MAX_WEATHER_POINTS));
}

function summarize(samples) {
  const counts = samples.reduce(
    (accumulator, sample) => {
      const risk = sample.weather && sample.weather.risk;
      if (risk) {
        accumulator[risk] += 1;
      }
      return accumulator;
    },
    { low: 0, moderate: 0, high: 0 }
  );

  const worstRisk = counts.high > 0 ? "high" : counts.moderate > 0 ? "moderate" : "low";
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

async function planTrip(input = {}) {
  const fromQuery = required(input.from || input.departureCity, "Departure city");
  const toQuery = required(input.to || input.destinationCity, "Destination city");
  const departure = parseDeparture(input.departureTime || input.leaveAt);
  const intervalMinutes = Math.max(15, Math.min(120, Number(input.intervalMinutes || DEFAULT_INTERVAL_MINUTES)));

  const [from, to] = await Promise.all([geocodeCity(fromQuery), geocodeCity(toQuery)]);
  const route = await routeBetween(from, to);
  const warnings = [...route.warnings];
  const samples = sampleRoute(route, departure, intervalMinutes);
  const samplesWithWeather = await attachWeather(samples, warnings);

  return {
    generatedAt: new Date().toISOString(),
    from,
    to,
    departureTime: departure.toISOString(),
    intervalMinutes,
    route: {
      provider: route.provider,
      distanceMiles: round(route.distanceMeters / METERS_PER_MILE, 1),
      durationMinutes: Math.round(route.durationSeconds / 60),
      averageSpeedMph: round((route.distanceMeters / METERS_PER_MILE) / (route.durationSeconds / 3600), 0),
      speedLimitOffsetMph: SPEED_LIMIT_OFFSET_MPH,
      coordinates: downsampleCoordinates(route.coordinates).map(([lon, lat]) => [round(lon, 5), round(lat, 5)])
    },
    summary: summarize(samplesWithWeather),
    samples: samplesWithWeather,
    warnings
  };
}

module.exports = {
  planTrip,
  weatherCodes
};
