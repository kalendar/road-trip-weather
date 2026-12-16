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

test("zooming scales both axes around the center and can return to the fitted route", () => {
  const [lon, lat] = route[0];
  const width = 345;
  const height = 600;
  const fit = fitMapViewport(route, width, height);
  const zoomed = fitMapViewport(route, width, height, { scale: fit.scale * 2 });
  const point = fit.project(lat, lon);
  const larger = zoomed.project(lat, lon);
  close(larger.x - width / 2, 2 * (point.x - width / 2));
  close(larger.y - height / 2, 2 * (point.y - height / 2));
  const restored = fitMapViewport(route, width, height, { scale: zoomed.scale / 2 });
  assert.deepEqual(restored.project(lat, lon), point);

  const closeUp = fitMapViewport(route, width, height, { scale: 1e6 });
  assert.equal(closeUp.zoom, 16);
  assert.equal(closeUp.canZoomIn, false);
  assert.equal(fitMapViewport(route, width, height, { scale: 0 }).canZoomOut, false);
});

test("panning shifts route points and tile positions by the same pixel offset", () => {
  const fit = fitMapViewport(route, 345, 600, { scale: 2 });
  const [x, y] = fit.center;
  const moved = fitMapViewport(route, 345, 600, {
    scale: fit.scale,
    center: [x - 32 / fit.worldPixels, y + 18 / fit.worldPixels]
  });
  const [lon, lat] = route[0];
  close(moved.project(lat, lon).x - fit.project(lat, lon).x, 32);
  close(moved.project(lat, lon).y - fit.project(lat, lon).y, -18);
  const tile = fit.tiles.find(({ x, y }) => moved.tiles.some((other) => other.x === x && other.y === y));
  const movedTile = moved.tiles.find(({ x, y }) => x === tile.x && y === tile.y);
  close(movedTile.left - tile.left, 32);
  close(movedTile.top - tile.top, -18);
});
