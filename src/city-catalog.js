const { createCityCatalog } = require("../public/cities");
const catalog = createCityCatalog(require("../public/census-cities.json"));

function resolveCity(query, id, label) {
  if (typeof query !== "string" || !query.trim()) throw new Error(`${label} is required.`);

  const matches = catalog.exact(query);
  let city;
  if (id !== undefined) {
    city = catalog.byId.get(id);
    if (!matches.includes(city)) {
      throw new Error(`Select a valid ${label.toLowerCase()} in the lower 48 states or D.C.`);
    }
  } else if (matches.length > 1) {
    throw new Error(`More than one place matches "${query}". Select a suggestion or enter an unambiguous city and state.`);
  } else if (matches.length === 0) {
    throw new Error(`"${query}" is not a Census place in the lower 48 states or D.C.`);
  } else {
    [city] = matches;
  }

  return { query, id: city.id, name: city.name, lat: city.lat, lon: city.lon };
}

module.exports = { resolveCity };
