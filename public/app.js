const form = document.querySelector("#tripForm");
const planningStatus = document.querySelector("#planningStatus");
const planningError = document.querySelector("#planningError");
const emptyState = document.querySelector("#emptyState");
const results = document.querySelector("#results");
const mapTab = document.querySelector("#mapTab");
const listTab = document.querySelector("#listTab");
const mapView = document.querySelector("#mapView");
const listView = document.querySelector("#listView");
const mapCanvas = document.querySelector("#mapCanvas");
const forecastList = document.querySelector("#forecastList");
const warnings = document.querySelector("#warnings");
const appShell = document.querySelector(".app-shell");
const editTrip = document.querySelector("#editTrip");
const reverseTrip = document.querySelector("#reverseTrip");
const planTripButton = form.querySelector('[type="submit"]');
const departureInput = document.querySelector("#departureTime");
const fromPicker = createCityPicker(document.querySelector("#from"));
const toPicker = createCityPicker(document.querySelector("#to"));

let currentPlan = null;
let renderedMap;

function pad(value) {
  return String(value).padStart(2, "0");
}

function datetimeLocalValue(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localDateFromInput(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function minimumDepartureDate() {
  const date = new Date();
  date.setSeconds(0, 0);
  date.setMinutes(date.getMinutes() + 1);
  return date;
}

function setDepartureMinimum() {
  const input = document.querySelector("#departureTime");
  input.min = datetimeLocalValue(minimumDepartureDate());
}

function nextHalfHourOrHour(date = new Date()) {
  const rounded = new Date(date);
  rounded.setSeconds(0, 0);

  if (rounded.getMinutes() < 30) {
    rounded.setMinutes(30);
  } else {
    rounded.setHours(rounded.getHours() + 1, 0, 0, 0);
  }

  return rounded;
}

function setDefaultDeparture() {
  setDepartureMinimum();
  document.querySelector("#departureTime").value = datetimeLocalValue(nextHalfHourOrHour());
}

function setPlanning(isPlanning) {
  planningStatus.textContent = isPlanning ? "Planning\u2026" : "";
  planTripButton.disabled = isPlanning;
  reverseTrip.disabled = isPlanning;
  editTrip.disabled = isPlanning;
}

function formatTime(isoString) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short"
  }).format(new Date(isoString));
}

function formatDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (!hours) return `${mins}m`;
  if (!mins) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

function riskClass(sample) {
  return (sample.weather && sample.weather.risk) || "unknown";
}

function riskLabel(value) {
  if (!value) return "unknown";
  return value[0].toUpperCase() + value.slice(1);
}

function weatherText(sample) {
  if (!sample.weather) {
    return "Forecast unavailable";
  }
  const { summary, temperatureF } = sample.weather;
  return temperatureF == null ? summary : `${summary}, ${temperatureF}°F`;
}

function weatherKind(weather) {
  const { code, isDay } = weather || {};
  if (code == null) return "unknown";
  if (isDay === false && (code === 0 || code === 1)) return "clear-night";
  if (isDay === false && code === 2) return "partly-cloudy-night";
  if (code === 0) return "sunny";
  if ([1].includes(code)) return "mostly-sunny";
  if ([2].includes(code)) return "partly-cloudy";
  if ([3].includes(code)) return "cloudy";
  if ([45, 48].includes(code)) return "foggy";
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "rainy";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "snowy";
  if ([95, 96, 99].includes(code)) return "stormy";
  return "unknown";
}

function weatherLabel(kind) {
  return {
    sunny: "Sunny",
    "clear-night": "Clear night",
    "mostly-sunny": "Mostly sunny",
    "partly-cloudy": "Partly cloudy",
    "partly-cloudy-night": "Partly cloudy night",
    cloudy: "Mostly cloudy",
    foggy: "Foggy",
    rainy: "Rainy",
    snowy: "Snowy",
    stormy: "Stormy",
    unknown: "Unknown"
  }[kind] || "Unknown";
}

function iconForKind(kind) {
  const icons = {
    sunny: `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="8"></circle>
        <path d="M24 5v7M24 36v7M5 24h7M36 24h7M10.6 10.6l5 5M32.4 32.4l5 5M37.4 10.6l-5 5M15.6 32.4l-5 5"></path>
      </svg>`,
    "clear-night": `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M39 29A16 16 0 0 1 19 9a16 16 0 1 0 20 20Z"></path>
      </svg>`,
    "mostly-sunny": `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="19" cy="19" r="7"></circle>
        <path d="M19 5v5M19 28v5M5 19h5M28 19h5M9.1 9.1l3.6 3.6M29 29l3.8 3.8"></path>
        <path class="cloud-fill" d="M20 34h17a6 6 0 0 0 .5-12 9 9 0 0 0-17.1 2.1A5 5 0 0 0 20 34Z"></path>
      </svg>`,
    "partly-cloudy": `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="17" cy="18" r="6"></circle>
        <path d="M17 7v5M7 18h5M24.5 10.5l-3.2 3.2"></path>
        <path class="cloud-fill" d="M14 36h24a7 7 0 0 0 .5-14 11 11 0 0 0-21.1 2.8A6 6 0 0 0 14 36Z"></path>
      </svg>`,
    cloudy: `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path class="cloud-fill" d="M11 36h27a8 8 0 0 0 .7-16 12 12 0 0 0-23.2 3A7 7 0 0 0 11 36Z"></path>
      </svg>`,
    "partly-cloudy-night": `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M29 22A12 12 0 0 1 16 8a12 12 0 1 0 13 14Z"></path>
        <path class="cloud-fill" d="M14 36h24a7 7 0 0 0 .5-14 11 11 0 0 0-21.1 2.8A6 6 0 0 0 14 36Z"></path>
      </svg>`,
    foggy: `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path class="cloud-fill" d="M12 27h25a7 7 0 0 0 .6-14 11 11 0 0 0-21.2 2.7A6 6 0 0 0 12 27Z"></path>
        <path d="M8 34h32M11 40h26"></path>
      </svg>`,
    rainy: `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path class="cloud-fill" d="M11 28h27a8 8 0 0 0 .7-16 12 12 0 0 0-23.2 3A7 7 0 0 0 11 28Z"></path>
        <path class="rain" d="M17 34l-3 6M25 34l-3 6M33 34l-3 6"></path>
      </svg>`,
    snowy: `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path class="cloud-fill" d="M11 27h27a8 8 0 0 0 .7-16 12 12 0 0 0-23.2 3A7 7 0 0 0 11 27Z"></path>
        <path class="snow" d="M17 35h.1M24 40h.1M32 35h.1"></path>
      </svg>`,
    stormy: `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path class="cloud-fill" d="M11 27h27a8 8 0 0 0 .7-16 12 12 0 0 0-23.2 3A7 7 0 0 0 11 27Z"></path>
        <path class="bolt" d="M25 29l-6 10h6l-2 6 8-11h-6l2-5Z"></path>
      </svg>`,
    unknown: `
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="14"></circle>
        <path d="M20 20a4 4 0 1 1 6 3.5c-1.5.8-2 1.7-2 3.5M24 33h.1"></path>
      </svg>`
  };
  return icons[kind] || icons.unknown;
}

function weatherIcon(sample, extraClass = "") {
  const kind = weatherKind(sample.weather);
  return `<span class="weather-icon ${kind} ${extraClass}" title="${weatherLabel(kind)}">${iconForKind(kind)}<span class="sr-only">${weatherLabel(kind)}</span></span>`;
}

function forecastSourceText(weather) {
  if (!weather?.forecastTime) return "";
  const interval = weather.forecastIntervalMinutes === 60 ? "Hourly" : "15-min";
  return `${interval} forecast · ${formatTime(weather.forecastTime)}`;
}

function renderTiles({ tiles, zoom, tileSize }) {
  return tiles.map(({ x, y, left, top }) =>
    `<img class="map-tile" src="https://tile.openstreetmap.org/${zoom}/${x}/${y}.png" alt="" style="left:${left}px;top:${top}px;width:${tileSize}px;height:${tileSize}px">`
  ).join("");
}

function routePath(plan, project) {
  return plan.route.coordinates
    .map(([lon, lat], index) => {
      const point = project(lat, lon);
      return `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
    })
    .join(" ");
}

function renderMap() {
  const plan = currentPlan;
  const width = mapCanvas.clientWidth;
  const height = mapCanvas.clientHeight;
  if (!plan || !width || !height || (renderedMap?.plan === plan && renderedMap.width === width && renderedMap.height === height)) return;

  const coordinates = plan.route.coordinates.concat(plan.samples.map(({ lat, lon }) => [lon, lat]));
  const viewport = fitMapViewport(coordinates, width, height);
  const path = routePath(plan, viewport.project);
  const points = plan.samples
    .map((sample) => {
      const point = viewport.project(sample.lat, sample.lon);
      const kind = weatherKind(sample.weather);
      const tooltip = [formatTime(sample.eta), weatherText(sample), forecastSourceText(sample.weather)].filter(Boolean).join(" · ");
      return `<button class="map-point ${kind}" style="left:${point.x}px;top:${point.y}px" title="${tooltip}" data-index="${sample.index}" aria-label="${weatherLabel(kind)} forecast at mile ${sample.distanceMiles}">${weatherIcon(sample, "marker-icon")}</button>`;
    })
    .join("");

  const focused = document.activeElement;
  const focusIndex = renderedMap?.plan === plan && mapCanvas.contains(focused) ? focused.dataset.index : undefined;
  mapCanvas.innerHTML = `
    <div class="tile-layer" aria-hidden="true">
      ${renderTiles(viewport)}
    </div>
    <svg class="map-route" aria-hidden="true">
      <path d="${path}" fill="none" stroke="rgba(255,255,255,0.98)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"></path>
      <path d="${path}" fill="none" stroke="#075b62" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></path>
    </svg>
    ${points}
    <a class="map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
  `;
  renderedMap = { plan, width, height };
  if (focusIndex !== undefined) {
    mapCanvas.querySelector(`[data-index="${focusIndex}"]`)?.focus({ preventScroll: true });
  }
}

function renderList(plan) {
  forecastList.innerHTML = plan.samples
    .map((sample) => {
      const weather = sample.weather;
      const details = weather ? [
        weather.precipitationProbability == null ? "" : `${weather.precipitationProbability}% hourly precip chance`,
        weather.windMph == null ? "" : `${weather.windMph} mph wind`,
        weather.visibilityMiles == null ? "" : `${weather.visibilityMiles} mi visibility`
      ].filter(Boolean).join(" · ") : "";
      const source = forecastSourceText(weather);

      return `
        <article class="forecast-card">
          ${weatherIcon(sample, "list-icon")}
          <div class="forecast-main">
            <h3>${formatTime(sample.eta)} · Mile ${sample.distanceMiles}</h3>
            <div class="weather-row">
              <span>${weatherText(sample)}</span>
              <span>${riskLabel(riskClass(sample))} risk</span>
            </div>
            <div class="meta-row">
              <span>${details || (weather ? "No additional forecast details" : "")}</span>
              <span>${sample.speedMph} mph</span>
            </div>
            ${source ? `<div class="meta-row">${source}</div>` : ""}
          </div>
        </article>
      `;
    })
    .join("");
}

function renderWarnings(plan) {
  if (!plan.warnings || plan.warnings.length === 0) {
    warnings.classList.add("hidden");
    warnings.textContent = "";
    return;
  }

  warnings.classList.remove("hidden");
  warnings.innerHTML = plan.warnings.map((warning) => `<div>${warning}</div>`).join("");
}

function renderPlan(plan) {
  currentPlan = plan;
  appShell.classList.add("trip-planned");
  editTrip.classList.remove("hidden");
  emptyState.classList.add("hidden");
  results.classList.remove("hidden");
  document.querySelector("#routeProvider").textContent = `${plan.route.provider.toUpperCase()} route`;
  document.querySelector("#routeTitle").textContent = `${plan.from.name} to ${plan.to.name}`;
  document.querySelector("#distance").textContent = plan.route.distanceMiles;
  document.querySelector("#duration").textContent = formatDuration(plan.route.durationMinutes);
  document.querySelector("#risk").textContent = riskLabel(plan.summary.worstRisk);
  renderMap();
  renderList(plan);
  renderWarnings(plan);
}

function reopenPlanner() {
  appShell.classList.remove("trip-planned");
  editTrip.classList.add("hidden");
  document.querySelector("#from").focus();
}

function reverseRoute() {
  planningError.textContent = "";
  const from = fromPicker.getValue();
  fromPicker.setValue(...toPicker.getValue());
  toPicker.setValue(...from);
  if (!appShell.classList.contains("trip-planned")) return;

  setDepartureMinimum();
  if (!departureInput.validity.valid) {
    reopenPlanner();
    departureInput.focus();
    departureInput.reportValidity();
    return;
  }
  form.requestSubmit();
}

function switchView(view) {
  const isMap = view === "map";
  mapTab.classList.toggle("active", isMap);
  listTab.classList.toggle("active", !isMap);
  mapTab.setAttribute("aria-selected", String(isMap));
  listTab.setAttribute("aria-selected", String(!isMap));
  mapView.classList.toggle("hidden", !isMap);
  listView.classList.toggle("hidden", isMap);
}

async function requestPlan(data) {
  let response;
  let responseText;
  try {
    response = await fetch("/api/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    responseText = await response.text();
  } catch {
    throw new Error("Could not connect to the trip planner. Check your connection and try again.");
  }

  let payload;
  try {
    payload = JSON.parse(responseText);
  } catch {
    const reason = response.status === 504 ? "The trip planner timed out" : "The trip planner returned an unexpected response";
    throw new Error(`${reason} (HTTP ${response.status}). Try again in a moment.`);
  }
  if (typeof payload?.error === "string" && payload.error.trim()) throw new Error(payload.error);
  if (!response.ok) throw new Error(`The trip planner could not complete the request (HTTP ${response.status}). Try again in a moment.`);
  if (!payload?.route || !Array.isArray(payload.samples)) {
    throw new Error("The trip planner did not return a route. Try again in a moment.");
  }
  return payload;
}

async function submitTrip(event) {
  event.preventDefault();
  if (planTripButton.disabled) return;
  planningError.textContent = "";
  setDepartureMinimum();
  const data = Object.fromEntries(new FormData(form).entries());
  const departureDate = localDateFromInput(data.departureTime);
  const minimumDate = localDateFromInput(departureInput.min);
  if (!departureDate || !minimumDate || departureDate < minimumDate) {
    departureInput.setCustomValidity("Choose a departure time that is not in the past.");
    departureInput.reportValidity();
    return;
  }
  departureInput.setCustomValidity("");
  data.departureTime = departureDate.toISOString();
  setPlanning(true);

  try {
    const catalog = await loadCityCatalog();
    const from = fromPicker.resolve(catalog);
    const to = from && toPicker.resolve(catalog);
    if (!from || !to) return;
    data.from = from.name;
    data.to = to.name;
    data.fromCityId = from.id;
    data.toCityId = to.id;
    fromPicker.close();
    toPicker.close();
    renderPlan(await requestPlan(data));
  } catch (error) {
    if (appShell.classList.contains("trip-planned")) reopenPlanner();
    planningError.textContent = error.message;
  } finally {
    setPlanning(false);
  }
}

function clearDepartureError() {
  document.querySelector("#departureTime").setCustomValidity("");
}

form.addEventListener("submit", submitTrip);
document.querySelector("#departureTime").addEventListener("input", clearDepartureError);
document.querySelector("#departureTime").addEventListener("change", clearDepartureError);
editTrip.addEventListener("click", reopenPlanner);
reverseTrip.addEventListener("click", reverseRoute);
mapTab.addEventListener("click", () => switchView("map"));
listTab.addEventListener("click", () => switchView("list"));
new ResizeObserver(renderMap).observe(mapCanvas);

loadCityCatalog().catch(() => {});
setDefaultDeparture();
setInterval(setDepartureMinimum, 60000);
