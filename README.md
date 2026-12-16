# Road Trip Weather

A mobile-first road trip weather planner. Users enter a departure city, destination city, and leave time; the app estimates the driving route, samples predicted positions every 30 minutes plus the destination, and matches each point to the closest 15-minute forecast, with hourly conditions as a fallback.

## Live app

https://roadtrippy.netlify.app

## Run the web app

```bash
npm ci
npm start
```

Open `http://localhost:5173`.

The planner uses public APIs:

- OSRM for driving routes and route timing
- Open-Meteo for 15-minute and hourly forecasts. Precipitation probability refers to the hour ending at the forecast hour boundary, not a 15-minute chance.

If OSRM is unavailable, the planner falls back to an estimated route between endpoints. Weather forecasts still require network access.

Use **Add destination** to extend a trip. Each added leg starts at the previous destination and uses that city's local time. A departure cannot be earlier than the previous leg's estimated arrival. The map can show the full route or an individual leg; the forecast list groups stops by leg and departure date.

New legs start with the previous leg's departure time on the next calendar day. After planning, use **Save trip** to keep the itinerary in the current browser, then open it from **Saved trips** to request fresh forecasts. If the first departure has passed, the itinerary opens for editing instead.

## City data

Autocomplete and routing endpoints use representative coordinates from the [2026 U.S. Census Places Gazetteer](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html), limited to the lower 48 states and D.C. The browser searches the bundled catalog without sending keystrokes to a geocoder. Places that aren't in the Census file won't appear.

To rebuild the catalog and its city time-zone lookup (using [geo-tz](https://github.com/evansiroky/node-geo-tz)) from the official national archive:

```bash
unzip -p 2026_Gaz_place_national.zip 2026_Gaz_place_national.txt | node scripts/build-cities.js
```

The derived time-zone lookup, `src/city-time-zones.json`, uses [Timezone Boundary Builder](https://github.com/evansiroky/timezone-boundary-builder) data derived from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The lookup is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

## MCP server

Run the MCP server with:

```bash
npm run mcp
```

Example Claude Desktop-style command configuration:

```json
{
  "mcpServers": {
    "road-trip-weather": {
      "command": "node",
      "args": ["/Users/david/Documents/Better Drive Weather/mcp-server.js"]
    }
  }
}
```

The server exposes one tool:

- `plan_weather_road_trip`

Input:

```json
{
  "from": "Boston, MA",
  "to": "Portland, ME",
  "departureTime": "2027-07-05T08:00:00-04:00",
  "intervalMinutes": 30,
  "onwardLegs": [
    { "to": "Bangor, ME", "departureTime": "2027-07-06T08:00" }
  ]
}
```

Omit `onwardLegs` for a single-leg plan. Specify an explicit offset for the first departure when calling the tool; onward departure strings use the previous destination's clock without an offset.
