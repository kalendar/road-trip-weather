# Road Trip Weather

A mobile-first road trip weather planner. Users enter a departure city, destination city, and leave time; the app estimates the driving route, samples predicted positions every 30 minutes plus the destination, and matches each point to the closest 15-minute forecast, with hourly conditions as a fallback.

## Live app

https://roadtrippy.netlify.app

## Run the web app

```bash
npm start
```

Open `http://localhost:5173`.

The planner uses public APIs:

- OSRM for driving routes and route timing
- Open-Meteo for 15-minute and hourly forecasts. Precipitation probability refers to the hour ending at the forecast hour boundary, not a 15-minute chance.

If OSRM is unavailable, the planner falls back to an estimated route between endpoints. Weather forecasts still require network access.

## City data

Autocomplete and routing endpoints use representative coordinates from the [2026 U.S. Census Places Gazetteer](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html), limited to the lower 48 states and D.C. The browser searches the bundled catalog without sending keystrokes to a geocoder. Places that aren't in the Census file won't appear.

To rebuild the catalog from the official national archive:

```bash
unzip -p 2026_Gaz_place_national.zip 2026_Gaz_place_national.txt | node scripts/build-cities.js
```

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
  "departureTime": "2026-07-05T08:00:00",
  "intervalMinutes": 30
}
```
