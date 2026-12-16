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
const mapScene = document.querySelector("#mapScene");
const mapLayers = document.querySelector("#mapLayers");
const zoomIn = document.querySelector("#zoomIn");
const zoomOut = document.querySelector("#zoomOut");
const fitRoute = document.querySelector("#fitRoute");
const forecastList = document.querySelector("#forecastList");
const warnings = document.querySelector("#warnings");
const appShell = document.querySelector(".app-shell");
const editTrip = document.querySelector("#editTrip");
const reverseTrip = document.querySelector("#reverseTrip");
const planTripButton = form.querySelector('[type="submit"]');
const departureInput = document.querySelector("#departureTime");
const toInput = document.querySelector("#to");
const fromPicker = createCityPicker(document.querySelector("#from"));
const toPicker = createCityPicker(toInput, refreshLegFields);
const onwardLegs = document.querySelector("#onwardLegs");
const legTemplate = document.querySelector("#legTemplate");
const addLeg = document.querySelector("#addLeg");
const mapLeg = document.querySelector("#mapLeg");
const mapLegPicker = document.querySelector("#mapLegPicker");
const showSavedTrips = document.querySelector("#showSavedTrips");
const saveTrip = document.querySelector("#saveTrip");
const savedTripsDialog = document.querySelector("#savedTripsDialog");
const savedTripsError = document.querySelector("#savedTripsError");
const noSavedTrips = document.querySelector("#noSavedTrips");
const savedTripList = document.querySelector("#savedTripList");
const { nextDayDeparture, sameItinerary, readSavedTrips, saveItinerary, removeItinerary } = savedTripTools;

let currentPlan = null;
let currentItinerary = null;
let isPlanning = false;
let renderedMap;
let mapCoordinates;
let visibleLegs;
let mapPosition = {};
let mapDrag;
const legFields = [];
let nextLegId = 0;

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

function setPlanning(planning) {
  isPlanning = planning;
  planningStatus.textContent = isPlanning ? "Planning\u2026" : "";
  planTripButton.disabled = isPlanning;
  reverseTrip.disabled = isPlanning;
  editTrip.disabled = isPlanning;
  addLeg.disabled = isPlanning;
  showSavedTrips.disabled = isPlanning;
  for (const { remove } of legFields) remove.disabled = isPlanning;
  updateSaveButton();
}

function formatTime(isoString, timeZone) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
    timeZone
  }).format(new Date(isoString));
}

function legDate(leg) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short", month: "short", day: "numeric", timeZone: leg.departureTimeZone
  }).format(new Date(leg.departureTime));
}

function refreshLegFields() {
  legFields.forEach((leg, index) => {
    const origin = index === 0 ? toInput : legFields[index - 1].destination;
    const originName = origin.value.trim();
    leg.fieldset.querySelector("legend").textContent = `Leg ${index + 2}`;
    leg.fieldset.querySelector(".leg-origin").textContent = `From: ${originName || "Previous destination"}`;
    leg.remove.setAttribute("aria-label", `Remove leg ${index + 2}`);
  });
  reverseTrip.classList.toggle("hidden", legFields.length > 0);
}

function addLegFields({ focus = true, refresh = true } = {}) {
  planningError.textContent = "";
  const previousDeparture = legFields.at(-1)?.departure.value ?? departureInput.value;
  const fieldset = legTemplate.content.firstElementChild.cloneNode(true);
  const destination = fieldset.querySelector('[role="combobox"]');
  const departure = fieldset.querySelector('input[type="datetime-local"]');
  departure.value = nextDayDeparture(previousDeparture);
  const remove = fieldset.querySelector(".remove-leg");
  const origin = fieldset.querySelector(".leg-origin");
  const listbox = fieldset.querySelector('[role="listbox"]');
  destination.id = `leg-destination-${++nextLegId}`;
  origin.id = `${destination.id}-origin`;
  listbox.id = `${destination.id}-options`;
  destination.setAttribute("aria-controls", listbox.id);
  destination.setAttribute("aria-describedby", origin.id);
  departure.setAttribute("aria-describedby", origin.id);
  listbox.setAttribute("aria-label", "Destination cities");
  fieldset.querySelector(".city-field label").htmlFor = destination.id;
  onwardLegs.append(fieldset);
  const picker = createCityPicker(destination, refreshLegFields);
  const leg = { fieldset, destination, departure, remove, picker };
  legFields.push(leg);
  if (refresh) refreshLegFields();
  if (focus) destination.focus();
  remove.addEventListener("click", () => {
    const index = legFields.indexOf(leg);
    legFields.splice(index, 1);
    fieldset.remove();
    planningError.textContent = "";
    refreshLegFields();
    (legFields[index]?.destination || addLeg).focus();
  });
  return leg;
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

function forecastSourceText(weather, timeZone) {
  if (!weather?.forecastTime) return "";
  const interval = weather.forecastIntervalMinutes === 60 ? "Hourly" : "15-min";
  return `${interval} forecast · ${formatTime(weather.forecastTime, timeZone)}`;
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

function renderMap(force = false) {
  const plan = currentPlan;
  const width = mapCanvas.clientWidth;
  const height = mapCanvas.clientHeight;
  if (!plan || !width || !height || (!force && renderedMap?.plan === plan && renderedMap.width === width && renderedMap.height === height)) return;

  const viewport = fitMapViewport(mapCoordinates, width, height, mapPosition);
  const path = visibleLegs.map((leg) => routePath(leg, viewport.project)).join(" ");
  const points = visibleLegs.flatMap((leg) => leg.samples.map((sample) => [leg, sample]))
    .map(([leg, sample], index) => {
      const point = viewport.project(sample.lat, sample.lon);
      if (point.x < 0 || point.x > width || point.y < 0 || point.y > height) return "";
      const kind = weatherKind(sample.weather);
      const time = formatTime(sample.eta, leg.departureTimeZone);
      const tooltip = [time, weatherText(sample), forecastSourceText(sample.weather, leg.departureTimeZone)].filter(Boolean).join(" · ");
      return `<button class="map-point ${kind}" style="left:${point.x}px;top:${point.y}px" title="${tooltip}" data-index="${index}" aria-label="${weatherLabel(kind)} forecast at ${time}">${weatherIcon(sample, "marker-icon")}</button>`;
    })
    .join("");

  const focused = document.activeElement;
  const focusIndex = renderedMap?.plan === plan && mapLayers.contains(focused) ? focused.dataset.index : undefined;
  mapLayers.innerHTML = `
    <div class="tile-layer" aria-hidden="true">
      ${renderTiles(viewport)}
    </div>
    <svg class="map-route" aria-hidden="true">
      <path d="${path}" fill="none" stroke="rgba(255,255,255,0.98)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"></path>
      <path d="${path}" fill="none" stroke="#075b62" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></path>
    </svg>
    ${points}
  `;
  renderedMap = { plan, width, height, viewport };
  zoomIn.setAttribute("aria-disabled", String(!viewport.canZoomIn));
  zoomOut.setAttribute("aria-disabled", String(!viewport.canZoomOut));
  if (focusIndex !== undefined) {
    (mapLayers.querySelector(`[data-index="${focusIndex}"]`) || mapScene).focus({ preventScroll: true });
  }
}

function zoomMap(direction) {
  const viewport = renderedMap?.viewport;
  if (!viewport || !(direction > 0 ? viewport.canZoomIn : viewport.canZoomOut)) return;
  mapPosition.scale = viewport.scale * 2 ** direction;
  renderMap(true);
}

function resetMap() {
  mapPosition = {};
  renderMap(true);
}

function selectMapLeg() {
  const legs = currentPlan.legs || [currentPlan];
  visibleLegs = mapLeg.value === "all" ? legs : [legs[Number(mapLeg.value)]];
  mapCoordinates = visibleLegs.flatMap((leg) => leg.route.coordinates.concat(
    leg.samples.map(({ lat, lon }) => [lon, lat])
  ));
  renderedMap = undefined;
  resetMap();
}

function panMap(dx, dy) {
  const viewport = renderedMap?.viewport;
  if (!viewport || (!dx && !dy)) return;
  const [x, y] = viewport.center;
  mapPosition.center = [x - dx / viewport.worldPixels, y - dy / viewport.worldPixels];
  renderMap(true);
}

function handleMapKey(event) {
  if (event.target !== mapScene || event.altKey || event.ctrlKey || event.metaKey) return;
  switch (event.key) {
    case "+": case "=": zoomMap(1); break;
    case "-": zoomMap(-1); break;
    case "Home": resetMap(); break;
    case "ArrowLeft": panMap(64, 0); break;
    case "ArrowRight": panMap(-64, 0); break;
    case "ArrowUp": panMap(0, 64); break;
    case "ArrowDown": panMap(0, -64); break;
    default: return;
  }
  event.preventDefault();
}

function finishMapDrag(event) {
  if (event.pointerId !== mapDrag?.id) return;
  const { x, y } = mapDrag;
  mapDrag = undefined;
  mapLayers.style.transform = "";
  mapScene.classList.remove("dragging");
  if (event.type === "pointerup") panMap(event.clientX - x, event.clientY - y);
}

function renderLegForecast(list, plan, catalog) {
  const timeZone = plan.departureTimeZone;
  const locations = plan.samples.map((sample, index) => {
    if (index === 0) return plan.from.name;
    if (index === plan.samples.length - 1) return plan.to.name;
    return catalog.nearest(sample.lat, sample.lon)?.name || "Town unavailable";
  });
  list.innerHTML = plan.samples
    .map((sample) => {
      const weather = sample.weather;
      const details = weather ? [
        weather.precipitationProbability == null ? "" : `${weather.precipitationProbability}% hourly precip chance`,
        weather.windMph == null ? "" : `${weather.windMph} mph wind`,
        weather.visibilityMiles == null ? "" : `${weather.visibilityMiles} mi visibility`
      ].filter(Boolean).join(" · ") : "";
      const source = forecastSourceText(weather, timeZone);

      return `
        <article class="forecast-card">
          ${weatherIcon(sample, "list-icon")}
          <div class="forecast-main">
            <h3>${formatTime(sample.eta, timeZone)}</h3>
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
  list.querySelectorAll("h3").forEach((heading, index) => {
    heading.textContent += ` · ${locations[index]}`;
  });
}

function renderList(plan, catalog) {
  forecastList.replaceChildren();
  if (!plan.legs) {
    renderLegForecast(forecastList, plan, catalog);
    return;
  }
  for (const [index, leg] of plan.legs.entries()) {
    const group = document.createElement("section");
    group.className = "forecast-leg";
    const date = document.createElement("p");
    date.className = "leg-date";
    date.textContent = `Leg ${index + 1} · ${legDate(leg)}`;
    const heading = document.createElement("h3");
    heading.textContent = `${leg.from.name} to ${leg.to.name}`;
    const list = document.createElement("div");
    list.className = "forecast-list";
    renderLegForecast(list, leg, catalog);
    group.append(date, heading, list);
    forecastList.append(group);
  }
}

function renderWarnings(plan) {
  if (!plan.warnings || plan.warnings.length === 0) {
    warnings.classList.add("hidden");
    warnings.textContent = "";
    return;
  }

  warnings.classList.remove("hidden");
  warnings.replaceChildren(...plan.warnings.map((warning) => {
    const line = document.createElement("div");
    line.textContent = warning;
    return line;
  }));
}

function renderPlan(plan, catalog, itinerary) {
  currentPlan = plan;
  currentItinerary = itinerary;
  appShell.classList.add("trip-planned");
  editTrip.classList.remove("hidden");
  emptyState.classList.add("hidden");
  results.classList.remove("hidden");
  document.querySelector("#routeProvider").textContent = `${plan.route.provider.toUpperCase()} route`;
  document.querySelector("#routeTitle").textContent = `${plan.from.name} to ${plan.to.name}`;
  document.querySelector("#distance").textContent = plan.route.distanceMiles;
  document.querySelector("#duration").textContent = formatDuration(plan.route.durationMinutes);
  document.querySelector("#risk").textContent = riskLabel(plan.summary.worstRisk);
  mapLeg.replaceChildren(new Option("Full trip", "all"), ...(plan.legs || []).map((leg, index) =>
    new Option(`Leg ${index + 1} · ${legDate(leg)} · ${leg.to.name}`, String(index))
  ));
  mapLegPicker.classList.toggle("hidden", !plan.legs);
  selectMapLeg();
  renderList(plan, catalog);
  renderWarnings(plan);
  updateSaveButton();
}

function reopenPlanner() {
  appShell.classList.remove("trip-planned");
  editTrip.classList.add("hidden");
  updateSaveButton();
  document.querySelector("#from").focus();
}

function updateSaveButton() {
  saveTrip.classList.toggle("hidden", !currentItinerary || !appShell.classList.contains("trip-planned"));
  let alreadySaved = false;
  try {
    alreadySaved = !!currentItinerary && readSavedTrips(localStorage).some((trip) => sameItinerary(trip, currentItinerary));
  } catch {
    // Keep the action available so saving can report a storage error.
  }
  saveTrip.querySelector("span").textContent = alreadySaved ? "Saved" : "Save trip";
  saveTrip.disabled = isPlanning || alreadySaved;
}

function saveCurrentTrip() {
  try {
    saveItinerary(localStorage, currentItinerary);
    planningError.textContent = "";
    updateSaveButton();
    showSavedTrips.focus();
  } catch {
    planningError.textContent = "This browser could not save the trip. Check your storage settings and try again.";
  }
}

function showSavedTripList() {
  savedTripsError.textContent = "";
  savedTripList.replaceChildren();
  noSavedTrips.hidden = true;
  let trips;
  try {
    trips = readSavedTrips(localStorage);
  } catch {
    savedTripsError.textContent = "Saved trips could not be read from this browser.";
    return;
  }
  noSavedTrips.hidden = trips.length > 0;
  for (const [index, trip] of trips.entries()) {
    const row = document.createElement("li");
    const title = document.createElement("h3");
    title.textContent = `${trip.from} to ${trip.onwardLegs.at(-1)?.to || trip.to}`;
    const meta = document.createElement("p");
    meta.className = "saved-trip-meta";
    const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
    const count = trip.onwardLegs.length + 1;
    meta.textContent = `${date.format(new Date(trip.departureTime))} · ${count} ${count === 1 ? "leg" : "legs"}`;
    const actions = document.createElement("div");
    actions.className = "saved-trip-row-actions";
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = "Open trip";
    open.addEventListener("click", () => openSavedTrip(trip));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "secondary-action";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove saved trip: ${title.textContent}`);
    remove.addEventListener("click", () => {
      try {
        removeItinerary(localStorage, trip);
        updateSaveButton();
        showSavedTripList();
        const next = savedTripList.children[index] || savedTripList.lastElementChild;
        (next?.querySelector("button") || savedTripsDialog.querySelector("[autofocus]")).focus();
      } catch {
        savedTripsError.textContent = "This browser could not remove the saved trip.";
      }
    });
    actions.append(open, remove);
    row.append(title, meta, actions);
    savedTripList.append(row);
  }
}

async function openSavedTrip(trip) {
  savedTripsDialog.close();
  planningError.textContent = "";
  setPlanning(true);
  try {
    const catalog = await loadCityCatalog();
    function restoreCity(picker, name, id) {
      const city = catalog.byId.get(id);
      picker.setValue(city?.name || name, city);
    }
    restoreCity(fromPicker, trip.from, trip.fromCityId);
    restoreCity(toPicker, trip.to, trip.toCityId);
    departureInput.value = datetimeLocalValue(new Date(trip.departureTime));
    departureInput.setCustomValidity("");
    setDepartureMinimum();
    onwardLegs.replaceChildren();
    legFields.length = 0;
    for (const saved of trip.onwardLegs) {
      const leg = addLegFields({ focus: false, refresh: false });
      restoreCity(leg.picker, saved.to, saved.toCityId);
      leg.departure.value = saved.departureTime;
    }
    refreshLegFields();
    currentPlan = null;
    currentItinerary = null;
    results.classList.add("hidden");
    emptyState.classList.remove("hidden");
    reopenPlanner();
    if (Date.parse(trip.departureTime) < minimumDepartureDate().getTime()) {
      planningError.textContent = "This trip's first departure has passed. Update the departure dates, then plan the trip again.";
      departureInput.focus();
      return;
    }
    renderPlan(await requestPlan(trip), catalog, trip);
  } catch (error) {
    planningError.textContent = error.message;
    planningError.scrollIntoView({ block: "nearest" });
  } finally {
    setPlanning(false);
    if (appShell.classList.contains("trip-planned")) showSavedTrips.focus();
  }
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
  if (!payload?.route || !(Array.isArray(payload.samples) || payload.legs?.length > 1)) {
    throw new Error("The trip planner did not return a route. Try again in a moment.");
  }
  return payload;
}

async function submitTrip(event) {
  event.preventDefault();
  if (planTripButton.disabled) return;
  planningError.textContent = "";
  setDepartureMinimum();
  const departureDate = localDateFromInput(departureInput.value);
  const minimumDate = localDateFromInput(departureInput.min);
  if (!departureDate || !minimumDate || departureDate < minimumDate) {
    departureInput.setCustomValidity("Choose a departure time that is not in the past.");
    departureInput.reportValidity();
    return;
  }
  departureInput.setCustomValidity("");
  const data = { departureTime: departureDate.toISOString() };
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
    if (legFields.length) {
      data.onwardLegs = [];
      for (const { picker, departure } of legFields) {
        const destination = picker.resolve(catalog);
        if (!destination) return;
        data.onwardLegs.push({ to: destination.name, toCityId: destination.id, departureTime: departure.value });
        picker.close();
      }
    }
    fromPicker.close();
    toPicker.close();
    renderPlan(await requestPlan(data), catalog, data);
  } catch (error) {
    if (appShell.classList.contains("trip-planned")) reopenPlanner();
    planningError.textContent = error.message;
    planningError.scrollIntoView({ block: "nearest" });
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
toInput.addEventListener("input", refreshLegFields);
onwardLegs.addEventListener("input", refreshLegFields);
addLeg.addEventListener("click", () => addLegFields());
saveTrip.addEventListener("click", saveCurrentTrip);
showSavedTrips.addEventListener("click", () => {
  showSavedTripList();
  savedTripsDialog.showModal();
});
window.addEventListener("storage", () => {
  updateSaveButton();
  if (savedTripsDialog.open) showSavedTripList();
});
mapLeg.addEventListener("change", selectMapLeg);
mapTab.addEventListener("click", () => switchView("map"));
listTab.addEventListener("click", () => switchView("list"));
zoomIn.addEventListener("click", () => zoomMap(1));
zoomOut.addEventListener("click", () => zoomMap(-1));
fitRoute.addEventListener("click", resetMap);
mapScene.addEventListener("keydown", handleMapKey);
mapScene.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0 || event.target.closest("button")) return;
  mapDrag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  mapScene.setPointerCapture(event.pointerId);
  mapScene.classList.add("dragging");
});
mapScene.addEventListener("pointermove", (event) => {
  if (event.pointerId !== mapDrag?.id) return;
  mapLayers.style.transform = `translate(${event.clientX - mapDrag.x}px, ${event.clientY - mapDrag.y}px)`;
});
mapScene.addEventListener("pointerup", finishMapDrag);
mapScene.addEventListener("pointercancel", finishMapDrag);
mapScene.addEventListener("lostpointercapture", finishMapDrag);
new ResizeObserver(() => renderMap()).observe(mapCanvas);

loadCityCatalog().catch(() => {});
setDefaultDeparture();
setInterval(setDepartureMinimum, 60000);
