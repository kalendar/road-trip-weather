const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const states = new Set("AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" "));
const shortNames = {
  "1303440": "Athens",
  "1304204": "Augusta",
  "1349008": "Macon",
  "2148006": "Louisville",
  "3001675": "Anaconda",
  "3011397": "Butte",
  "4732742": "Hartsville",
  "4752006": "Nashville"
};
const [header, ...lines] = readFileSync(0, "utf8").trimEnd().split(/\r?\n/);
const columns = header.split("|");
const indexes = ["GEOID", "NAME", "USPS", "INTPTLAT", "INTPTLONG", "ALAND_SQMI", "FUNCSTAT"].map((key) => columns.indexOf(key));
if (indexes.includes(-1)) throw new Error("Expected the Census Places Gazetteer's pipe-delimited columns.");

const entries = [];
for (const line of lines) {
  const fields = line.split("|");
  const [id, official, state, lat, lon, area, status] = indexes.map((index) => fields[index]);
  if (!states.has(state || "") || status === "I") continue;
  if (!/^\d{7}$/.test(id) || !lat || !lon || ![lat, lon, area].every((value) => Number.isFinite(Number(value)))) {
    throw new Error(`Incomplete Census place: ${line}`);
  }
  const name = shortNames[id] || official.replace(/ \(balance\)$/, "")
    .replace(/ (?:city|town|village|borough|municipality|corporation|CDP|urban county|unified government|metropolitan government|consolidated government)$/, "");
  entries.push({ official, status, row: [id, name, state, Number(lat), Number(lon), Number(area)] });
}

const displayGroups = new Map();
for (const entry of entries) {
  const [, name, state] = entry.row;
  const key = `${name}, ${state}`.toLowerCase();
  const group = displayGroups.get(key) || [];
  group.push(entry);
  displayGroups.set(key, group);
}

const cities = entries.filter(({ row: [, name, state], status }) =>
  status !== "N" || !displayGroups.get(`${name}, ${state}`.toLowerCase()).some((entry) => entry.status === "F")
);
const counts = new Map();
for (const { row: [, name, state] } of cities) {
  const key = `${name}, ${state}`.toLowerCase();
  counts.set(key, (counts.get(key) || 0) + 1);
}
for (const { official, row } of cities) {
  if (counts.get(`${row[1]}, ${row[2]}`.toLowerCase()) > 1) row.push(official);
}
if (new Set(cities.map(({ row }) => row[2])).size !== states.size || cities.length < 25000) {
  throw new Error("Expected a national Gazetteer with coverage of all 48 states plus DC.");
}

writeFileSync(join(__dirname, "../public/census-cities.json"), `[\n${cities.map(({ row }) => JSON.stringify(row)).join(",\n")}\n]\n`);
console.log(`Wrote ${cities.length} Census places.`);
require("./build-city-time-zones");
