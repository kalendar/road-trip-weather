# Road Trip Weather

A mobile-first road trip weather planner. Users enter a departure city, destination city, and leave time; the app estimates the driving route, samples predicted positions every 15 minutes, and fetches hourly weather forecasts for each point.

## Live app

https://roadtrippy.netlify.app

## Run the web app

```bash
npm start
```

Open `http://localhost:5173`.

The planner uses public APIs:

- Nominatim for city geocoding
- OSRM for driving routes and route timing
- Open-Meteo for hourly forecasts

If OSRM is unavailable, the planner falls back to an estimated route between endpoints. Weather forecasts still require network access.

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
  "intervalMinutes": 15
}
```
