const assert = require("node:assert/strict");
const test = require("node:test");
const rows = require("../public/census-cities.json");
const { createCityCatalog } = require("../public/cities");
const { resolveCity } = require("../src/city-catalog");

const catalog = createCityCatalog(rows);

test("finds the closest Census place by geography, not by the route's endpoint states", () => {
  assert.equal(catalog.nearest(39.05668, -82.61765).name, "Jackson, OH");
  assert.equal(catalog.nearest(38.904243, -77.016524).name, "Washington, DC");

  const nearby = createCityCatalog([
    ["1", "Latitude offset", "WA", 48.4, -122, 1],
    ["2", "Longitude offset", "WA", 48, -121.5, 1]
  ]);
  assert.equal(nearby.nearest(48, -122).id, "2");
  assert.equal(createCityCatalog([]).nearest(48, -122), null);
});

test("the Census snapshot covers the lower 48 plus D.C., with no out-of-scope places", () => {
  const states = new Set(rows.map((row) => row[2]));
  const expected = "AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY";
  assert.deepEqual([...states].sort(), expected.split(" ").sort());
  assert.equal(catalog.byId.size, rows.length);
  assert.deepEqual(catalog.suggest("Honolulu"), []);
  assert.deepEqual(catalog.suggest("Anchorage, AK"), []);
  assert.equal(catalog.suggest("washing, dc")[0].name, "Washington, DC");
});

test("suggests matching city names, handles punctuation and narrows by state", () => {
  assert.ok(catalog.suggest("colum").some((city) => city.name === "Columbus, OH"));
  assert.ok(catalog.suggest("colum").some((city) => city.name === "Columbus, GA"));
  assert.equal(catalog.suggest("colum, oh")[0].id, "3918000");
  assert.equal(catalog.suggest("Columbus OH")[0].id, "3918000");
  assert.equal(catalog.suggest("st louis, mo")[0].id, "2965000");
  assert.equal(catalog.suggest("Nashville, TN")[0].id, "4752006");
  assert.equal(catalog.suggest("Springfield, MO")[0].id, "2970000");
});

test("a selected ID disambiguates even identical names and typed inputs must be unambiguous", () => {
  const options = catalog.suggest("Red Rock, AZ").filter((city) => city.city === "Red Rock");
  assert.equal(options.length, 2);
  assert.notEqual(options[0].detail, options[1].detail);
  for (const city of options) {
    assert.equal(resolveCity(city.name, city.id, "Departure city").lat, city.lat);
  }
  assert.throws(() => resolveCity("Columbus", undefined, "Departure city"), /more than one/i);
  assert.equal(resolveCity("columbus oh", undefined, "Departure city").id, "3918000");
  assert.equal(resolveCity("Hurricane, WV", undefined, "Departure city").id, "5439532");
});
