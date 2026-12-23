// Rider: sculpted body skinned to 15 bones, posed by joint positions. The same
// joint set is driven by the procedural animator while riding and by a verlet
// ragdoll after a crash.
import * as THREE from 'three';
import { mesh, smin, smax, ellipsoid, cone, rbox } from './sdf.js';
import { clamp, lerp, damp, smooth, noise3, wrapPi } from './util.js';
import { NOISE_GLSL, maskRider } from './materials.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), D = Math.PI / 180;
export const RIDERS = [
  { id: 'vega', name: 'Ines Vega', note: 'Balanced. Holds a line anywhere.', jacket: '#c8321f', accent: '#f2efe8', pants: '#23262b', shoe: '#e9e6df', helmet: '#f1efe9', stripe: '#c8321f', grip: 1, aero: 1, pop: 1 },
  { id: 'arai', name: 'Kenji Arai', note: 'Lowest tuck, highest top speed.', jacket: '#1d2024', accent: '#d9a21b', pants: '#2f3438', shoe: '#17181a', helmet: '#15171a', stripe: '#d9a21b', grip: .97, aero: .9, pop: .97 },
  { id: 'holm', name: 'Sanna Holm', note: 'Big pop and quick spins.', jacket: '#2f6f73', accent: '#efe9da', pants: '#6b5a45', shoe: '#8f2f22', helmet: '#e4ddcb', stripe: '#2f6f73', grip: .98, aero: 1.05, pop: 1.1 },
];
export const DECKS = [
  { id: 'spruce', name: 'Spruce', a: '#1f4a3a', b: '#efe6d0' }, { id: 'signal', name: 'Signal', a: '#c8321f', b: '#f4f0e6' },
  { id: 'glacier', name: 'Glacier', a: '#2a6f97', b: '#eaf3f5' }, { id: 'ink', name: 'Ink', a: '#17181b', b: '#d9a21b' },
];
export const WHEELS = [
  { id: 'grip', name: 'Soft 78a', note: 'More grip, shorter slides', color: '#d8602b', grip: 1.06, slide: 1.18, roll: 1.06 },
  { id: 'race', name: 'Race 80a', note: 'Even balance', color: '#e8e2cf', grip: 1, slide: 1, roll: 1 },
  { id: 'slide', name: 'Slide 84a', note: 'Long, loose slides, rolls fastest', color: '#4aa3a8', grip: .94, slide: .82, roll: .94 },
];

// ---------------------------------------------------------------- skeleton
const REST = { hipL: V(.095, .93, 0), hipR: V(-.095, .93, 0), knL: V(.112, .51, .015), knR: V(-.112, .51, .015), ftL: V(.12, .09, -.015), ftR: V(-.12, .09, -.015), neck: V(0, 1.47, -.01), shL: V(.185, 1.42, -.01), shR: V(-.185, 1.42, -.01), elL: V(.335, 1.19, -.02), elR: V(-.335, 1.19, -.02), haL: V(.475, .985, .01), haR: V(-.475, .985, .01), headF: V(0, 0, 1), headU: V(0, 1, 0), toeL: V(0, 0, 1), toeR: V(0, 0, 1), upL: V(0, 1, 0), upR: V(0, 1, 0), pkL: V(0, 0, 1), pkR: V(0, 0, 1), peL: V(0, 0, -1), peR: V(0, 0, -1) };
export const newJoints = () => Object.fromEntries(Object.entries(REST).map(([k, v]) => [k, v.clone()]));
const LEN = { ua: REST.shL.distanceTo(REST.elL), fa: REST.elL.distanceTo(REST.haL), th: REST.hipL.distanceTo(REST.knL), sh: REST.knL.distanceTo(REST.ftL), torso: .54 };
const _x = V(), _y = V(), _z = V(), _a = V(), _b = V(), _c = V(), _q = new THREE.Quaternion();
function basis(m, o, x, y, z) { m.makeBasis(x, y, z).setPosition(o); }
function limb(m, a, b, ref) { _y.subVectors(b, a).normalize(); _z.copy(ref).addScaledVector(_y, -ref.dot(_y)); if (_z.lengthSq() < 1e-5) _z.set(_y.y, -_y.x, .1); _z.normalize(); _x.crossVectors(_y, _z); basis(m, a, _x, _y, _z); }
function trunk(m, o, left, up) { _y.copy(up).normalize(); _x.copy(left).addScaledVector(_y, -left.dot(_y)).normalize(); _z.crossVectors(_x, _y); basis(m, o, _x, _y, _z); }
const mid = V(), upv = V(), lft = V(), neg = V();
export function boneMatrices(J, M) {
  mid.addVectors(J.hipL, J.hipR).multiplyScalar(.5); upv.subVectors(J.neck, mid);
  trunk(M[0], mid, lft.subVectors(J.hipL, J.hipR), upv); trunk(M[1], J.neck, lft.subVectors(J.shL, J.shR), upv);
  _z.copy(J.headF).normalize(); _x.crossVectors(J.headU, _z).normalize(); _y.crossVectors(_z, _x); basis(M[2], J.neck, _x, _y, _z);
  let i = 3; for (const s of 'LR') {
    limb(M[i], J['sh' + s], J['el' + s], neg.copy(J['pe' + s]).negate()); limb(M[i + 2], J['el' + s], J['ha' + s], neg); M[i + 4].copy(M[i + 2]).setPosition(J['ha' + s]);
    limb(M[i + 6], J['hip' + s], J['kn' + s], J['pk' + s]); limb(M[i + 8], J['kn' + s], J['ft' + s], J['pk' + s]);
    _y.copy(J['up' + s]).normalize(); _z.copy(J['toe' + s]).addScaledVector(_y, -J['toe' + s].dot(_y)).normalize(); _x.crossVectors(_y, _z); basis(M[i + 10], J['ft' + s], _x, _y, _z); i++;
  }
}
// order: pelvis chest head uaL uaR faL faR haL haR thL thR shL shR ftL ftR
const NB = 15;

// ---------------------------------------------------------------- body sculpt
const ar = v => [v.x, v.y, v.z];
function bodyParts() {
  const p = [], c = (b, a, d, ra, rb, k = .045) => p.push({ b, k, f: (x, y, z) => cone(x, y, z, a, d, ra, rb) }), e = (b, o, r, k = .05) => p.push({ b, k, f: (x, y, z) => ellipsoid(x, y, z, o, r) });
  e(0, [0, .955, -.012], [.168, .13, .128]); e(0, [0, 1.06, -.005], [.152, .15, .112], .08); e(1, [0, 1.25, -.005], [.178, .19, .122], .08);
  e(1, [0, 1.36, -.018], [.178, .1, .112], .06); c(1, [.125, 1.415, -.015], [-.125, 1.415, -.015], .068, .068, .06); c(1, [0, 1.42, -.015], [0, 1.53, 0], .066, .06, .05);
  for (const [s, o] of [[1, 0], [-1, 1]]) {
    const J = n => { const v = REST[n + 'L']; return [v.x * s, v.y, v.z]; }, sh = J('sh'), el = J('el'), ha = J('ha'), hip = J('hip'), kn = J('kn'), ft = J('ft');
    c(3 + o, sh, el, .068, .053); c(5 + o, el, [lerp(el[0], ha[0], .9), lerp(el[1], ha[1], .9), lerp(el[2], ha[2], .9)], .054, .042, .03);
    // glove: palm, cuff, fingers, thumb, palm puck
    const dx = (ha[0] - el[0]) / LEN.fa, dy = (ha[1] - el[1]) / LEN.fa, at = (u, w, v) => [ha[0] + dx * u - dy * v * .9 * s * s, ha[1] + dy * u + dx * v * .9, ha[2] + w];
    c(7 + o, at(-.035, 0, 0), at(.0, 0, 0), .043, .036, .015); p.push({ b: 7 + o, k: .02, f: (x, y, z) => cone(x, y, z, at(.02, .022, 0), at(.065, .024, 0), .024, .023) }); p.push({ b: 7 + o, k: .015, f: (x, y, z) => cone(x, y, z, at(.02, -.02, 0), at(.065, -.022, 0), .024, .021) });
    for (let i = 0; i < 4; i++) { const w = .034 - i * .0225; c(7 + o, at(.075, w, 0), at(.115 - Math.abs(i - 1.3) * .006, w * 1.05, -.012 * s), .0135, .0125, .008); c(7 + o, at(.115 - Math.abs(i - 1.3) * .006, w * 1.05, -.012 * s), at(.14 - Math.abs(i - 1.3) * .008, w, -.036 * s), .0125, .0115, .006); }
    c(7 + o, at(.01, .035, 0), at(.06, .066, -.012 * s), .0165, .0135, .014);
    // legs with loose trousers and a cuff
    c(9 + o, hip, kn, .094, .068, .05); c(11 + o, kn, [lerp(kn[0], ft[0], .8), lerp(kn[1], ft[1], .8), lerp(kn[2], ft[2], .8)], .067, .058, .03); e(11 + o, [kn[0], kn[1] - .12, kn[2] - .022], [.06, .11, .062], .03);
    e(9 + o, [kn[0], kn[1] + .02, kn[2] + .045], [.05, .07, .034], .012); // knee pad
    // skate shoe
    p.push({ b: 13 + o, k: .012, f: (x, y, z) => smax(smin(smin(ellipsoid(x, y, z, [ft[0], .05, .115], [.049, .043, .085], 0), ellipsoid(x, y, z, [ft[0], .055, -.02], [.043, .06, .062]), .05), cone(x, y, z, [ft[0], .075, -.02], [ft[0], .125, -.02], .044, .047), .025), -y + .002, .008) });
    p.push({ b: 13 + o, k: .006, f: (x, y, z) => { const t = clamp((z + .045) / .2), w = .04 + .013 * Math.sin(t * 2.6); return Math.max(len3xz(x - ft[0], z - lerp(-.035, .145, t)) - w, Math.abs(y - .014) - .014); } });
  }
  return p;
}
const len3xz = (a, b) => Math.sqrt(a * a + b * b);
function buildBody() {
  const parts = bodyParts();
  const f = (x, y, z) => {
    let d = 9; for (const p of parts) d = smin(d, p.f(x, y, z), p.k);
    if (d > .07 || d < -.07) return d;
    // jacket hem and cloth folds
    const arm = Math.abs(x) > .2 && y > .9, cloth = y > .15 && !(arm && Math.hypot(Math.abs(x) - .475, y - .985) < .1);
    if (!arm) { const hem = Math.max(ellipsoid(x, y, z, [0, 1.02, -.008], [.186, .26, .148]), .905 + .012 * Math.sin(x * 9) - y); d = smin(d, hem, .012); }
    if (cloth) { const bend = Math.exp(-(((y - .5) / .11) ** 2)) + Math.exp(-(((y - .2) / .07) ** 2)) * 1.2 + (arm ? Math.exp(-(((y - 1.19) / .08) ** 2)) * .8 : 0) + .35; d += noise3(x * 13, y * 24 + x * 8, z * 13) * .0055 * bend + noise3(x * 30 + 5, y * 44, z * 30) * .0017; }
    return d;
  };
  const g = mesh(f, [-.66, -.02, -.24], [.66, 1.57, .24], .0115), P = g.attributes.position, n = P.count, si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), w = new Float32Array(NB);
    for (const p of parts) { if ((p.b > 2) && ((p.b & 1) === 1) !== x > 0) continue; const v = Math.exp(-Math.max(0, p.f(x, y, z)) / .013); if (v > w[p.b]) w[p.b] = v; }
    // soften hinge joints along the limb
    const S = x > 0 ? 0 : 1; if (y < .7 && y > .3) { const t = smooth(.45, .57, y); w[9 + S] = t; w[11 + S] = 1 - t; }
    if (y > .72 && Math.abs(x) < .22) { const t = smooth(.76, .97, y), k = w[9 + S] + w[0]; if (y < 1.0) { w[9 + S] = k * (1 - t); w[0] = Math.max(w[0], k * t); } const c = smooth(1.0, 1.28, y), q = Math.max(w[0], w[1]); if (y > .98) { w[0] = q * (1 - c); w[1] = q * c; } }
    if (y < .2 && Math.abs(x) < .2) { const t = smooth(.085, .15, y); w[13 + S] = 1 - t; w[11 + S] = t; }
    if (Math.abs(x) > .2 && y > .85) { const E = REST.elL, H = REST.haL, dx = H.x - E.x, dy = H.y - E.y, L = Math.hypot(dx, dy), u = ((Math.abs(x) - E.x) * dx + (y - E.y) * dy) / L, t = smooth(-.055, .055, u), h = smooth(L - .035, L + .01, u); const u0 = w[1]; w.fill(0); w[1] = u0 * smooth(.3, .2, Math.abs(x)); w[3 + S] = (1 - t); w[5 + S] = t * (1 - h); w[7 + S] = h; }
    const o = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4); let s = 0; for (const b of o) s += w[b]; if (!s) { o[0] = y > 1.2 ? 1 : 0; w[o[0]] = s = 1; }
    o.forEach((b, k) => { si[i * 4 + k] = b; sw[i * 4 + k] = w[b] / s; });
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setAttribute('aRest', P.clone());
  return g;
}
const bumpGLSL = `vec3 bumpN(vec3 n, vec3 vp, float h){ vec3 a=dFdx(vp),b=dFdy(vp); vec3 r1=cross(b,n),r2=cross(n,a); float d=dot(a,r1); vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(d)*n-g); }`;

function suitMaterial(u) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: .8, sheen: .35, sheenRoughness: .55, sheenColor: new THREE.Color(.5, .5, .55) });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 aRest; varying vec3 vR; uniform float uT,uWind;\n${NOISE_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vR=aRest; { float loose = smoothstep(.98,.9,aRest.y)*smoothstep(.84,.9,aRest.y)*step(abs(aRest.x),.21)*1.6 + smoothstep(.45,.2,aRest.y)*smoothstep(.12,.2,aRest.y)*1.1 + .45*step(.95,aRest.y) + .5*smoothstep(.2,.3,abs(aRest.x));
      float w = vn3(aRest*vec3(16.,11.,16.)+vec3(uT*17.,-uT*13.,uT*9.))-.5; transformed += normal*w*loose*uWind*.02; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vR; uniform vec3 cJ,cA,cP,cS; uniform float uDirt;\n${NOISE_GLSL}\n${bumpGLSL}
      float line(float d,float w){ return 1.-smoothstep(w,w+.0015,abs(d)); } float gRough,gH;`)
      .replace('#include <map_fragment>', `{ vec3 r=vR; float ax=abs(r.x); bool arm=ax>.2&&r.y>.85; float along=dot(vec2(ax-.335,r.y-1.19),vec2(.564,-.826)); bool glove=arm&&along>.205; bool shoe=r.y<.118&&ax<.25;
        bool pad=r.z>.052&&abs(r.y-.53)<.075&&length(vec2((ax-.112)/.046,(r.y-.53)/.066))<1.; bool jacket=!glove&&!shoe&&(arm||r.y>.905+.012*sin(r.x*9.));
        vec3 c=cP; gRough=.86; float n=vn3(r*vec3(55.)), n2=vn3(r*vec3(9.,14.,9.)); float weave=sin(r.y*2600.)*sin((r.x+r.z)*2600.); gH=n*.0006+n2*.0022;
        if(jacket){ c=cJ; gRough=.62; float band=arm? along+.27 : 0.;
          if(!arm){ if(r.y>1.305&&r.y<1.345) c=cA; if(r.y>1.355&&r.y<1.363) c=cA; c*=1.-.6*line(r.x,.0035)*step(0.,r.z); c*=1.-.45*line(ax-.118-.03*sin(r.y*5.),.0012); if(r.y<.935+.012*sin(r.x*9.)) c*=.62; if(r.y>1.475) c*=.5; }
          else { if(band>.12&&band<.15) c=cA; if(band>.158&&band<.166) c=cA; c*=1.-.5*line(band-.245,.0014); if(along>.17) c=cJ*.5; }
          gH+=weave*.00006; }
        else if(glove){ c=vec3(.028); gRough=.7; if(along<.232) c=cA*.7; gH+=n*.0009; }
        else if(shoe){ c=cS; gRough=.72; if(r.y<.029){ c=vec3(.72,.69,.62); if(r.y>.019&&r.y<.022) c=cJ*.8; } else { c*=1.-.45*line(r.z-.06,.002); c*=1.-.4*line(r.y-.052-.3*max(0.,.04-r.z),.0014); if(ax>.1&&ax<.14&&r.z>.02&&r.z<.085&&fract(r.z*62.)<.45) c=vec3(.8); } }
        else if(pad){ c=vec3(.03); gRough=.38; gH=n2*.0005; }
        else { c*=1.-.5*line(ax-.112+.0*r.y,.0012)*step(r.z,0.); c*=.9+.25*n2; gH+=weave*.0001; if(r.y<.165) c*=.8; }
        float dirt=smoothstep(.45,.8,vn3(r*11.+3.))*smoothstep(.75,.1,r.y); c=mix(c,vec3(.13,.1,.07),clamp(dirt*.35+uDirt*smoothstep(.35,.7,vn3(r*7.)),0.,.85));
        diffuseColor.rgb=c; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=bumpN(normal,-vViewPosition,gH);');
    maskRider(s);
  };
  return m;
}
function buildHelmet(u) {
  const f = (x, y, z) => {
    let d = ellipsoid(x, y, z, [0, .012, -.008], [.124, .137, .152]);
    d = smin(d, ellipsoid(x, y, z, [0, -.06, .045], [.098, .062, .118]), .05);
    d = smin(d, cone(x, y, z, [0, .1, -.05], [0, .085, -.15], .035, .012), .06);
    const v = Math.max(Math.abs(y - .014) - .047 + Math.abs(x) * .06, -(z - .035)); d = smax(d, -Math.max(v, -(d + .006)), .004);     // visor recess
    d = Math.max(d, -(Math.max(Math.abs(y + .078) - .01, -(z - .1), Math.abs(x) - .036, -(d + .012))));                                    // chin vent
    d = Math.max(d, -(Math.max(Math.abs(y - .092) - .006, Math.abs(Math.abs(x) - .042) - .017, -(z - .03), -(d + .011))));                    // brow vents
    d = smax(d, -(y + .108), .012); d = Math.max(d, -cone(x, y, z, [0, -.2, -.02], [0, -.07, -.015], .078, .07));
    return d;
  };
  const g = mesh(f, [-.15, -.14, -.2], [.15, .17, .19], .0052);
  const m = new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: .06, roughness: .4 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vR;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvR=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vR; uniform vec3 cH,cT; float gRough,gMet;')
      .replace('#include <map_fragment>', `{ vec3 r=vR; vec3 c=cH; gRough=.35; gMet=0.; float ax=abs(r.x);
        bool vis=r.z>.03&&abs(r.y-.014)<.049-ax*.06;
        if(ax<.017) c=cT; else if(ax<.0215) c=cH*.2; if(r.y<-.02&&r.y>-.055&&r.z<.06) c=cT; if(abs(r.y+.02)<.0015&&r.z<.06) c*=.2;
        if(r.y<-.098) c=vec3(.03); if(r.z>.1&&abs(r.y+.078)<.011&&ax<.037) { c=vec3(.01); }
        if(vis){ c=vec3(.012,.014,.018); gRough=.05; gMet=.35; } diffuseColor.rgb=c; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gMet;');
    maskRider(s);
  };
  const h = new THREE.Mesh(g, m); h.castShadow = true; return h;
}

// ---------------------------------------------------------------- longboard
const L = .49, TOP = .128; // half length, deck-top height above the road
function buildBoard(u) {
  const root = new THREE.Group(), deck = new THREE.Group(); root.add(deck);
  const nx = 14, nz = 60, P = [], UV = [], I = [], w = t => { const a = Math.abs(t); return .118 * Math.pow(Math.max(0, 1 - Math.pow(a, 5.5)), .5) * (1 - .1 * Math.exp(-(((a - .72) / .12) ** 2))); };
  const top = (x, t) => .006 * (x / .118) ** 2 * 1.2 - .004 + .045 * smooth(.78, 1, Math.abs(t)) ** 1.3;
  for (const side of [0, 1]) for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const t = -Math.cos(j / nz * Math.PI), x = -Math.cos(i / nx * Math.PI) * w(t); P.push(x, top(x, t) - side * .0115, t * L); UV.push(x / .236 + .5, t * .5 + .5); }
  const nv = (nx + 1) * (nz + 1), q = (a, b, c, d) => I.push(a, b, c, b, d, c);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; q(a, a + nx + 1, a + 1, a + nx + 2); }
  const n0 = I.length; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = nv + j * (nx + 1) + i; q(a, a + 1, a + nx + 1, a + nx + 2); }
  const n1 = I.length, base = P.length / 3; for (const i of [0, nx]) for (let j = 0; j <= nz; j++) { const a = (j * (nx + 1) + i) * 3; P.push(P[a], P[a + 1], P[a + 2], P[a], P[a + 1] - .0115, P[a + 2]); UV.push(0, 0, 0, 1); }
  for (const s of [0, 1]) for (let j = 0; j < nz; j++) { const a = base + s * 2 * (nz + 1) + j * 2; s ? q(a, a + 2, a + 1, a + 3) : q(a, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I); g.addGroup(0, n0, 0); g.addGroup(n0, n1 - n0, 1); g.addGroup(n1, I.length - n1, 2); g.computeVertexNormals();
  const M = (o, body, h) => { const m = new THREE.MeshPhysicalMaterial(o); m.onBeforeCompile = s => { Object.assign(s.uniforms, u); if (body) { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vU;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvU=uv;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vU; uniform vec3 dA,dB,wC;\n${NOISE_GLSL}`).replace('#include <map_fragment>', body); } maskRider(s); }; m.customProgramCacheKey = () => 'bd' + h; return m; };
  const grip = M({ roughness: .97 }, `{ vec2 p=vU*vec2(236.,980.); float s=h12(floor(p*1.6)); vec3 c=vec3(.022+.05*step(.93,s)); vec2 q=vU-vec2(.5,.5); float wear=smoothstep(.35,.75,vn3(vec3(p*.03,1.)))*(exp(-pow((q.y-.27)*9.,2.))+exp(-pow((q.y+.27)*9.,2.))); c=mix(c,vec3(.12,.11,.1),wear*.5); if(abs(q.x)<.012&&abs(q.y)<.44) c=dB*.5; diffuseColor.rgb=c; }`, 1);
  const art = M({ roughness: .3, clearcoat: .7, clearcoatRoughness: .15 }, `{ vec2 q=vU-.5; q.y*=4.; vec3 c=dA; float m=q.y+.35*sin(q.x*5.)+.3*abs(fract(q.x*2.3+.2)-.5); for(int i=0;i<6;i++){ float k=float(i)*.24-.7; c=mix(c,mix(dA,dB,mod(float(i),2.)),smoothstep(0.,.01,m-k)); } if(length(q-vec2(0.,-.95))<.26) c=dB; diffuseColor.rgb=mix(c,vec3(.45,.3,.17),.65*smoothstep(.6,.75,vn3(vec3(vU*vec2(30.,8.),4.)))); }`, 2);
  const ply = M({ roughness: .6 }, `{ float l=vU.y*7.; vec3 c=mix(vec3(.62,.42,.24),vec3(.36,.2,.1),step(.5,fract(l*.5))); if(floor(l)==3.) c=dA; diffuseColor.rgb=c; }`, 3);
  const dm = new THREE.Mesh(g, [grip, art, ply]); dm.position.y = TOP; dm.castShadow = true; deck.add(dm);
  const steel = M({ color: 0xb9bcc0, metalness: 1, roughness: .3 }, null, 4), dark = M({ color: 0x25272a, metalness: .8, roughness: .45 }, null, 5), rubber = M({ color: 0xc05a28, roughness: .5 }, null, 6), ure = M({ roughness: .42, clearcoat: .3 }, 'diffuseColor.rgb=wC*(.92+.08*h12(floor(vU*90.)));', 7);
  const wheels = [], trucks = [], prof = [[.012, .0265], [.018, .0265], [.026, .0255], [.0335, .0225], [.035, .017], [.035, -.017], [.0335, -.0225], [.026, -.0255], [.018, -.0265], [.012, -.0265]].map(a => new THREE.Vector2(...a)), wg = new THREE.LatheGeometry(prof, 32); wg.rotateZ(Math.PI / 2);
  const cy = (r, l, m, seg = 14) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, seg), m); c.castShadow = true; return c; };
  for (const s of [1, -1]) {
    const tr = new THREE.Group(); tr.position.set(0, 0, s * .345); deck.add(tr); const bp = new THREE.Mesh(new THREE.BoxGeometry(.056, .007, .095), dark); bp.position.y = TOP - .021; tr.add(bp);
    for (const a of [-1, 1]) for (const b of [-1, 1]) { const k = cy(.0032, .004, steel, 8); k.position.set(a * .02, TOP + .001, b * .032); tr.add(k); }
    const h = new THREE.Group(); h.position.y = .035; tr.add(h); trucks.push({ h, s });
    const hg = new THREE.Mesh(new THREE.CapsuleGeometry(.0125, .1, 6, 14), dark); hg.rotation.z = Math.PI / 2; hg.castShadow = true; h.add(hg); const ax = cy(.004, .25, steel); ax.rotation.z = Math.PI / 2; h.add(ax);
    const bu = cy(.0145, .028, rubber); bu.position.set(0, .034, -s * .006); bu.rotation.x = s * .5; h.add(bu); const kp = cy(.004, .064, steel, 8); kp.position.copy(bu.position); kp.rotation.x = s * .5; h.add(kp); const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.009, .05, 4, 10), dark); arm.position.set(0, .03, s * .018); arm.rotation.x = -s * .8; h.add(arm);
    for (const x of [-1, 1]) { const wl = new THREE.Group(); wl.position.x = x * .094; const tyre = new THREE.Mesh(wg, ure); tyre.castShadow = true; const hub = cy(.0125, .051, steel, 18); hub.rotation.z = Math.PI / 2; const core = cy(.0165, .046, dark, 18); core.rotation.z = Math.PI / 2; wl.add(tyre, core, hub); for (let i = 0; i < 3; i++) { const d = cy(.0022, .0515, dark, 6); d.rotation.z = Math.PI / 2; d.position.set(0, Math.cos(i * 2.09) * .0085, Math.sin(i * 2.09) * .0085); wl.add(d); } h.add(wl); wheels.push(wl); }
  }
  return { root, deck, wheels, trucks };
}

// ---------------------------------------------------------------- poses
// Board frame: +z travel, +y up, +x left. Left foot forward, so the chest faces -x.
// pel xyz, pelvis yaw, chest pitch, chest yaw, chest roll, handL xyz, handR xyz (from pelvis),
// footL xyz toe, footR xyz toe (from deck top), heel lift R
const p = (pel, py, cp, cy, cr, hl, hr, fl = [0, 0, .25, -38], fr = [0, 0, -.25, -80], heel = 0) => new Float32Array([...pel, py, cp, cy, cr, ...hl, ...hr, ...fl, ...fr, heel]);
const POSE = {
  cruise: p([.035, .775, -.03], -62, 20, -44, 0, [-.1, .12, .43], [-.2, .06, -.36]),
  tuck: p([.02, .5, -.17], -26, 64, -10, 0, [.1, .2, -.14], [-.06, .22, -.17], [0, 0, .25, -14], [.01, .03, -.13, -30], .5),
  carveL: p([.075, .6, -.03], -58, 34, -34, 4, [.12, -.03, .46], [-.22, .24, -.36]),
  carveR: p([-.03, .58, -.03], -66, 42, -50, -4, [-.3, .12, .42], [-.33, -.08, -.2]),
  slideL: p([.2, .44, -.04], -78, 30, -62, 0, [.42, -.55, .17], [-.36, .36, -.2]),
  slideR: p([-.12, .42, 0], -96, 52, -86, 0, [-.42, .06, .4], [-.52, -.52, -.1]),
  brake: p([-.02, .66, .05], -22, 30, -16, 0, [.2, .12, .34], [-.3, .16, -.12], [0, 0, .2, -14], [-.21, -TOP + .004, -.02, -8]),
  push: p([-.045, .73, .1], -14, 32, -8, 0, [.12, .08, .3], [-.26, .06, -.2], [0, 0, .2, -8], [-.19, -TOP, -.1, -4]),
  air: p([.0, .58, -.02], -62, 32, -40, 0, [.0, .42, .52], [-.18, .4, -.48]),
  grab: p([-.04, .46, .02], -66, 56, -58, 0, [.12, .52, .44], [-.1, -.42, -.08]),
  manual: p([.03, .72, -.2], -62, 12, -46, 0, [-.1, .3, .52], [-.2, .24, -.5]),
  crouch: p([.03, .5, -.04], -62, 46, -40, 0, [-.12, .0, .4], [-.22, -.06, -.34]),
};
const PN = POSE.cruise.length;

export class Rider {
  constructor(scene) {
    const c = () => ({ value: new THREE.Color() });
    this.u = { cJ: c(), cA: c(), cP: c(), cS: c(), cH: c(), cT: c(), dA: c(), dB: c(), wC: c(), uT: { value: 0 }, uWind: { value: 0 }, uDirt: { value: 0 } };
    const g = buildBody(); this.bones = []; const M0 = Array.from({ length: NB }, () => new THREE.Matrix4()); boneMatrices(REST, M0);
    this.M = Array.from({ length: NB }, () => new THREE.Matrix4());
    for (let i = 0; i < NB; i++) { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; this.bones.push(b); }
    this.body = new THREE.SkinnedMesh(g, suitMaterial(this.u)); this.body.frustumCulled = false; this.body.castShadow = this.body.receiveShadow = true;
    this.body.bind(new THREE.Skeleton(this.bones, M0.map(m => m.clone().invert())), new THREE.Matrix4()); this.body.bindMode = 'detached'; this.body.bindMatrixInverse.identity();
    this.helmet = buildHelmet(this.u); this.helmet.matrixAutoUpdate = false; this.headOff = new THREE.Matrix4().makeTranslation(0, .185, .03);
    this.board = buildBoard(this.u); scene.add(this.body, this.helmet, this.board.root);
    this.J = newJoints(); this.cur = POSE.cruise.slice(); this.t = 0; this.pushPhase = 0; this.comp = 0; this.compV = 0; this.wheel = 0; this.rag = null; this.root = new THREE.Matrix4(); this.look = V(0, 0, 1);
  }
  setKit(r, d, w) { const s = (k, v) => this.u[k].value.set(v); s('cJ', r.jacket); s('cA', r.accent); s('cP', r.pants); s('cS', r.shoe); s('cH', r.helmet); s('cT', r.stripe); s('dA', d.a); s('dB', d.b); s('wC', w.color); }
  reset() { this.rag = null; this.cur.set(POSE.cruise); this.comp = this.compV = 0; this.u.uDirt.value = 0; }

  // `s` is the rider state from physics.js
  update(s, dt) {
    this.t += dt; this.u.uT.value = this.t; this.u.uWind.value = clamp((s.speed - 3) / 22, .06, 1.25);
    if (this.rag) return this.updateRagdoll(s, dt);
    const W = {}, L_ = s.leanVis, sl = s.slideVis, gnd = s.onGround ? 1 : 0; this.airB = damp(this.airB || 0, 1 - gnd, gnd ? 14 : 9, dt);
    let r = 1; const take = (k, w) => { w = clamp(w) * r; if (w > 0) W[k] = (W[k] || 0) + w; r -= w; };
    take(s.grab ? 'grab' : 'air', this.airB); take('crouch', s.prep); if (s.manual) take('manual', 1);
    take(sl > 0 ? 'slideL' : 'slideR', smooth(.12, .85, Math.abs(sl))); if (s.braking) take('brake', 1); if (s.pushing) take('push', 1);
    take('tuck', s.tuckVis * (1 - .45 * Math.abs(L_))); take(L_ > 0 ? 'carveL' : 'carveR', Math.abs(L_) * 1.15); take('cruise', 1);
    const c = this.cur, k = 1 - Math.exp(-11 * dt); for (let i = 0; i < PN; i++) { let v = 0; for (const n in W) v += POSE[n][i] * W[n]; c[i] += (v - c[i]) * k; }
    // knees as suspension
    this.compV += (-this.comp * 190 - this.compV * 17) * dt + (s.impact || 0) * .55; s.impact = 0; this.comp = clamp(this.comp + this.compV * dt, -.12, .3);
    const buzz = gnd * clamp(s.speed / 30) * .0035 * Math.sin(this.t * 61) + Math.sin(this.t * 1.7) * .006 * (1 - clamp(s.speed / 14));

    // --- root (board) frame
    const R = this.root.compose(s.pos, _q.copy(s.quat), _a.set(1, 1, 1)); const B = this.board;
    B.root.matrixAutoUpdate = false; B.root.matrix.copy(R); const tilt = gnd * L_ * .2; B.deck.rotation.set(0, 0, 0); B.deck.position.set(0, 0, 0);
    const man = this.man = damp(this.man || 0, s.manual ? .2 : (s.popPitch || 0), 12, dt);
    this.deckM ||= new THREE.Matrix4(); const T = new THREE.Matrix4(), dm = this.deckM.identity();
    if (man > .001) { dm.makeTranslation(0, 0, -.345).multiply(T.makeRotationX(-man)).multiply(T.makeTranslation(0, 0, .345)); }
    const flipM = new THREE.Matrix4().copy(dm); if (s.flip || s.shuv) flipM.multiply(T.makeTranslation(0, .07 + .12 * Math.sin(Math.PI * clamp(s.flipT)), 0)).multiply(T.makeRotationY(s.shuv || 0)).multiply(T.makeRotationZ(s.flip || 0)).multiply(T.makeTranslation(0, -.07, 0));
    B.deck.matrixAutoUpdate = false; B.deck.matrix.copy(flipM).multiply(T.makeRotationZ(-tilt)); // deck tilts, trucks counter-steer
    for (const tr of B.trucks) { tr.h.rotation.z = tilt; tr.h.rotation.y = tr.s * tilt * .75; }
    this.wheel += (s.onGround ? s.speed * (1 - .75 * Math.abs(sl)) : s.speed) / .035 * dt; for (const w of B.wheels) w.rotation.x = this.wheel; B.root.updateMatrixWorld(true);

    // --- body in root frame
    const J = this.J, lean = L_ * (.5 + .12 * s.tuckVis) * gnd - sl * .12, tuckFeet = s.flipT > 0 && s.flipT < 1 ? .2 * Math.sin(Math.PI * s.flipT) : 0;
    const rot = v => { const cs = Math.cos(-lean), sn = Math.sin(-lean); const x = v.x * cs - v.y * sn, y = v.x * sn + v.y * cs; v.x = x; v.y = y; return v; };
    const Y = TOP, pel = mid.set(c[0], c[1] - this.comp + buzz + tuckFeet * .4, c[2]), py = c[3] * D;
    const basisYPR = (yaw, pitch, roll) => new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
    const qp = basisYPR(py, c[4] * .35 * D, 0), qc = basisYPR(c[5] * D + clamp(s.velYaw * .25, -.5, .5), Math.min(c[4] + this.comp * 90, 96) * D, c[6] * D);
    J.hipL.set(.095, -.01, 0).applyQuaternion(qp).add(pel); J.hipR.set(-.095, -.01, 0).applyQuaternion(qp).add(pel);
    // spine bends: lower part follows the pelvis, upper part the chest
    const up = _a.set(0, LEN.torso * .62, 0).applyQuaternion(qc).add(_b.set(0, LEN.torso * .4, 0).applyQuaternion(basisYPR(c[5] * D, c[4] * .72 * D, 0))); J.neck.copy(pel).add(up);
    J.shL.set(.185, -.05, 0).applyQuaternion(qc).add(J.neck); J.shR.set(-.185, -.05, 0).applyQuaternion(qc).add(J.neck);
    J.haL.set(c[7], c[8], c[9]).add(pel); J.haR.set(c[10], c[11], c[12]).add(pel);
    const sway = .012 * Math.sin(this.t * 2.3) + .01 * noise3(this.t * 3, 1, 2) * clamp(s.speed / 15); J.haL.y += sway; J.haR.y -= sway;
    for (const k of ['hipL', 'hipR', 'neck', 'shL', 'shR', 'haL', 'haR']) { rot(J[k]); J[k].y += Y; }
    // sliding glove reaches for the road
    if (gnd && Math.abs(sl) > .3) { const h = sl > 0 ? J.haL : J.haR, w = smooth(.3, .8, Math.abs(sl)); h.y = lerp(h.y, .035, w); }
    // feet ride on the deck (or push / drag on the road)
    this.pushPhase += dt * (s.pushing ? 1.55 : 0); if (!s.pushing) this.pushPhase = 0; const ph = this.pushPhase % 1; s.pushPhase = ph;
    const foot = (k, i, n) => { const v = J['ft' + n].set(c[i], c[i + 1] + .09, c[i + 2]), toe = c[i + 3] * D, on = c[i + 1] > -.06; let pit = 0;
      if (n === 'R') { v.y += .05 * c[21]; pit = c[21]; if (s.pushing && k) { const g = ph < .55 ? ph / .55 : 1; v.z += ph < .55 ? lerp(.36, -.5, g) : lerp(-.5, .36, smooth(.55, 1, ph)); v.y += ph < .55 ? .02 + .05 * smooth(.75, 1, g) : .16 * Math.sin((ph - .55) / .45 * Math.PI) + .05; pit = ph < .55 ? smooth(.6, 1, g) * .8 : .4; } }
      J['toe' + n].set(Math.sin(toe), -Math.sin(pit) * .9, Math.cos(toe)).normalize(); J['up' + n].set(0, 1, 0).addScaledVector(J['toe' + n], .9 * pit).normalize();
      if (on) { v.y += TOP; const x = v.x, y = v.y - TOP; v.x = x * Math.cos(tilt) + y * Math.sin(tilt); v.y = TOP + y * Math.cos(tilt) - x * Math.sin(tilt) + tuckFeet * (n === 'L' ? 1 : .9); v.x += tuckFeet * (n === 'L' ? .5 : -.4); v.applyMatrix4(dm); } else v.y += TOP; };
    foot(1, 13, 'L'); foot(1, 17, 'R');
    // IK
    const f = _c.set(0, 0, 1).applyQuaternion(qp); const kneeP = (n, tx) => J['pk' + n].copy(f).multiplyScalar(.55).addScaledVector(J['toe' + n], .75).addScaledVector(_b.set(tx, 0, 0), 1).normalize();
    kneeP('L', .0); kneeP('R', -.05); this.ik(J.hipL, J.ftL, LEN.th, LEN.sh, J.pkL, J.knL); this.ik(J.hipR, J.ftR, LEN.th, LEN.sh, J.pkR, J.knR);
    for (const [n, sg] of [['L', 1], ['R', -1]]) { J['pe' + n].set(sg * .55, -.35, -.75).applyQuaternion(qc); if (s.tuckVis > .5) J['pe' + n].y += .6; J['pe' + n].normalize(); this.ik(J['sh' + n], J['ha' + n], LEN.ua, LEN.fa, J['pe' + n], J['el' + n]); }
    // eyes stay on the road ahead
    const lk = _a.set(Math.sin(s.velYaw + L_ * .35), -.1 - .05 * s.tuckVis, Math.cos(s.velYaw + L_ * .35)); this.look.lerp(lk, 1 - Math.exp(-12 * dt)).normalize(); J.headF.copy(this.look); J.headU.set(Math.sin(lean * .6), 1, 0).addScaledVector(J.headF, -.0).normalize();
    // to world
    for (const k in J) { const v = J[k]; if (/^(p[ke]|toe|up|head)/.test(k)) v.transformDirection(R); else v.applyMatrix4(R); }
    this.commit();
  }
  ik(a, t, l1, l2, pole, out) { const d = _a.subVectors(t, a); let L = d.length(); const mx = (l1 + l2) * .998; if (L > mx) { t.copy(a).addScaledVector(d, mx / L); L = mx; } d.normalize(); const x = clamp((l1 * l1 - l2 * l2 + L * L) / (2 * L), -l1, l1), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)); _b.copy(pole).addScaledVector(d, -pole.dot(d)); if (_b.lengthSq() < 1e-6) _b.set(0, 1, 0); _b.normalize(); out.copy(a).addScaledVector(d, x).addScaledVector(_b, h); }
  commit() { boneMatrices(this.J, this.M); for (let i = 0; i < NB; i++) this.bones[i].matrixWorld.copy(this.M[i]); this.helmet.matrix.copy(this.M[2]).multiply(this.headOff); this.helmet.matrixWorldNeedsUpdate = true; this.head ||= V(); this.head.setFromMatrixPosition(this.helmet.matrix); }

  // ---------------------------------------------------------------- crash
  startRagdoll(vel, spin, groundFn) {
    const N = ['hipL', 'hipR', 'neck', 'shL', 'shR', 'elL', 'elR', 'haL', 'haR', 'knL', 'knR', 'ftL', 'ftR', 'head'], J = this.J, P = {}; J.head = this.head.clone(); const c = J.hipL.clone().add(J.neck).multiplyScalar(.5);
    for (const n of N) { const v = vel.clone().add(_a.subVectors(J[n], c).cross(spin).multiplyScalar(-1)); P[n] = { p: J[n].clone(), v, r: n === 'head' ? .14 : /hip|neck|sh/.test(n) ? .115 : n[0] === 'f' ? .07 : .055 }; }
    const link = (a, b, k = 1, min = 0) => ({ a: P[a], b: P[b], l: REST[a] && REST[b] ? REST[a].distanceTo(REST[b]) : P[a].p.distanceTo(P[b].p), k, min });
    const C = [link('hipL', 'hipR'), link('shL', 'shR'), link('shL', 'neck'), link('shR', 'neck'), link('hipL', 'neck'), link('hipR', 'neck'), link('hipL', 'shL'), link('hipR', 'shR'), link('hipL', 'shR'), link('hipR', 'shL'), link('head', 'neck'), link('head', 'shL', .5), link('head', 'shR', .5)];
    for (const s of 'LR') { C.push(link('sh' + s, 'el' + s), link('el' + s, 'ha' + s), link('hip' + s, 'kn' + s), link('kn' + s, 'ft' + s)); }
    const mn = (a, b, l) => C.push({ a: P[a], b: P[b], l, k: .4, min: 1 }); mn('haL', 'shL', .22); mn('haR', 'shR', .22); mn('ftL', 'hipL', .42); mn('ftR', 'hipR', .42); mn('knL', 'knR', .16); mn('ftL', 'ftR', .16); mn('knL', 'neck', .4); mn('knR', 'neck', .4); mn('haL', 'hipL', .16); mn('haR', 'hipR', .16);
    const bm = this.board.root.matrixWorld; const bp = V().setFromMatrixPosition(bm);
    this.rag = { P, C, g: groundFn, bp: bp.add(V(0, .06, 0)), bv: vel.clone().multiplyScalar(1.05).add(V(0, 2.2, 0)), bq: new THREE.Quaternion().setFromRotationMatrix(bm), bw: V(vel.z * .5, 3, -vel.x * .5), t: 0, hits: 0, acc: 0 };
    this.board.deck.matrix.identity();
  }
  updateRagdoll(s, dt) {
    const R = this.rag, h = 1 / 120; R.acc = Math.min(R.acc + dt, .1); R.t += dt; const nrm = V(); let hit = 0;
    while (R.acc >= h) { R.acc -= h;
      for (const n in R.P) { const q = R.P[n]; q.o = q.p.clone(); q.v.y -= 9.81 * h; q.p.addScaledVector(q.v, h); }
      for (let it = 0; it < 7; it++) for (const c of R.C) { const d = _a.subVectors(c.b.p, c.a.p), L = d.length() || 1e-4; if (c.min && L > c.l) continue; const k = c.k * .5 * (L - c.l) / L; c.a.p.addScaledVector(d, k); c.b.p.addScaledVector(d, -k); }
      for (const n in R.P) { const q = R.P[n]; const gy = R.g(q.p.x, q.p.z, nrm); const pen = gy + q.r - q.p.y; let fr = 0; if (pen > 0) { q.p.addScaledVector(nrm, pen * nrm.y); fr = 1; }
        q.v.subVectors(q.p, q.o).divideScalar(h); if (fr) { const vn = q.v.dot(nrm); if (vn < 0) q.v.addScaledVector(nrm, -vn); const sp = q.v.length(), f = Math.max(0, 1 - (5.2 * h) / Math.max(sp, 1e-3)); q.v.multiplyScalar(f); if (-vn > 2.4) hit = Math.max(hit, -vn); } if (q.v.lengthSq() > 2500) q.v.setLength(50); q.v.multiplyScalar(.9992); }
      // board: a tumbling box, roughly
      R.bv.y -= 9.81 * h; R.bp.addScaledVector(R.bv, h); const gy = R.g(R.bp.x, R.bp.z, nrm); if (R.bp.y < gy + .06) { R.bp.y = gy + .06; const vn = R.bv.dot(nrm); if (vn < 0) R.bv.addScaledVector(nrm, -1.4 * vn); R.bv.multiplyScalar(.993); R.bw.multiplyScalar(.97); if (R.bv.length() < 3) { const up = _b.set(0, 1, 0).applyQuaternion(R.bq), qf = _q.setFromUnitVectors(up, nrm); R.bq.premultiply(qf.slerp(new THREE.Quaternion(), .92)); R.bw.multiplyScalar(.9); } if (R.bv.length() < .5) R.bv.set(0, 0, 0); }
      const w = R.bw.length(); if (w > .01) R.bq.premultiply(_q.setFromAxisAngle(_a.copy(R.bw).divideScalar(w), w * h)).normalize();
    }
    if (hit && R.t - (R.last || -1) > .13) { R.last = R.t; R.hits++; s.onHit?.(hit, R.P.hipL.p); this.u.uDirt.value = Math.min(1, this.u.uDirt.value + .22); }
    const J = this.J, P = R.P; for (const n in P) if (J[n]) J[n].copy(P[n].p);
    const up = V().addVectors(J.hipL, J.hipR).multiplyScalar(-.5).add(J.neck).normalize(), lf = V().subVectors(J.shL, J.shR).normalize(), fw = V().crossVectors(lf, up).normalize();
    J.headU.subVectors(P.head.p, J.neck).normalize(); J.headF.copy(fw).addScaledVector(J.headU, -fw.dot(J.headU)).normalize();
    for (const n of 'LR') { const bend = (o, a, b, m, sg) => { o.copy(b).add(a).multiplyScalar(-.5).add(m); if (o.lengthSq() < .0025) o.copy(fw).multiplyScalar(sg); o.normalize(); if (o.dot(fw) * sg < -.2) o.copy(fw).multiplyScalar(sg); }; bend(J['pk' + n], J['hip' + n], J['ft' + n], J['kn' + n], 1); bend(J['pe' + n], J['sh' + n], J['ha' + n], J['el' + n], -1); const sh = V().subVectors(J['kn' + n], J['ft' + n]).normalize(); J['up' + n].copy(sh); J['toe' + n].copy(J['pk' + n]).addScaledVector(sh, -J['pk' + n].dot(sh)).normalize(); }
    this.commit(); this.center ||= V(); this.center.addVectors(J.hipL, J.neck).multiplyScalar(.5);
    const B = this.board.root; B.matrix.compose(_a.copy(R.bp).addScaledVector(_b.set(0, -.1, 0).applyQuaternion(R.bq), 1), R.bq, _c.set(1, 1, 1)); B.updateMatrixWorld(true);
  }
}
