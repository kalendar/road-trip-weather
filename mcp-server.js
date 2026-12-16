const readline = require("readline");
const { planTrip } = require("./src/planner");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false
});

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function result(id, payload) {
  send({
    jsonrpc: "2.0",
    id,
    result: payload
  });
}

function error(id, code, message) {
  send({
    jsonrpc: "2.0",
    id,
    error: {
      code,
      message
    }
  });
}

const tool = {
  name: "plan_weather_road_trip",
  description: "Plan a driving route and return weather forecasts at predicted positions along the trip, every 30 minutes by default.",
  inputSchema: {
    type: "object",
    properties: {
      from: {
        type: "string",
        description: "Departure city and state in the lower 48 or D.C., such as Boston, MA."
      },
      to: {
        type: "string",
        description: "Destination city and state in the lower 48 or D.C., such as Portland, ME."
      },
      departureTime: {
        type: "string",
        description: "Departure date/time as an ISO string or local datetime string."
      },
      intervalMinutes: {
        type: "number",
        description: "Sampling interval in minutes. Defaults to 30."
      },
      onwardLegs: {
        type: "array",
        description: "Optional legs in driving order. Each leaves the previous destination.",
        items: {
          type: "object",
          properties: {
            to: { type: "string", description: "Destination city and state." },
            departureTime: { type: "string", description: "Local departure at the previous destination, YYYY-MM-DDTHH:mm with no UTC offset." }
          },
          required: ["to", "departureTime"]
        }
      }
    },
    required: ["from", "to", "departureTime"]
  }
};

async function handle(request) {
  if (!request || request.jsonrpc !== "2.0") {
    return;
  }

  if (request.method === "notifications/initialized") {
    return;
  }

  try {
    switch (request.method) {
      case "initialize":
        result(request.id, {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: {}
          },
          serverInfo: {
            name: "road-trip-weather",
            version: "0.1.0"
          }
        });
        break;

      case "ping":
        result(request.id, {});
        break;

      case "tools/list":
        result(request.id, {
          tools: [tool]
        });
        break;

      case "tools/call": {
        const params = request.params || {};
        if (params.name !== tool.name) {
          error(request.id, -32602, `Unknown tool: ${params.name}`);
          return;
        }

        const plan = await planTrip(params.arguments || {});
        result(request.id, {
          content: [
            {
              type: "text",
              text: JSON.stringify(plan, null, 2)
            }
          ]
        });
        break;
      }

      default:
        error(request.id, -32601, `Method not found: ${request.method}`);
    }
  } catch (caught) {
    error(request.id, -32000, caught.message || "Tool execution failed.");
  }
}

rl.on("line", (line) => {
  if (!line.trim()) {
    return;
  }

  try {
    const request = JSON.parse(line);
    handle(request);
  } catch (caught) {
    error(null, -32700, "Parse error.");
  }
});
