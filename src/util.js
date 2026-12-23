// Shared maths: seeded random, gradient noise, small helpers.
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrapPi = a => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
export const TAU = Math.PI * 2;

export function rng(seed) {
  let s = seed >>> 0;
  const f = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.range = (a, b) => a + (b - a) * f();
  f.pick = a => a[Math.floor(f() * a.length)];
  return f;
}

const P = new Uint8Array(512), GX = new Float32Array(256), GY = new Float32Array(256);
{ const r = rng(90210), p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
  for (let i = 0; i < 256; i++) { const a = r() * TAU; GX[i] = Math.cos(a) * 1.41; GY[i] = Math.sin(a) * 1.41; } }

// Gradient noise, about -1..1. `per` makes it tile (integer period).
export function noise2(x, y, per = 0) {
  const xf = Math.floor(x), yf = Math.floor(y), u = x - xf, v = y - yf;
  let x0 = xf, y0 = yf, x1 = xf + 1, y1 = yf + 1;
  if (per) { x0 = ((x0 % per) + per) % per; x1 = ((x1 % per) + per) % per; y0 = ((y0 % per) + per) % per; y1 = ((y1 % per) + per) % per; }
  x0 &= 255; x1 &= 255; y0 &= 255; y1 &= 255;
  const a = P[P[x0] + y0], b = P[P[x1] + y0], c = P[P[x0] + y1], d = P[P[x1] + y1];
  const su = u * u * u * (u * (u * 6 - 15) + 10), sv = v * v * v * (v * (v * 6 - 15) + 10);
  const n0 = GX[a] * u + GY[a] * v, n1 = GX[b] * (u - 1) + GY[b] * v;
  const n2 = GX[c] * u + GY[c] * (v - 1), n3 = GX[d] * (u - 1) + GY[d] * (v - 1);
  return lerp(lerp(n0, n1, su), lerp(n2, n3, su), sv);
}
export function fbm(x, y, oct = 5, per = 0, gain = .5) {
  let s = 0, a = .5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * noise2(x * f + i * 17 * (per ? 0 : 1), y * f, per * f); a *= gain; f *= 2; }
  return s;
}
export function ridged(x, y, oct = 6) {
  let s = 0, a = .5, f = 1, w = 1;
  for (let i = 0; i < oct; i++) { let n = 1 - Math.abs(noise2(x * f + i * 31, y * f - i * 11)); n *= n * w; w = clamp(n * 2); s += n * a; a *= .5; f *= 2.03; }
  return s;
}
// Cheap 3D value noise for signed-distance shapes.
const h3 = (x, y, z) => P[P[P[x & 255] + (y & 255)] + (z & 255)] / 127.5 - 1;
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  return lerp(lerp(lerp(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), lerp(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v),
    lerp(lerp(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u), lerp(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v), w);
}
