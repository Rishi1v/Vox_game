export const STEP_MS = 33;
const DISTANCE = 0.35;
const LIMIT = 9;
const directions = new Map([["w", [0, -1]], ["a", [-1, 0]], ["s", [0, 1]], ["d", [1, 0]]]);

export function cleanKeys(keys) {
  return [...new Set(keys.filter((key) => directions.has(key)))];
}

export function move(position, keys, fraction = 1) {
  let x = 0;
  let z = 0;
  for (const key of keys) {
    const [dx, dz] = directions.get(key);
    x += dx;
    z += dz;
  }
  const scale = DISTANCE * fraction / (Math.hypot(x, z) || 1);
  position.x = Math.max(-LIMIT, Math.min(LIMIT, position.x + x * scale));
  position.z = Math.max(-LIMIT, Math.min(LIMIT, position.z + z * scale));
}

