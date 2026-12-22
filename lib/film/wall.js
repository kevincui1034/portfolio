// The name is painted on a flat wall. Between two frames of the film a plane moves by a homography, so four points of
// the wall in both frames are enough to move anything laid out on it.

/** The 3x3 homography (row major, h22 = 1) that takes the four points `from` to the four points `to`. */
export function homography(from, to) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h && [...h, 1];
}

/** Gaussian elimination with partial pivoting. Null if the points are degenerate. */
function solve(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j];
    x[r] = s / M[r][r];
  }
  return x;
}

/**
 * The same homography for an element whose top left corner sits at (x, y) in the frame, with transform-origin 0 0,
 * as a CSS matrix3d.
 */
export function matrix3d(H, x, y) {
  const [a, b, c, d, e, f, g, h, i] = H;
  // T(-x, -y) . H . T(x, y)
  const a2 = a - x * g, b2 = b - x * h, d2 = d - y * g, e2 = e - y * h;
  const i2 = g * x + h * y + i;
  const c2 = a2 * x + b2 * y + (c - x * i);
  const f2 = d2 * x + e2 * y + (f - y * i);
  const n = (v) => +(v / i2).toPrecision(10);
  return `matrix3d(${n(a2)},${n(d2)},0,${n(g)},${n(b2)},${n(e2)},0,${n(h)},0,0,1,0,${n(c2)},${n(f2)},0,1)`;
}
