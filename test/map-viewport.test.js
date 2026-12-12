const assert = require("node:assert/strict");
const test = require("node:test");
const { fitMapViewport } = require("../public/map-viewport");

const route = [[-82.016672, 38.432265], [-82.61765, 39.05668], [-82.98518, 39.987367]];

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`);
}

for (const [width, height] of [[1140, 480], [345, 600], [590, 700]]) {
  test(`fits route and OSM tiles to a ${width}x${height} map without stretching`, () => {
    const { project, zoom, tileSize, tiles } = fitMapViewport(route, width, height);
    for (const [lon, lat] of route) {
      const { x, y } = project(lat, lon);
      assert.ok(x > 21 && x < width - 21 && y > 21 && y < height - 21);
    }
    assert.ok(tiles.some((tile) => tile.left <= 0 && tile.top <= 0));
    assert.ok(tiles.some((tile) => tile.left + tileSize >= width && tile.top + tileSize >= height));
    const grid = 2 ** zoom;
    for (const tile of tiles) {
      const latitude = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / grid))) * 180 / Math.PI;
      const longitude = (x) => x / grid * 360 - 180;
      const topLeft = project(latitude(tile.y), longitude(tile.x));
      const bottomRight = project(latitude(tile.y + 1), longitude(tile.x + 1));
      close(topLeft.x, tile.left);
      close(topLeft.y, tile.top);
      close(bottomRight.x - topLeft.x, tileSize);
      close(bottomRight.y - topLeft.y, tileSize);
    }
  });
}

test("centers a single location at a finite zoom", () => {
  const [lon, lat] = route[0];
  const viewport = fitMapViewport([[lon, lat]], 320, 640);
  assert.equal(viewport.zoom, 12);
  const point = viewport.project(lat, lon);
  close(point.x, 160);
  close(point.y, 320);
});
