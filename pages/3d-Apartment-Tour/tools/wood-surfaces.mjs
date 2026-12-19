// Apartment-sized wood maps use non-repeating grain and individually laid boards.
// Reuse Forest Drift's noise and normal baker without changing its game materials.
export function generateWoodSurface(type, scene, { SurfaceCanvas, finalizeSurface, gradientNoise, hash01 }) {
  const planks = type === 'planks';
  const painted = type === 'painted-timber';
  const width = planks ? 16 : 5;
  const height = planks ? 12 : painted ? 1.3 : 3;
  const size = 1024;
  const seed = scene === 'flat-11' ? 21463 : 43517;
  const canvas = new SurfaceCanvas(size, width, height);
  const count = planks ? Math.round(height / 0.165) : 1;
  const boardWidth = height / count;
  const rows = Array.from({ length: count }, (_, row) => {
    let start = planks ? -1.9 * hash01(row, 12, seed) : 0;
    const boards = [];
    for (let index = 0; start < width; index++) {
      const end = planks ? start + 0.85 + 1.65 * hash01(row, index, seed) : width;
      boards.push({
        start, end,
        id: row * 101 + index + seed,
        tone: (hash01(row, index, seed + 41) - 0.5) * 0.11,
        phase: hash01(row, index, seed + 199) * 11,
        knotX: start + (end - start) * hash01(row, index, seed + 7),
        knotY: (0.15 + 0.7 * hash01(row, index, seed + 15)) * boardWidth,
        knot: hash01(row, index, seed + 101) < 0.3,
      });
      start = end;
    }
    return boards;
  });
  const noise = (x, y, layer) => gradientNoise(x, y, 4096, 4096, layer);
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) * height / size;
    const row = Math.min(count - 1, Math.floor(v / boardWidth));
    const across = v - row * boardWidth;
    const boards = rows[row];
    let index = 0;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * width / size;
      if (u > boards[index].end) index++;
      const board = boards[index];
      const along = u - board.start;
      const sweep = noise(along * 0.95, across * 9 + board.phase, board.id) * 0.036;
      const grainY = across + sweep + board.phase;
      const figure = noise(along * 0.7, grainY * 27, board.id + 31);
      const streak = noise(along * 3.6, grainY * 92, board.id + 73);
      const fibre = noise(along * 12, grainY * 155, board.id + 127);
      const tone = noise(along * 1.8, across * 4, board.id + 211);
      const distance = Math.min(across, boardWidth - across, along, board.end - u);
      const seam = planks ? 1 - Math.min(1, distance / 0.007) : 0;
      const dx = (u - board.knotX) / 0.068;
      const dy = (across - board.knotY) / 0.023;
      const knot = board.knot ? Math.exp(-(dx * dx + dy * dy) * 0.95) : 0;
      const brightness = 0.79 + board.tone + tone * 0.055 + figure * 0.105 + streak * 0.046 +
        fibre * 0.024 - seam * 0.23 - knot * 0.13;
      const pixel = y * size + x;
      const shade = painted ? 0.79 + (brightness - 0.79) * 0.32 : brightness;
      canvas.setColor(pixel, [shade, shade, shade]);
      canvas.height[pixel] = figure * 0.00045 + streak * 0.00025 - seam * 0.0014 - knot * 0.00035;
      canvas.roughness[pixel] = 0.72;
    }
  }
  return finalizeSurface(canvas, { normalStrength: painted ? 0.12 : 0.85, ormSize: 32 });
}

// Map each piece to a different area of the grain, retaining the authored UV
// orientation and seams while keeping the entire piece inside the bake.
export function fitWoodUV(uv, seed, hash01) {
  const min = [Infinity, Infinity];
  const max = [-Infinity, -Infinity];
  for (let byte = 0; byte < uv.length; byte += 4) {
    const axis = (byte / 4) % 2;
    const value = uv.readFloatLE(byte);
    min[axis] = Math.min(min[axis], value);
    max[axis] = Math.max(max[axis], value);
  }
  const margin = 0.025;
  const span = max.map((value, axis) => value - min[axis]);
  const usable = 1 - 2 * margin;
  const scale = Math.min(1, usable / Math.max(...span));
  const start = span.map((length, axis) => margin + (usable - length * scale) * hash01(seed, axis, 617));
  for (let byte = 0; byte < uv.length; byte += 4) {
    const axis = (byte / 4) % 2;
    uv.writeFloatLE(start[axis] + (uv.readFloatLE(byte) - min[axis]) * scale, byte);
  }
}
