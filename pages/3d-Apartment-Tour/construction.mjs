// Ground-plane geometry shared by the drawing preview and exported models.
const EPSILON = 1e-8;
export const samePoint = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < EPSILON;

export function snapPoint(raw, points, step, axis = 'auto') {
  if (!Number.isFinite(step) || step <= 0) throw new Error('Grid size must be positive.');
  const round = value => Number((Math.round(value / step) * step).toFixed(8));
  const result = { x: round(raw.x), z: round(raw.z) };
  const last = points.at(-1);
  if (!last || axis === 'free') return result;
  const alongX = axis === 'x' || (axis === 'auto' && Math.abs(result.x - last.x) >= Math.abs(result.z - last.z));
  if (alongX) result.z = last.z; else result.x = last.x;
  return result;
}

const cross = (a, b, c) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
const onSegment = (a, b, p) => Math.abs(cross(a, b, p)) < EPSILON &&
  p.x >= Math.min(a.x, b.x) - EPSILON && p.x <= Math.max(a.x, b.x) + EPSILON &&
  p.z >= Math.min(a.z, b.z) - EPSILON && p.z <= Math.max(a.z, b.z) + EPSILON;

function intersects(a, b, c, d) {
  const abC = cross(a, b, c), abD = cross(a, b, d), cdA = cross(c, d, a), cdB = cross(c, d, b);
  return (abC * abD < -EPSILON && cdA * cdB < -EPSILON) ||
    onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b);
}

export function polygonArea(points) {
  return Math.abs(points.reduce((sum, p, i) => {
    const next = points[(i + 1) % points.length];
    return sum + p.x * next.z - next.x * p.z;
  }, 0)) / 2;
}

/** An error message, or null for a simple path/polygon. */
export function validatePath(points, closed = false) {
  if (points.length < (closed ? 3 : 2)) return closed ? 'Place at least three corners.' : 'Place at least two points.';
  if (points.length > 200) return 'Finish this outline before adding more than 200 corners.';
  if (points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.z) || Math.max(Math.abs(p.x), Math.abs(p.z)) > 10000)) return 'Draw closer to the scene origin.';
  const count = points.length;
  const edgeCount = closed ? count : count - 1;
  for (let i = 0; i < edgeCount; i++) {
    const a = points[i], b = points[(i + 1) % count];
    if (samePoint(a, b)) return 'Place the next corner at a different grid point.';
    if (closed || i < edgeCount - 1) {
      const c = points[(i + 2) % count];
      if (Math.abs(cross(a, b, c)) < EPSILON && (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z) < 0) return 'The outline cannot double back on itself.';
    }
    for (let j = i + 2; j < edgeCount; j++) {
      if (closed && i === 0 && j === edgeCount - 1) continue;
      if (intersects(a, b, points[j], points[(j + 1) % count])) return 'Edges cannot cross or touch. Remove a corner and try again.';
    }
  }
  if (closed && polygonArea(points) < EPSILON) return 'The floor needs an area, not a straight line.';
  return null;
}

// Offset the two sides of a path. Adjacent wall pieces share their mitered ends.
export function wallFootprints(points, thickness, closed = false) {
  const error = validatePath(points, closed);
  if (error) throw new Error(error);
  const count = points.length;
  const directions = Array.from({ length: closed ? count : count - 1 }, (_, i) => {
    const a = points[i], b = points[(i + 1) % count], length = Math.hypot(b.x - a.x, b.z - a.z);
    return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
  });
  const offsets = points.map((point, i) => {
    const previous = directions[(i - 1 + directions.length) % directions.length];
    const next = directions[i % directions.length];
    let x, z;
    if (!closed && i === 0) { x = -next.z; z = next.x; }
    else if (!closed && i === count - 1) { x = -previous.z; z = previous.x; }
    else {
      const divisor = 1 + previous.x * next.x + previous.z * next.z;
      if (divisor < 0.08) throw new Error('This wall corner is too sharp. Use a wider angle.');
      x = (-previous.z - next.z) / divisor;
      z = (previous.x + next.x) / divisor;
    }
    return { x: x * thickness / 2, z: z * thickness / 2 };
  });
  return directions.map((_, i) => {
    const j = (i + 1) % count, a = points[i], b = points[j], u = offsets[i], v = offsets[j];
    const outline = [
      { x: a.x + u.x, z: a.z + u.z }, { x: b.x + v.x, z: b.z + v.z },
      { x: b.x - v.x, z: b.z - v.z }, { x: a.x - u.x, z: a.z - u.z },
    ];
    if (validatePath(outline, true)) throw new Error('This wall is too short for its thickness and corner angle.');
    return outline;
  });
}

function slab(THREE, outline, depth, origin, top, color) {
  const shape = new THREE.Shape(outline.map(p => new THREE.Vector2(p.x - origin.x, p.z - origin.z)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1, curveSegments: 1 });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, top, 0);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.82 }));
  mesh.position.set(origin.x, origin.y, origin.z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function createWalls(THREE, points, { thickness, height, elevation = 0 }, closed = false) {
  if (![thickness, height].every(v => Number.isFinite(v) && v > 0) || !Number.isFinite(elevation)) throw new Error('Enter valid wall dimensions.');
  return wallFootprints(points, thickness, closed).map((outline, i) => {
    const a = points[i], b = points[(i + 1) % points.length];
    const mesh = slab(THREE, outline, height, { x: (a.x + b.x) / 2, y: elevation, z: (a.z + b.z) / 2 }, height, 0xe5e7eb);
    mesh.userData.construction = { kind: 'wall', thickness, height };
    return mesh;
  });
}

export function createFloor(THREE, points, { thickness, elevation = 0 }) {
  const error = validatePath(points, true);
  if (error) throw new Error(error);
  if (!Number.isFinite(thickness) || thickness <= 0 || !Number.isFinite(elevation)) throw new Error('Enter valid floor dimensions.');
  const x = (Math.min(...points.map(p => p.x)) + Math.max(...points.map(p => p.x))) / 2;
  const z = (Math.min(...points.map(p => p.z)) + Math.max(...points.map(p => p.z))) / 2;
  const mesh = slab(THREE, points, thickness, { x, y: elevation, z }, 0, 0xb1bec9);
  mesh.userData.construction = { kind: 'floor', thickness };
  return mesh;
}
