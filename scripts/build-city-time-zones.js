const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { find } = require("geo-tz/now");
const catalog = require("../public/census-cities.json");

const zones = [];
const cities = Object.fromEntries(catalog.map(([id, name, state, lat, lon]) => {
  const [zone] = find(lat, lon);
  if (!zone) throw new Error(`Time zone unavailable for ${name}, ${state}.`);
  let index = zones.indexOf(zone);
  if (index === -1) index = zones.push(zone) - 1;
  return [id, index];
}));

writeFileSync(join(__dirname, "../src/city-time-zones.json"), JSON.stringify({ zones, cities }) + "\n");
console.log(`Wrote ${catalog.length} city time zones.`);
