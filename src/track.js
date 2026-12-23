// The course: a centreline built from curvature segments, the height field of the
// mountain around it, and one `surface(s,l)` function that both the meshes and the
// physics read, so what you see is exactly what you ride on.
import { clamp, lerp, smooth, noise2, fbm, ridged, rng } from './util.js';

const D = Math.PI / 180;
export { ALPINE, COAST, DEFS } from './tracks.js';

export class Track {
  constructor(def, lite = false) {
    this.def = def; this.hw = def.hw;
    // --- centreline, 1 m samples ---
    const kap = [], gr = [], segStart = [];
    for (const [len, turn, g] of def.segs) { segStart.push(kap.length); for (let i = 0; i < len; i++) { kap.push(turn * D / len); gr.push(g); } }
    const n = this.n = kap.length; this.length = n - 1; this.segStart = segStart;
    const blur = (a, r) => { const o = new Float64Array(n); let s = 0, c = 0; const at = i => a[clamp(i, 0, n - 1)]; for (let i = -r; i <= r; i++) { s += at(i); c++; } for (let i = 0; i < n; i++) { o[i] = s / c; s += at(i + r + 1) - at(i - r); } return o; };
    const K = this.k = blur(blur(kap, 7), 5), G = this.g = blur(blur(gr, 16), 10);
    const x = this.x = new Float64Array(n), y = this.y = new Float64Array(n), z = this.z = new Float64Array(n), h = this.h = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      h[i] = h[i - 1] + (K[i] + K[i - 1]) / 2; const m = (h[i] + h[i - 1]) / 2;
      x[i] = x[i - 1] + Math.sin(m); z[i] = z[i - 1] + Math.cos(m); y[i] = y[i - 1] - G[i];
    }
    this.finish = n - 95; this.start = 22;
    this.features = this.layoutFeatures();
    // Crests: a hump whose far side falls away, so a fast rider gets light over it.
    for (const c of this.features.crests) for (let i = 0; i < n; i++) y[i] += c.h * Math.exp(-(((i - c.s) / c.w) ** 2));
    // Superelevation: corners bank gently into the turn (+l is the rider's left).
    this.bank = blur(Float64Array.from(K, k => clamp(-k * 2.6, -.085, .085)), 8);
    this.noise = [];
    this.sea = def.coast ? y[this.finish] - 11 : null;
    // Level ground cut into the slope for buildings.
    this.pads = [this.features.lighthouse, this.features.temple, ...(this.features.houses || [])].filter(Boolean).map(p => { const q = this.xz(p.s, p.l); return Object.assign(p, { x: q[0], z: q[1], y: this.cy(p.s) - (p.l > 0 ? 1.2 : -.6) }); });
    if (!lite) this.buildTerrain();
  }

  layoutFeatures() { return { ...this.def.layout(i => this.segStart[i]) }; }
  // Usable sidewalk, 0..1: it pinches out at the viaduct and the tunnel.
  walk(s) { if (!this.def.urban) return 0; const b = this.features.bridge, g = this.features.gallery, f = q => 1 - smooth(q.a - 24, q.a - 5, s) * (1 - smooth(q.b + 5, q.b + 24, s)); return Math.min(f(b), f(g)); }
  inGallery(s, m = 0) { const g = this.features.gallery; return !!g && s > g.a - m && s < g.b + m; }

  // Interpolated centreline values.
  at(s, out = {}) {
    s = clamp(s, 0, this.n - 1.001); const i = s | 0, t = s - i, j = i + 1;
    out.x = lerp(this.x[i], this.x[j], t); out.z = lerp(this.z[i], this.z[j], t);
    out.h = lerp(this.h[i], this.h[j], t); out.k = lerp(this.k[i], this.k[j], t); out.y = this.cy(s);
    return out;
  }
  cy(s) { // Catmull-Rom height keeps wheels from feeling the 1 m sampling
    const Y = this.y, n = this.n; s = clamp(s, 0, n - 1.001); const i = s | 0, t = s - i;
    const a = Y[i ? i - 1 : 0], b = Y[i], c = Y[i + 1], d = Y[i + 2 < n ? i + 2 : n - 1];
    return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  pos(s, l, out) { const a = this.at(s, this._t ||= {}); out.x = a.x + Math.cos(a.h) * l; out.z = a.z - Math.sin(a.h) * l; out.y = this.surface(s, l); return out; }

  // World -> road frame. `hint` makes it a cheap local search.
  locate(x, z, hint) {
    let best = 1e18, bi = 0; const X = this.x, Z = this.z, n = this.n;
    let a = 0, b = n - 1, st = 1;
    if (hint === undefined) st = 6; else { a = Math.max(0, (hint | 0) - 26); b = Math.min(n - 1, (hint | 0) + 26); }
    for (let i = a; i <= b; i += st) { const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < best) { best = d; bi = i; } }
    if (st > 1) return this.locate(x, z, bi);
    const h = this.h[bi], dx = x - X[bi], dz = z - Z[bi];
    const along = dx * Math.sin(h) + dz * Math.cos(h), lat = dx * Math.cos(h) - dz * Math.sin(h);
    return { s: clamp(bi + along / Math.max(.3, 1 - this.k[bi] * lat), 0, n - 1.001), l: lat };
  }

  onBridge(s) { const b = this.features.bridge; return s > b.a && s < b.b; }
  halfWidth(s) { const b = this.features.bridge, t = Math.max(smooth(b.a - 34, b.a - 4, s) * (1 - smooth(b.b + 4, b.b + 34, s)), 0); return lerp(this.hw, b.hw, t); }
  inGap(s, l) {
    const g = this.features.gap; if (s < g.a - 2 || s > g.b + 2) return 0;
    const j = noise2(l * .9, 3.1) * .55 + noise2(l * 2.7, 9.4) * .2, k = noise2(s * .8, 7.7) * .3 + noise2(s * 2.4, 1.7) * .12;
    return (s > g.a + j && s < g.b - j * .8 && l > g.l0 + k) ? 1 : 0;
  }
  rampHeight(s, l) {
    for (const r of this.features.ramps) if (s >= r.s && s <= r.s + r.len && l >= r.l0 && l <= r.l1) { const t = (s - r.s) / r.len; return r.h * (.55 * t + .45 * t * t); }
    return 0;
  }
  // Ground height in the road frame, valid to |l| about 14 m.
  surface(s, l, ramps = true) {
    const hw = this.halfWidth(s), al = Math.abs(l), i = clamp(s | 0, 0, this.n - 2);
    const bank = lerp(this.bank[i], this.bank[i + 1], s - i), lc = clamp(l, -hw - 1.2, hw + 1.2);
    let y = this.cy(s) + bank * lc - .012 * Math.abs(lc);
    if (al > hw) {
      if (this.onBridge(s)) { if (al > hw + .7) { const p = this.xz(s, l); return this.height(p[0], p[1]); } return y; }
      const p = this.xz(s, l), H = this.height(p[0], p[1]);
      if (this.def.urban) { const f = this.walk(s), e = hw + Math.max(1.3, 5 * f); if (!this.features.cross.some(c => Math.abs(c - s) < 5.4)) y += .165 * smooth(hw + .24, hw + .5, al); return this._gap(s, l, lerp(y, H, smooth(e, e + 4.4, al)), ramps); }
      y -= .22 * smooth(hw, hw + 1.6, al) * (1 - smooth(hw + 1.6, hw + 3, al));
      y = lerp(y, H, smooth(hw + 1.3, hw + 7.5, al));
    }
    const g = this.features.gap;
    if (s > g.a - 2 && s < g.b + 2 && this.inGap(s, l)) y -= g.depth * (1 + .18 * noise2(s * .9, l * .9));
    return ramps ? y + this.rampHeight(s, l) : y;
  }
  _gap(s, l, y, ramps) { const g = this.features.gap; if (s > g.a - 2 && s < g.b + 2 && this.inGap(s, l)) y -= g.depth * (1 + .18 * noise2(s * .9, l * .9)); return ramps ? y + this.rampHeight(s, l) : y; }
  xz(s, l) { const i = clamp(s | 0, 0, this.n - 2), t = s - i, h = lerp(this.h[i], this.h[i + 1], t); return [lerp(this.x[i], this.x[i + 1], t) + Math.cos(h) * l, lerp(this.z[i], this.z[i + 1], t) - Math.sin(h) * l]; }
  ground(x, z, loc) { return Math.abs(loc.l) < 13 ? this.surface(loc.s, loc.l) : this.height(x, z); }

  // --- Mountain height field -------------------------------------------------
  buildTerrain() {
    const { x: X, y: Y, z: Z, n } = this; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < n; i++) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); z0 = Math.min(z0, Z[i]); z1 = Math.max(z1, Z[i]); }
    const M = 520; x0 = Math.floor(x0 - M); z0 = Math.floor(z0 - M); x1 += M; z1 += M;
    this.box = { x0, z0, x1, z1 };
    // Smooth base: distance-weighted average of road heights on a coarse grid.
    const C = 24, cw = Math.ceil((x1 - x0) / C) + 3, ch = Math.ceil((z1 - z0) / C) + 3, base = new Float32Array(cw * ch), side = new Float32Array(cw * ch);
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      const px = x0 + i * C, pz = z0 + j * C; let w = 0, h = 0, xz = 0, wz = 0;
      for (let k = 0; k < n; k += 18) {
        const d = (X[k] - px) ** 2 + (Z[k] - pz) ** 2 + 700, q = 1 / (d * d); w += q; h += q * Y[k];
        const r = Math.exp(-(((Z[k] - pz) / 130) ** 2)) + 1e-9; wz += r; xz += r * X[k];
      }
      base[j * cw + i] = h / w; side[j * cw + i] = px - xz / wz;
    }
    this.sideAt = (px, pz) => cs(side, px, pz);
    const cs = (A, px, pz) => { const u = clamp((px - x0) / C, 0, cw - 2.001), v = clamp((pz - z0) / C, 0, ch - 2.001), i = u | 0, j = v | 0, k = j * cw + i; return lerp(lerp(A[k], A[k + 1], u - i), lerp(A[k + cw], A[k + cw + 1], u - i), v - j); };
    // Jungle: a river follows the road down the valley, always below and to the left.
    const jung = !!this.def.jungle; let river = null;
    if (jung) {
      const m = Math.ceil((z1 - z0) / 10) + 2, A = [], Bq = []; for (let j = 0; j < m; j++) { const pz = z0 + j * 10; let mx = -1e9, my = 1e9; for (let k = 0; k < n; k += 5) { const dz = Math.abs(Z[k] - pz); if (dz < 75) { mx = Math.max(mx, X[k]); my = Math.min(my, Y[k]); } } if (mx < -1e8) { const e = pz < Z[0] ? 0 : n - 1; mx = X[e]; my = Y[e] - (e ? .05 * (pz - Z[e]) : 0); } A.push(mx + 66 + 13 * Math.sin(pz * .0105)); Bq.push(my - 27); }
      for (let j = 1; j < m; j++) Bq[j] = Math.min(Bq[j], Bq[j - 1] - .06); const bl1 = (a, r) => a.map((_, i) => { let s = 0, c = 0; for (let k = -r; k <= r; k++) { s += a[clamp(i + k, 0, m - 1)]; c++; } return s / c; }); const RX = bl1(bl1(A, 5), 4), RY = bl1(Bq, 3), g = (R, pz) => { const v = clamp((pz - z0) / 10, 0, m - 1.001), i = v | 0; return lerp(R[i], R[i + 1], v - i); };
      river = this.river = { x: pz => g(RX, pz), y: pz => g(RY, pz) }; this.falls = this.features.falls.map(([s, h, w]) => ({ z: this.at(s).z, h, w })); this.casc = this.features.cascades.map(s => ({ s, ...this.at(s) }));
    }
    // Fine grid: distance to road and road height near it.
    const F = this.cell = 2.5, gw = this.gw = Math.ceil((x1 - x0) / F) + 1, gh = this.gh = Math.ceil((z1 - z0) / F) + 1;
    const dist = this.dist = new Float32Array(gw * gh).fill(999), sw = new Float32Array(gw * gh), sh = new Float32Array(gw * gh), R = 72;
    for (let k = 0; k < n; k += 2) {
      const ci = (X[k] - x0) / F, cj = (Z[k] - z0) / F, r = R / F;
      for (let j = Math.max(0, Math.ceil(cj - r)); j <= Math.min(gh - 1, cj + r); j++) for (let i = Math.max(0, Math.ceil(ci - r)); i <= Math.min(gw - 1, ci + r); i++) {
        const d2 = ((i - ci) ** 2 + (j - cj) ** 2) * F * F; if (d2 > R * R) continue; const q = j * gw + i;
        const d = Math.sqrt(d2); if (d < dist[q]) dist[q] = d; const w = 1 / (d2 + 6) ** 2; sw[q] += w; sh[q] += w * Y[k];
      }
    }
    const def5 = this.def, H = this.H = new Float32Array(gw * gh), coast = !!this.def.coast, urb = !!this.def.urban;
    const br = this.features.bridge, bm = (br.a + br.b) / 2, bp = this.at(bm), bs = Math.sin(bp.h), bc = Math.cos(bp.h), bl = (br.b - br.a) / 2;
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const q = j * gw + i, px = x0 + i * F, pz = z0 + j * F, d = dist[q], t = cs(side, px, pz);
      const up = Math.max(0, -t - 24), head = coast ? 95 * smooth(.12, .5, noise2(pz * .0032 + 1.7, 5.5)) * smooth(0, 200, pz) : 0, dn = Math.max(0, t - (coast ? 9 + head : 18)), b0 = cs(base, px, pz);
      let far = coast ? b0 + 190 * (1 - Math.exp(-up * .5 / 190)) - Math.max(0, t - 9) * .28 - dn * (1.55 + .5 * noise2(px * .009, pz * .009)) : b0 + 210 * (1 - Math.exp(-up * .62 / 210)) - 250 * (1 - Math.exp(-dn * .56 / 250));
      const rough = smooth(10, 90, d) * (jung ? smooth(16, 70, Math.abs(px - river.x(pz))) : 1); let wf = 0;
      if (jung) { const rd = px - river.x(pz), ry = river.y(pz), up2 = Math.max(0, -t - 20); far = lerp(b0 + 230 * (1 - Math.exp(-up2 * .8 / 230)), ry, smooth(-62, -10, rd));
        if (rd > 0) { let o = 260 * (1 - Math.exp(-Math.max(0, rd - 17) * 1.15 / 260)); for (const f of this.falls) { const k = (1 - smooth(20, 48, Math.abs(pz - f.z))) * (1 - smooth(70, 150, rd)); if (k) { wf = Math.max(wf, k); o = lerp(o, f.h * smooth(17, 29, rd) + Math.max(0, rd - 30) * .35, k); } } far = ry + o; }
        far += (1 - wf) * (smooth(.06, .34, noise2(px * .0078 + 3, pz * .0078)) * 120 * smooth(70, 150, d) * smooth(45, 90, Math.abs(rd)) - 22 * smooth(70, 150, d) * smooth(45, 90, Math.abs(rd))); }
      far += fbm(px * .005, pz * .005, 4) * 40 * rough + (ridged(px * .0055 + 5, pz * .0055, 5) - .45) * 60 * (1 - wf) * (jung ? smooth(20, 90, Math.abs(px - river.x(pz))) : 1) * smooth(30, 160, d) + fbm(px * .05, pz * .05, 3) * 3;
      if (coast) { const floor = this.sea - 26 + 9 * noise2(px * .02, pz * .02); far = floor + Math.log1p(Math.exp(Math.min(60, (far - floor) / 9))) * 9 + Math.max(0, (far - floor) - 540); }
      if (urb) far = b0 + clamp(-t * .11, -45, 45) + noise2(px * .004, pz * .004) * 10 * rough;
      let h = far;
      if (d < R) { const e = coast && t > 0 ? lerp(15, 40, clamp(.5 + noise2(px * .014, pz * .014) * .9)) : lerp(20, 58, clamp(.5 + noise2(px * .014, pz * .014) * .9)); h = lerp(sh[q] / sw[q], far, urb ? smooth(12, 71, d) : smooth(5, e, d)); }
      h += (urb ? 0 : 1) * fbm(px * .11, pz * .11, 3) * 1.6 * smooth(6, 18, d);
      // The gorge under the bridge.
      const rx = px - bp.x, rz = pz - bp.z, al = Math.abs(rx * bs + rz * bc + 6 * noise2(px * .02, pz * .02)), la = Math.abs(rx * bc - rz * bs);
      if (jung) { const lat = rx * bc - rz * bs, rl = river.x(pz) - px;
        if (al < 60 && la < 210) { h = lerp(h, Math.max(h, bp.y + 26), smooth(47, 55, -lat) * (1 - smooth(22, 55, al)) * (1 - smooth(100, 170, -lat))); if (rl > 0) { const fl = river.y(bp.z) + 1 + Math.max(0, rl) * .045 + 1.6 * noise2(px * .13, pz * .13); h = lerp(h, Math.min(h, fl), (1 - smooth(9, bl - 6, al)) * (1 - smooth(43, 50, -lat))); } }
        for (const c of this.casc) { const ax = px - c.x, az = pz - c.z, a2 = Math.abs(ax * Math.sin(c.h) + az * Math.cos(c.h)), l2 = -(ax * Math.cos(c.h) - az * Math.sin(c.h)); if (a2 < 26 && l2 > 5 && l2 < 60) h = lerp(h, c.y - .5 + 14 * smooth(10.5, 15.5, l2) + Math.max(0, l2 - 16) * .8, (1 - smooth(9, 26, a2)) * smooth(6, 9, l2) * (1 - smooth(35, 60, l2))); }
        const q2 = Math.abs(rl); if (q2 < 24) h = lerp(river.y(pz) - 2.2, h, smooth(8, 23, q2)); }
      else if (urb) { const a2 = Math.abs(rx * bs + rz * bc); if (a2 < bl && la < 230) h = lerp(h, Math.min(h, bp.y - br.depth - 2.5 * (1 - smooth(8, 13, a2)) + .8 * noise2(px * .06, pz * .06)), (1 - smooth(bl - 9, bl - 1, a2)) * (1 - smooth(150, 230, la))); }
      else if (al < bl + 34 && la < 230) h -= br.depth * (1 - smooth(8, bl - 5, al)) * (1 - smooth(coast && rx * bc - rz * bs < 0 ? 60 : 130, coast && rx * bc - rz * bs < 0 ? 190 : 230, la)) * (1 + .12 * noise2(px * .07, pz * .07));
      for (const p of this.pads) { const k = Math.hypot(px - p.x, pz - p.z); const pb = p.b || 16; if (k < p.r + pb) h = lerp(h, p.y, (1 - smooth(p.r, p.r + pb, k)) * smooth(5, 9, d)); }
      H[q] = h;
    }
    if (coast || jung) for (let pass = 0; pass < 2; pass++) { const A = H.slice(); for (let j = 1; j < gh - 1; j++) for (let i = 1; i < gw - 1; i++) { const q = j * gw + i, k = (dist[q] > 60 ? 1 : smooth(9, 20, dist[q])) * (jung ? .55 : 1); if (k) H[q] = lerp(A[q], (A[q] * 4 + (A[q - 1] + A[q + 1] + A[q - gw] + A[q + gw]) * 2 + A[q - gw - 1] + A[q - gw + 1] + A[q + gw - 1] + A[q + gw + 1]) / 16, k); } } // weather the cliff edges
    if (coast) { // sea stacks off the cliffs
      const r = rng(def5.seed), sz = [...Array(260)].map(() => [x0 + r() * (x1 - x0), z0 + r() * (z1 - z0), 7 + r() * 13, 14 + r() * 38]); let n5 = 0;
      for (const [cx, cz, rad, top] of sz) { const b = this.height(cx, cz) - this.sea; if (b > -4 || b < -21 || n5 > 34) continue; n5++; const k = Math.ceil(rad * 1.9 / F), ci = Math.round((cx - x0) / F), cj = Math.round((cz - z0) / F);
        for (let j = Math.max(0, cj - k); j <= Math.min(gh - 1, cj + k); j++) for (let i = Math.max(0, ci - k); i <= Math.min(gw - 1, ci + k); i++) { const px = x0 + i * F, pz = z0 + j * F, d = Math.hypot(px - cx, pz - cz) / rad + .45 * noise2(px * .09, pz * .09), q = j * gw + i; if (d < 1.4) H[q] = Math.max(H[q], this.sea - 24 + (top + 24) * Math.pow(smooth(1.25, .35, d), .6) + 3 * noise2(px * .2, pz * .2)); } }
    }
  }
  height(x, z) {
    const u = clamp((x - this.box.x0) / this.cell, 0, this.gw - 1.001), v = clamp((z - this.box.z0) / this.cell, 0, this.gh - 1.001), i = u | 0, j = v | 0, k = j * this.gw + i, H = this.H, w = this.gw;
    return lerp(lerp(H[k], H[k + 1], u - i), lerp(H[k + w], H[k + w + 1], u - i), v - j);
  }
  roadDist(x, z) { const i = clamp(Math.round((x - this.box.x0) / this.cell), 0, this.gw - 1), j = clamp(Math.round((z - this.box.z0) / this.cell), 0, this.gh - 1); return this.dist[j * this.gw + i]; }
  slope(x, z) { const e = 2.5; return Math.hypot(this.height(x + e, z) - this.height(x - e, z), this.height(x, z + e) - this.height(x, z - e)) / (2 * e); }

  // Guardrail runs: valley side and outside of tight corners. side = +1 left, -1 right.
  rails() {
    if (this.def.urban) return [];
    const out = [], br = this.features.bridge, g = this.features.gap;
    for (const sd of [1, -1]) {
      let run = null; const flag = new Uint8Array(this.n);
      for (let s = 40; s < this.finish - 60; s++) {
        const p = this.xz(s, sd * 13), drop = this.y[s] - this.height(p[0], p[1]), tight = -sd * this.k[s] > .012;
        if ((drop > 3.2 || tight) && !(s > br.a - 1 && s < br.b + 1) && !(sd > 0 && s > g.a - 4 && s < g.b + 4) && !this.inGallery(s, 1)) flag[s] = 1;
      }
      const f2 = flag.slice(); for (let s = 14; s < this.n - 14; s++) if (flag[s]) for (let k = -12; k <= 12; k++) if (!(s + k > br.a - 1 && s + k < br.b + 1) && !(sd > 0 && s + k > g.a - 4 && s + k < g.b + 4) && !this.inGallery(s + k, 1)) f2[s + k] = 1;
      for (let s = 0; s < this.n; s++) { if (f2[s] && !run) run = { a: s, side: sd }; if (run && (!f2[s] || s === this.n - 1)) { run.b = s - 1; if (run.b - run.a > 12) out.push(run); run = null; } }
    }
    return out;
  }
}
