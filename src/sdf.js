// Naive surface nets: turns a signed-distance function into a smooth mesh.
// The rider, helmet, rocks and cars are all sculpted this way at load time.
import * as THREE from 'three';
export const len3 = Math.hypot;
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export function ellipsoid(x, y, z, c, r) { x -= c[0]; y -= c[1]; z -= c[2]; const a = len3(x / r[0], y / r[1], z / r[2]), b = len3(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2])); return b < 1e-6 ? -Math.min(...r) : a * (a - 1) / b; }
export function cone(x, y, z, a, b, ra, rb) { // capsule with varying radius
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  let t = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz); t = t < 0 ? 0 : t > 1 ? 1 : t;
  return len3(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}
export function rbox(x, y, z, c, h, r) { const qx = Math.abs(x - c[0]) - h[0] + r, qy = Math.abs(y - c[1]) - h[1] + r, qz = Math.abs(z - c[2]) - h[2] + r; return len3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r; }

export function mesh(f, lo, hi, res) {
  const n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / res) + 1), [nx, ny, nz] = n, V = new Float32Array(nx * ny * nz);
  // Coarse pass skips empty space.
  const B = 4, far = res * B * 1.9;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = f(lo[0] + (i + 1.5) * res, lo[1] + (j + 1.5) * res, lo[2] + (k + 1.5) * res), skip = Math.abs(c) > far;
    for (let c2 = k; c2 < Math.min(nz, k + B); c2++) for (let b = j; b < Math.min(ny, j + B); b++) for (let a = i; a < Math.min(nx, i + B); a++) V[(c2 * ny + b) * nx + a] = skip ? c : f(lo[0] + a * res, lo[1] + b * res, lo[2] + c2 * res);
  }
  const id = new Int32Array(nx * ny * nz).fill(-1), P = [], I = [], sx = 1, sy = nx, sz = nx * ny, off = [0, sx, sy, sx + sy, sz, sx + sz, sy + sz, sx + sy + sz];
  const E = []; for (let a = 0; a < 8; a++) for (let b = 0; b < 3; b++) if (!(a >> b & 1)) E.push([a, a | 1 << b]);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const q = (k * ny + j) * nx + i; let m = 0; for (let c = 0; c < 8; c++) if (V[q + off[c]] < 0) m |= 1 << c;
    if (m === 0 || m === 255) continue; let x = 0, y = 0, z = 0, w = 0;
    for (const [a, b] of E) { const va = V[q + off[a]], vb = V[q + off[b]]; if ((va < 0) === (vb < 0)) continue; const t = va / (va - vb); x += (a & 1) + ((b & 1) - (a & 1)) * t; y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; w++; }
    id[q] = P.length / 3; P.push(lo[0] + (i + x / w) * res, lo[1] + (j + y / w) * res, lo[2] + (k + z / w) * res);
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? I.push(a, c, b, b, c, d) : I.push(a, b, c, b, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const q = (k * ny + j) * nx + i, s = V[q] < 0;
    if (s !== V[q + sx] < 0) quad(id[q - sy - sz], id[q - sz], id[q - sy], id[q], !s);
    if (s !== V[q + sy] < 0) quad(id[q - sx - sz], id[q - sx], id[q - sz], id[q], !s);
    if (s !== V[q + sz] < 0) quad(id[q - sx - sy], id[q - sy], id[q - sx], id[q], !s);
  }
  const N = new Float32Array(P.length), e = res * .6;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2]; let a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e); const l = len3(a, b, c) || 1;
    N[i] = a / l; N[i + 1] = b / l; N[i + 2] = c / l;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setIndex(I);
  // Make sure winding agrees with the gradient.
  let agree = 0; for (let t = 0; t < I.length; t += 3 * 37) { const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]; agree += ((uy * vz - uz * vy) * N[a] + (uz * vx - ux * vz) * N[a + 1] + (ux * vy - uy * vx) * N[a + 2]) > 0 ? 1 : -1; }
  if (agree < 0) for (let t = 0; t < I.length; t += 3) { const s = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = s; } g.setIndex(I);
  return g;
}
