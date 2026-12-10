// The visible outline of a crater: a ragged ring around the physical circle.
// It is the same for every player (it depends only on the crater), and it stays
// within a few pixels of the circle so footing still matches what is drawn.
// The physics keeps using the plain circle.

const hash = (i, x, y) => { const v = Math.sin(i * 12.9898 + x * 78.233 + y * 37.719) * 43758.5453; return v - Math.floor(v); };

export function craterVertices(c) {
  return Math.max(12, Math.round(c.r * 0.45));
}
// How far the outline sits from the centre at angle `a` (radians, y pointing down).
export function craterRadius(c, a) {
  const n = craterVertices(c), step = Math.PI * 2 / n;
  const t = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / step, i = Math.floor(t), k = t - i;
  const at = j => vertexRadius(c, ((j % n) + n) % n, j * step);
  return at(i) + (at(i + 1) - at(i)) * k;
}
function vertexRadius(c, i, a) {
  const wobble = Math.sin(a * 3 + hash(1, c.x, c.y) * 6.28) * 0.6 + Math.sin(a * 5 + hash(2, c.x, c.y) * 6.28) * 0.4;
  const tooth = hash(i + 3, c.x, c.y) * 2 - 1;
  return c.r * (1 + 0.035 * wobble + 0.045 * tooth);
}
// The outline's points, counterclockwise on screen (y pointing down), starting at the west.
export function craterPoints(c, top = 0) {
  const n = craterVertices(c), step = Math.PI * 2 / n, points = [];
  for (let j = 0; j < n; j++) {
    const i = (Math.round(n / 2) - j + n) % n, a = i * step, r = vertexRadius(c, i, a);
    points.push([Math.round((c.x + Math.cos(a) * r) * 100) / 100, Math.round((c.y - top + Math.sin(a) * r) * 100) / 100]);
  }
  return points;
}
export function craterPath(c, top = 0) {
  return craterPoints(c, top).map(([x, y], i) => (i ? "L" : "M") + x + " " + y).join("") + "Z";
}
// The outline never reaches past this distance from the centre.
export function craterReach(c) {
  return c.r * 1.08;
}
