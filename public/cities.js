(function (root) {
  function normalize(text) {
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/[.'\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }

  function unitVector(lat, lon) {
    const latitude = lat * Math.PI / 180;
    const longitude = lon * Math.PI / 180;
    const cosLat = Math.cos(latitude);
    return [cosLat * Math.cos(longitude), cosLat * Math.sin(longitude), Math.sin(latitude)];
  }

  function createCityCatalog(rows) {
    const cities = rows.map(([id, city, state, lat, lon, area, display]) => ({
      id, city, state, lat, lon, area,
      name: `${display || city}, ${state}`,
      cityKey: normalize(city),
      labelKey: normalize(display || city)
    }));
    const byId = new Map(cities.map((city) => [city.id, city]));
    let vectors;
    const states = new Set(cities.map((city) => city.state.toLowerCase()));
    const labelCounts = new Map();
    for (const { name } of cities) labelCounts.set(name, (labelCounts.get(name) || 0) + 1);
    for (const city of cities) {
      if (labelCounts.get(city.name) > 1) {
        city.detail = `${city.lat.toFixed(3)}°N, ${Math.abs(city.lon).toFixed(3)}°W`;
      }
    }

    function parse(text) {
      const comma = text.lastIndexOf(",");
      if (comma !== -1) {
        return [normalize(text.slice(0, comma)), normalize(text.slice(comma + 1))];
      }
      const name = normalize(text);
      const state = name.slice(-2);
      return name.endsWith(` ${state}`) && states.has(state)
        ? [name.slice(0, -3), state]
        : [name, ""];
    }

    function suggest(text, limit = 8) {
      const [name, state] = parse(text);
      if (name.length < 2) return [];
      const matches = [];
      for (const city of cities) {
        if (!city.state.toLowerCase().startsWith(state)) continue;
        if (city.cityKey === name || city.labelKey === name) matches.push([0, city]);
        else if (city.cityKey.startsWith(name) || city.labelKey.startsWith(name)) matches.push([1, city]);
        else if (city.cityKey.includes(` ${name}`)) matches.push([2, city]);
      }
      return matches.sort(([aRank, a], [bRank, b]) =>
        aRank - bRank || b.area - a.area || a.name.localeCompare(b.name)
      ).slice(0, limit).map(([, city]) => city);
    }

    function exact(text) {
      const [name, state] = parse(text);
      return cities.filter((city) => (city.labelKey === name || city.cityKey === name) &&
        (!state || city.state.toLowerCase() === state));
    }

    function nearest(lat, lon) {
      const [x, y, z] = unitVector(lat, lon);
      vectors ??= cities.map((city) => unitVector(city.lat, city.lon));
      let best = -Infinity;
      let index = -1;
      // A larger dot product means a shorter great-circle distance.
      for (let i = 0; i < vectors.length; i += 1) {
        const [a, b, c] = vectors[i];
        const score = x * a + y * b + z * c;
        if (score > best) {
          best = score;
          index = i;
        }
      }
      return cities[index] ?? null;
    }

    return { suggest, exact, nearest, byId };
  }

  if (typeof module === "object" && module.exports) module.exports = { createCityCatalog };
  else root.createCityCatalog = createCityCatalog;
})(globalThis);
