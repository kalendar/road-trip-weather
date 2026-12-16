(function (root) {
  const TILE_PIXELS = 256;
  const MAX_FIT_ZOOM = 12;
  const MAX_ZOOM = 16;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function mercator(lat, lon) {
    const radians = lat * Math.PI / 180;
    return [
      (lon + 180) / 360,
      (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2
    ];
  }

  function fitMapViewport(coordinates, width, height, { scale = 1, center } = {}) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [lon, lat] of coordinates) {
      const [x, y] = mercator(lat, lon);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }

    const padding = Math.min(48, width / 7, height / 7);
    const fitPixels = Math.min(
      (width - 2 * padding) / (maxX - minX),
      (height - 2 * padding) / (maxY - minY),
      TILE_PIXELS * 2 ** MAX_FIT_ZOOM
    );
    const minPixels = Math.min(fitPixels, Math.max(height, TILE_PIXELS));
    const maxPixels = TILE_PIXELS * 2 ** MAX_ZOOM;
    const worldPixels = clamp(fitPixels * scale, minPixels, maxPixels);
    const zoom = Math.max(0, Math.ceil(Math.log2(worldPixels / TILE_PIXELS)));
    const tilesPerAxis = 2 ** zoom;
    const tileSize = worldPixels / tilesPerAxis;
    const [centerX, centerY] = center || [(minX + maxX) / 2, (minY + maxY) / 2];
    const halfHeight = Math.min(0.5, height / (2 * worldPixels));
    const mapCenter = [clamp(centerX, 0, 1), clamp(centerY, halfHeight, 1 - halfHeight)];
    const left = mapCenter[0] - width / (2 * worldPixels);
    const top = mapCenter[1] - height / (2 * worldPixels);

    function project(lat, lon) {
      const [x, y] = mercator(lat, lon);
      return { x: (x - left) * worldPixels, y: (y - top) * worldPixels };
    }

    const tiles = [];
    const firstX = Math.floor(left * tilesPerAxis);
    const firstY = Math.max(0, Math.floor(top * tilesPerAxis));
    const lastX = Math.ceil((left + width / worldPixels) * tilesPerAxis);
    const lastY = Math.min(tilesPerAxis, Math.ceil((top + height / worldPixels) * tilesPerAxis));
    for (let x = firstX; x < lastX; x += 1) {
      for (let y = firstY; y < lastY; y += 1) {
        tiles.push({
          x: ((x % tilesPerAxis) + tilesPerAxis) % tilesPerAxis,
          y,
          left: x * tileSize - left * worldPixels,
          top: y * tileSize - top * worldPixels
        });
      }
    }

    return {
      zoom, tileSize, tiles, project,
      center: mapCenter,
      worldPixels,
      scale: worldPixels / fitPixels,
      canZoomIn: worldPixels < maxPixels,
      canZoomOut: worldPixels > minPixels
    };
  }

  if (typeof module === "object" && module.exports) module.exports = { fitMapViewport };
  else root.fitMapViewport = fitMapViewport;
})(globalThis);
