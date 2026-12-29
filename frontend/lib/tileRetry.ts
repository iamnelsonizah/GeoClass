import L from 'leaflet';

const TRIES = 6;

/**
 * Earth Engine refuses map tiles when too many are asked for at once, and Leaflet never asks
 * again, which leaves holes in the map. Ask again after a growing, slightly random pause.
 */
L.TileLayer.addInitHook(function (this: L.TileLayer) {
  const tries = new WeakMap<HTMLImageElement, number>();
  this.on('tileerror', ({ tile }: L.TileErrorEvent) => {
    const image = tile as HTMLImageElement;
    const n = tries.get(image) ?? 0;
    if (n >= TRIES || !image.src.includes('earthengine')) return;
    tries.set(image, n + 1);
    const { src } = image;
    setTimeout(() => {
      // Skip tiles the map has dropped since
      if (image.isConnected) image.src = src;
    }, 700 * 1.8 ** n * (0.6 + Math.random() * 0.8));
  });
});
