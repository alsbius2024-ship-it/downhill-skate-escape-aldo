// Procedural PBR texture sets, atmosphere, and the shared ground shader.
import * as THREE from 'three';
import { noise2, fbm, ridged, rng, clamp, lerp, smooth } from './util.js';

// The active course theme. Set before any material is made; shaders bake it in.
export const SUN = new THREE.Vector3(.62, .47, .5).normalize(); export let TH = {};
export function setTheme(t, sea) { TH = { ...t, sea }; SUN.set(...t.sun).normalize(); }
const vec = a => `vec3(${a.map(v => v.toFixed(3)).join(',')})`;
const v3 = v => `vec3(${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)})`;

export const NOISE_GLSL = `
float h12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float h13(vec3 q){ q=fract(q*.1031); q+=dot(q,q.zyx+31.32); return fract((q.x+q.y)*q.z); }
float vn2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y); }
float vn3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 e=vec2(0,1);
 return mix(mix(mix(h13(i),h13(i+e.yxx),f.x),mix(h13(i+e.xyx),h13(i+e.yyx),f.x),f.y),mix(mix(h13(i+e.xxy),h13(i+e.yxy),f.x),mix(h13(i+e.xyy),h13(i+e.yyy),f.x),f.y),f.z); }
float fbm2(vec2 p){ return vn2(p)*.5+vn2(p*2.03+7.)*.25+vn2(p*4.1+3.)*.125+vn2(p*8.3)*.0625; }
`;

// Clear-sky colour by direction, shared by the sky dome and the sea's reflection.
export const SKY_GLSL = () => `vec3 skyG(vec3 d){ float y=max(d.y,0.), s=max(dot(d,${v3(SUN)}),0.); vec3 c=mix(vec3(.60,.72,.85),vec3(.075,.20,.47),pow(y,.52)); c=mix(c,${TH.sea == null ? (TH.hor ? `vec3(${TH.hor.slice(0, 3).join()}),exp(-y*${TH.hor[4].toFixed(1)})*${TH.hor[3]}` : 'vec3(.93,.83,.70),exp(-y*9.)*.55') : 'vec3(.80,.84,.87),exp(-y*10.)*.5'}); return c+vec3(1.,.72,.42)*(pow(s,6.)*.22+pow(s,40.)*.35); }`;

// Height fog that thickens into the valleys and glows toward the sun.
export function installAtmosphere() {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = `#ifdef USE_FOG\nvarying vec3 vFogV;\n#endif`;
  C.fog_vertex = `#ifdef USE_FOG\nvFogV = mvPosition.xyz;\n#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor; uniform float fogDensity; varying vec3 vFogV;
    vec3 applyAir(vec3 col){ float d=length(vFogV); vec3 dir=vFogV/d; vec3 upV=(viewMatrix*vec4(0.,1.,0.,0.)).xyz, sV=(viewMatrix*vec4(${v3(SUN)},0.)).xyz;
      float dy=dot(dir,upV), H=${TH.airH.toFixed(1)}, base=cameraPosition.y-(${(TH.sea ?? TH.airFloor).toFixed(1)}), k=dy/H; float t=abs(k*d)<1e-3? d : (1.-exp(-k*d))/k;
      float od=fogDensity*(exp(-max(base,-60.)/H)*t*1.15 + d*.36); float f=1.-exp(-od); float s=max(dot(dir,sV),0.);
      vec3 air=mix(fogColor,vec3(1.,.80,.56)*1.22,${TH.glow ? `${TH.glow[0]}*pow(s,${TH.glow[1].toFixed(1)})+${TH.glow[2]}*s` : TH.sea == null ? '.62*pow(s,5.)+.16*s' : '.46*pow(s,7.)+.07*s'}); return mix(col,air,f); }
  #endif`;
  C.fog_fragment = `#ifdef USE_FOG\ngl_FragColor.rgb = applyAir(gl_FragColor.rgb);\n#endif`;
}
// Alpha 0 tags the rider so motion blur leaves them sharp.
export function maskRider(s) { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a=0.;'); }

// ---------------------------------------------------------------- textures
let ANISO = 8; export const setAniso = a => { ANISO = a; };
function tex(data, n, srgb) { const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = ANISO; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }
// Build albedo (height in alpha) and normal (roughness in alpha) from per-pixel functions.
export function pbr(n, hf, cf, strength) {
  const H = new Float32Array(n * n), A = new Uint8Array(n * n * 4), N = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) H[y * n + x] = hf(x / n, y / n, x, y);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, h = H[i], c = cf(h, x / n, y / n, x, y), dx = (H[y * n + (x + 1) % n] - H[y * n + (x + n - 1) % n]) * strength, dy = (H[((y + 1) % n) * n + x] - H[((y + n - 1) % n) * n + x]) * strength, l = 1 / Math.hypot(dx, dy, 1);
    A[i * 4] = clamp(c[0], 0, 255); A[i * 4 + 1] = clamp(c[1], 0, 255); A[i * 4 + 2] = clamp(c[2], 0, 255); A[i * 4 + 3] = clamp(h) * 255;
    N[i * 4] = (-dx * l * .5 + .5) * 255; N[i * 4 + 1] = (-dy * l * .5 + .5) * 255; N[i * 4 + 2] = (l * .5 + .5) * 255; N[i * 4 + 3] = clamp(c[3] ?? .9) * 255;
  }
  return { map: tex(A, n, true), nrm: tex(N, n, false) };
}
// Tiling stones: distance to jittered cell centres.
export function worley(cells, seed) {
  const r = rng(seed), px = [], py = [], v = []; for (let i = 0; i < cells * cells; i++) { px.push(r()); py.push(r()); v.push(r()); }
  return (u, w) => { const x = u * cells, y = w * cells, ix = Math.floor(x), iy = Math.floor(y); let a = 9, b = 9, id = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const k = ((iy + j + cells) % cells) * cells + (ix + i + cells) % cells, d = Math.hypot(ix + i + px[k] - x, iy + j + py[k] - y); if (d < a) { b = a; a = d; id = v[k]; } else if (d < b) b = d; } return [a, b, id]; };
}
export function makeTextures(tick = () => {}) {
  const T = {}, n = 512;
  { const w = worley(74, 3), w2 = worley(128, 4), r = rng(5);
    T.asphalt = pbr(n, (u, v) => { const [a, b, id] = w(u, v), [c, d, i2] = w2(u, v); const s1 = smooth(.5, .2, a) * (id > .35 ? 1 : .35), s2 = smooth(.5, .2, c) * .5; return .3 + .42 * Math.max(s1, s2) + .1 * fbm(u * 8, v * 8, 4, 8) + r() * .05; },
      (h, u, v) => { const [, , id] = w(u, v), g = 62 + 58 * (h - .3) + 16 * fbm(u * 5, v * 5, 4, 5) + (id > .9 ? 26 : id < .1 ? -12 : 0); return [g * 1.0, g * .985, g * .955, .93 - .22 * clamp(h - .3)]; }, 2.6); }
  { const w = worley(26, 11), w2 = worley(60, 12); // gravel and dirt
    T.gravel = pbr(n, (u, v) => { const [a, , id] = w(u, v), [c, , i2] = w2(u, v); return .25 + (id > .55 ? Math.sqrt(Math.max(0, .2 - a * a)) * 1.3 : 0) + Math.sqrt(Math.max(0, .18 - c * c)) * (.35 + .5 * i2) + .2 * fbm(u * 6, v * 6, 5, 6); },
      (h, u, v) => { const [a, , id] = w(u, v), [, , i2] = w2(u, v), big = id > .55 && a < .4, g = big ? 118 + id * 46 : 92 + i2 * 44; const k = .62 + h * .6; return [g * k * 1.03, g * k * .94, g * k * .82, .95]; }, 3); }
  { const N = n, H = new Float32Array(N * N), K = new Float32Array(N * N), r = rng(21); // forest floor: needles, twigs, moss
    for (let i = 0; i < 26000; i++) { const x = r() * N, y = r() * N, a = r() * 6.28, L = 5 + r() * 15, z = r(), k = r(); for (let t = 0; t < L; t++) { const q = (((y + Math.sin(a) * t) | 0) & 511) * N + (((x + Math.cos(a) * t) | 0) & 511); if (z > H[q]) { H[q] = z; K[q] = k; } } }
    T.floor = pbr(n, (u, v, x, y) => .35 * H[y * N + x] + .32 + .55 * fbm(u * 5, v * 5, 5, 5), (h, u, v, x, y) => { const q = y * N + x, m = smooth(.0, .3, fbm(u * 4 + 9, v * 4, 5, 4)), k = K[q], b = .5 + H[q] * .7; return [lerp(74 + k * 58, 66, m) * b, lerp(56 + k * 36, 78, m) * b, lerp(38 + k * 20, 34, m) * b, .96]; }, 2); }
  { const N = n, H = new Float32Array(N * N), K = new Float32Array(N * N), r = rng(31); // meadow seen from above
    for (let i = 0; i < 30000; i++) { const x = r() * N, y = r() * N, a = r() * 6.28, L = 8 + r() * 20, k = r(), z0 = r() * .5; for (let t = 0; t < L; t++) { const z = z0 + t / L * .5, c = a + t * .02, q = (((y + Math.sin(c) * t) | 0) & 511) * N + (((x + Math.cos(c) * t) | 0) & 511); if (z > H[q]) { H[q] = z; K[q] = k; } } }
    T.grass = pbr(n, (u, v, x, y) => .12 + .6 * H[y * N + x] + .25 * fbm(u * 6, v * 6, 4, 6), (h, u, v, x, y) => { const q = y * N + x, k = K[q], b = .34 + H[q] * .85, d = smooth(-.1, .35, fbm(u * 3, v * 3, 4, 3)); return [lerp(86 + k * 52, 142 + k * 30, d * .7) * b, lerp(104 + k * 34, 126 + k * 22, d * .7) * b, lerp(42 + k * 14, 66, d * .6) * b, .95]; }, 1.7); }
  { const cr = (u, v) => { const a = fbm(u * 4, v * 4, 5, 4), q = Math.abs(noise2(u * 5 + a * 1.4, v * 9 + a * 2, 0)); return q; }; // layered rock
    const hf = (u, v) => { const wx = fbm(u * 3, v * 3, 4, 3) * .16, s = fbm(u * 3 + wx, v * 10 + wx * 5, 6, 0), t = 0; let h = .5 + .5 * fbmT(u + wx * .3, v + wx, 4, 11); const c = Math.abs(fbmT(u + .3, v + .1 + wx, 5, 7)); h -= .32 * smooth(.055, 0, c); const c2 = Math.abs(fbmT(u * 1, v + wx * .5, 9, 5)); h -= .16 * smooth(.04, 0, c2); return h + .12 * fbmT(u, v, 32, 32); };
    function fbmT(u, v, a, b) { let s = 0, g = .55, f = 1; for (let i = 0; i < 5; i++) { s += g * nt(u * a * f, v * b * f, a * f, b * f); g *= .52; f *= 2; } return s; }
    function nt(x, y, px, py) { return noiseP(x, y, px, py); }
    T.rock = pbr(n, hf, (h, u, v) => { const l = fbmT(u + .5, v, 2, 7), w = fbmT(u, v + .5, 3, 3), g = 92 + 78 * (h - .35) + 26 * l; return [g * (1.02 + .1 * w), g * (.985 + .04 * w), g * (.94 - .04 * w), .88]; }, 5.5); }
  { T.noise = pbr(256, (u, v) => .5 + fbm(u * 5, v * 5, 6, 5) * .75, (h, u, v) => [clamp(.5 + .75 * fbm(u * 5, v * 5, 6, 5)) * 255, clamp(.5 + .75 * fbm(u * 9 + 40, v * 9, 5, 9)) * 255, clamp(.5 + .75 * fbm(u * 16, v * 16 + 77, 4, 16)) * 255, 1], 3); T.noise.map.colorSpace = THREE.NoColorSpace; }
  return T;
}
// gradient noise with different periods per axis
const G = (() => { const r = rng(777), g = []; for (let i = 0; i < 1024; i++) { const a = r() * 6.2832; g.push(Math.cos(a) * 1.41, Math.sin(a) * 1.41); } return g; })();
function noiseP(x, y, px, py) {
  const xf = Math.floor(x), yf = Math.floor(y), u = x - xf, v = y - yf, m = (a, p) => ((a % p) + p) % p, x0 = m(xf, px), x1 = m(xf + 1, px), y0 = m(yf, py), y1 = m(yf + 1, py), h = (a, b) => (Math.imul(a, 374761393) + Math.imul(b, 668265263) >>> 11 ^ Math.imul(a * 7 + b, 1274126177) >>> 17) & 1023;
  const d = (i, a, b) => G[i * 2] * a + G[i * 2 + 1] * b, su = u * u * u * (u * (u * 6 - 15) + 10), sv = v * v * v * (v * (v * 6 - 15) + 10);
  return lerp(lerp(d(h(x0, y0), u, v), d(h(x1, y0), u - 1, v), su), lerp(d(h(x0, y1), u, v - 1), d(h(x1, y1), u - 1, v - 1), su), sv);
}

// ---------------------------------------------------------------- ground
export function groundUniforms(T) { return { tGrass: { value: T.grass.map }, nGrass: { value: T.grass.nrm }, tFloor: { value: T.floor.map }, nFloor: { value: T.floor.nrm }, tRock: { value: T.rock.map }, nRock: { value: T.rock.nrm }, tGravel: { value: T.gravel.map }, nGravel: { value: T.gravel.nrm }, tAsph: { value: T.asphalt.map }, nAsph: { value: T.asphalt.nrm }, tNoise: { value: T.noise.map }, uGal: { value: new THREE.Vector2(-99, -98) }, uLamp: { value: 0 } }; }
const GROUND = () => `
uniform sampler2D tGrass,nGrass,tFloor,nFloor,tRock,nRock,tGravel,nGravel,tNoise; varying vec3 vW; varying vec3 vNw; varying vec2 vInfo;
struct G3{ vec3 c; vec3 n; float r; };
vec3 nt(sampler2D t, vec2 uv){ return texture2D(t,uv).xyz*2.-1.; }
G3 ground(vec3 w, vec3 N, float forest, float gravelAmt){
  G3 o; vec3 mac=texture2D(tNoise,w.xz*.0043).rgb, mic=texture2D(tNoise,w.xz*.037).rgb; float dist=length(w-cameraPosition), far=smoothstep(25.,140.,dist);
  vec2 u=w.xz*.42, u2=w.zx*.093+3.7;
  vec4 a=mix(texture2D(tGrass,u),texture2D(tGrass,u2),.25+.5*far), b=mix(texture2D(tFloor,u*.9),texture2D(tFloor,u2),.25+.5*far);
  ${!TH.soft && TH.sea == null ? '' : `if(far>.01){ vec2 ur=mat2(.8,-.6,.6,.8)*w.xz; a=mix(a,texture2D(tGrass,ur*.031)*.55+texture2D(tGrass,ur.yx*.0113+.3)*.45,.72*far); }`}
  float f=smoothstep(.35,.62,forest+(mic.r-.5)*.7+(b.a-a.a)*.25); vec3 c=mix(a.rgb*mix(${vec(TH.grassA)},${vec(TH.grassB)},smoothstep(.42,.7,mac.g)),b.rgb,f); vec3 n=mix(nt(nGrass,u),nt(nFloor,u*.9),f);
  vec4 g=texture2D(tGravel,u*1.15); float gv=${TH.kind === 'urban' ? '0.*' : ''}smoothstep(.45,.55,gravelAmt+(g.a-.5)*.35+(mic.g-.5)*.5); c=mix(c,g.rgb*.86,gv); n=mix(n,nt(nGravel,u*1.15),gv);
  vec3 Nw=normalize(N+vec3(n.x,0.,n.y)*.85*(1.-.6*far)); float h=mix(mix(a.a,b.a,f),g.a,gv);
  // rock on the steep faces, projected from two sides
  float sl=1.-N.y; float rk=smoothstep(${(TH.rk || [.16, .3]).map(v => v.toFixed(2)).join()},sl+(mic.b-.5)*.22+(mac.r-.5)*.14-(h-.4)*.06);
  if(rk>.003){ vec3 k=pow(abs(N),vec3(4.)); k.y*=.6; k/=k.x+k.y+k.z; vec2 ux=w.zy*.16,uz=w.xy*.16,uy=w.xz*.16; vec4 r=texture2D(tRock,ux)*k.x+texture2D(tRock,uz)*k.z+texture2D(tRock,uy)*k.y; vec4 r2=texture2D(tRock,ux*.23+.3)*k.x+texture2D(tRock,uz*.23+.3)*k.z+texture2D(tRock,uy*.23)*k.y;
    vec3 q=nt(nRock,ux),p=nt(nRock,uz),y=nt(nRock,uy), q2=nt(nRock,ux*.23+.3),p2=nt(nRock,uz*.23+.3); vec3 rn=normalize(N+(vec3(0.,q.y,q.x)*k.x+vec3(p.x,p.y,0.)*k.z+vec3(y.x,0.,y.y)*k.y)*1.15+(vec3(0.,q2.y,q2.x)*k.x+vec3(p2.x,p2.y,0.)*k.z)*.8);
    vec3 rc=r.rgb*(r2.rgb*8.+.55)*mix(${vec(TH.rockA)},${vec(TH.rockB)},mac.b)*(.78+.5*texture2D(tNoise,vec2(w.x*.02+w.z*.02,w.y*.11)).g); float moss=smoothstep(.45,.75,rn.y+(mic.g-.5)*.8); rc=mix(rc,c*.8,moss*.75); float m=smoothstep(.3,.7,rk+(r.a-.5)*.7); c=mix(c,rc,m); Nw=normalize(mix(Nw,rn,m)); }
  // last winter's snow lies in the high hollows
  float sn=smoothstep(.0,.55,(w.y-10.)/170.+(mac.r-.62)*2.6+(mic.r-.5)*.5-sl*2.2-h*.2)*${TH.snow.toFixed(1)}; c=mix(c,vec3(.86,.89,.93),sn); Nw=normalize(mix(Nw,N,sn*.7));
  ${TH.kind === 'urban' ? 'float pv=1.-smoothstep(.04,.2,forest); c=mix(c,vec3(.27,.26,.245)*(.65+.5*mic.r)*(.8+.4*mac.g),pv); Nw=normalize(mix(Nw,N,pv*.8)); forest*=.3;' : ''}
  ${TH.sea == null ? '' : `float wl=w.y-(${TH.sea.toFixed(2)})+(mic.r-.5)*3.; float wt=smoothstep(4.5,1.2,wl); c*=mix(vec3(1.),vec3(.34,.36,.36),wt); float sand=smoothstep(3.,.5,wl)*smoothstep(.42,.2,sl); c=mix(c,vec3(.42,.36,.25)*(.8+.4*mic.g),sand); float strat=texture2D(tNoise,vec2(w.y*.034,(w.x+w.z)*.0016)).r; c*=mix(1.,.72+.62*strat,smoothstep(.25,.5,sl)); sn=max(sn,wt*.75);`}
  c*=mix(1.,.62,forest*smoothstep(.2,.9,forest)); o.c=c; o.n=Nw; o.r=mix(.96,.62,sn); return o; }
`;
const VERT = s => s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aInfo; varying vec2 vInfo; varying vec3 vW,vNw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz; vNw=normalize(mat3(modelMatrix)*normal); vInfo=aInfo;');
export function terrainMaterial(U) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: .8 });
  m.onBeforeCompile = s => { Object.assign(s.uniforms, U); s.vertexShader = VERT(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + NOISE_GLSL + GROUND() + 'G3 G_;').replace('#include <map_fragment>', 'G_=ground(vW,normalize(vNw),vInfo.y,smoothstep(8.5,5.,vInfo.x)); diffuseColor.rgb=G_.c;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=G_.r;').replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(G_.n,0.)).xyz);'); };
  return m;
}
// Road strip: asphalt, paint, wear, cracks, damp patches, crumbling edge, then verge.
export function roadMaterial(U) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = s => { Object.assign(s.uniforms, U);
    s.vertexShader = VERT(s).replace('attribute vec2 aInfo;', 'attribute vec2 aInfo; attribute vec4 aRoad; varying vec4 vRd;').replace('vInfo=aInfo;', 'vInfo=aInfo; vRd=aRoad;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + NOISE_GLSL + GROUND() + `
      uniform sampler2D tAsph,nAsph; uniform vec2 uGal; uniform float uLamp; varying vec4 vRd; G3 G_; float gWet;
      float crackField(vec2 p,float sc){ vec3 n=texture2D(tNoise,p*sc).rgb; return abs(n.r-.5)+abs(n.g-.5)*.12; }
      void road(){ float s=vRd.x,l=vRd.y,hw=vRd.z,dep=vRd.w; vec3 w=vW,N=normalize(vNw); vec3 mac=texture2D(tNoise,vec2(s,l)*.011).rgb, mic=texture2D(tNoise,vec2(s,l)*.11).rgb; float fine=texture2D(tNoise,vec2(s,l)*.9).b;
        float edge=${TH.kind === 'urban' ? 'hw+.5' : 'hw+.18+(mic.r-.5)*.75+(fine-.5)*.28'}; float on=smoothstep(.03,-.03,abs(l)-edge); vec2 uv=vec2(l,s)*.31;
        vec4 a=texture2D(tAsph,uv); vec4 a2=texture2D(tAsph,uv.yx*.37+.4); vec3 c=mix(a.rgb,a2.rgb,.3); vec3 n=nt(nAsph,uv); float r=texture2D(nAsph,uv).a;
        // resurfaced panels of slightly different age
        float seg=floor((s+18.*sin(s*.013))/47.); c*=.86+.34*h12(vec2(seg,1.)); 
        float lane=abs(abs(l)-hw*.5); float tr=exp(-pow((lane-.72)*2.6,2.)); c=mix(c,c*.74,tr*.55*(.5+mac.g)); n*=1.-.35*tr; r-=.1*tr;                    // tyre-polished tracks
        c*=1.-.32*exp(-pow((abs(l)-hw*.5)*2.2,2.))*mac.b;                                                                                                   // oil line
        c*=.88+.32*mac.r; c=mix(c,c*vec3(1.1,1.03,.92),mic.g*.5);
        // rectangular utility patches
        vec2 pc=vec2(floor(s/23.),floor((l+hw)/(hw))); vec2 pf=vec2(fract(s/23.)*23.,mod(l+hw,hw)); float ph=h12(pc+9.); if(ph>.72){ vec2 q=abs(pf-vec2(11.+ph*4.,hw*.5))-vec2(2.+ph*3.,.7+ph*.5); float d=max(q.x,q.y)+(fine-.5)*.05; c=mix(c,c*.6,smoothstep(.02,-.02,d)); float tl=smoothstep(.07,.03,abs(d)); c=mix(c,vec3(.018),tl*.85); r=mix(r,.72,tl); }
        // cracks: some open, some sealed with tar
        float ck=crackField(vec2(s*.8,l),.055); float cm=smoothstep(.42,.62,mac.b+mac.g*.4-.1); float cr=smoothstep(.016,.004,ck)*cm; c=mix(c,vec3(.012),cr*.9); n.xy*=1.+cr*2.; float ts=smoothstep(.026,.02,crackField(vec2(s,l*.8)+40.,.03))*step(.56,mac.r); c=mix(c,vec3(.02),ts*.85); r=mix(r,.66,ts); n=mix(n,vec3(0.,0.,1.),ts*.8);
        ${TH.kind === 'urban' ? 'c=mix(c,vec3(.37,.34,.295)*(.62+.55*a.a)*(.78+.4*mac.r)*(1.-.22*tr),.8); { float jw=fwidth(s)+fwidth(l); float jt=max(smoothstep(.03+jw,.012,abs(mod(s,4.6)-2.3)),smoothstep(.03+jw,.012,abs(abs(l)-hw*.5))); c*=1.-.6*jt*smoothstep(.5,.05,jw); }' : ''}
        // paint
        float wear=smoothstep(.2,.62,a.a*.55+mic.b*.55+fine*.25-.12); float e=smoothstep(.065,.05,abs(abs(l)-(hw-.32))); float cl=smoothstep(.065,.05,abs(l))*step(fract(s/9.),.5)*step(.9,hw/3.3); ${TH.kind === 'urban' ? 'e=0.; cl=smoothstep(.065,.05,abs(abs(l)-.13))*step(3.5,hw);' : ''} float pt=max(e,cl)*wear; c=mix(c,${TH.kind === 'urban' ? 'vec3(.66,.42,.06)' : 'vec3(.72,.71,.67)'},pt*.92); r=mix(r,.62,pt); n=mix(n,vec3(0.,0.,1.),pt*.45);
        // needles and grit drift to the edges
        float gr=smoothstep(hw-1.3,hw+.1,abs(l)+(mic.r-.5)*1.5)*${TH.kind === 'urban' ? '.12' : '(.35+.65*vInfo.y)'}; vec4 fl=texture2D(tFloor,vec2(l,s)*.55); float gm=smoothstep(.5,.62,gr*.8+(fl.a-.5)*.9); c=mix(c,fl.rgb*.95,gm); r=mix(r,.95,gm);
        // damp in the forest shade
        float wet=smoothstep(.56,.72,mac.g*.7+mic.r*.28+vInfo.y*.13+${(TH.wet || 0).toFixed(2)})*(1.-gm); float pud=wet*smoothstep(.62,.34,a.a+mic.b*.18); c*=mix(1.,.5,wet); r=mix(r,mix(.42,.06,pud),wet); n=mix(n,vec3(0.,0.,1.),pud*.9);
        G3 g; g.c=c; g.n=N; g.r=r; if(on<.999||dep>.02){ g=ground(w,N,vInfo.y,1.15-smoothstep(hw+.6,hw+3.4,abs(l))*1.15); } 
        vec3 T=normalize(cross(N,vec3(sin(vInfo.x),0.,cos(vInfo.x)))), B=cross(T,N); vec3 Nw=normalize(N+(T*n.x+B*n.y)*.62);
        if(dep>.02){ vec3 q=texture2D(tRock,w.xz*.5+w.y*.4).rgb; vec3 dirt=mix(texture2D(tGravel,vec2(s+l,w.y*1.6)*.5).rgb*.62,q*.55,.35); float lay=smoothstep(.16,.13,dep); c=mix(dirt,vec3(.035),lay); r=.97; Nw=normalize(N+(texture2D(nRock,w.xz*.4+w.y).xyz-.5)*1.3); on=1.; }
        c=mix(g.c,c,on); Nw=normalize(mix(g.n,Nw,on)); r=mix(g.r,r,on); G_.c=c; G_.n=Nw; G_.r=clamp(r,.05,1.); }`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ float gk=smoothstep(uGal.x-1.,uGal.x+7.,vRd.x)*smoothstep(uGal.y+1.,uGal.y-7.,vRd.x); reflectedLight.indirectDiffuse*=1.-.25*gk; reflectedLight.indirectSpecular*=1.-.75*gk; reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(1.,.6,.27)*gk*uLamp*(.10+.16*pow(.5+.5*cos((vRd.x-uGal.x-3.)*.8976),2.)); }').replace('#include <map_fragment>', 'road(); diffuseColor.rgb=G_.c;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=G_.r;').replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(G_.n,0.)).xyz);'); };
  return m;
}
// Foliage: wind sway, light glowing through, distance dither.
export function foliage(m, U, { wind = 1, trans = .5, fade = null, depth = false } = {}) {
  const fadeV = fade ? 'varying float vFd;' : '';
  m.onBeforeCompile = s => { Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime; uniform vec3 uCam; ${fadeV}`).replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 c=vec3(0.);
      #ifdef USE_INSTANCING
        c=instanceMatrix[3].xyz;
      #endif
      float h=position.y, ph=c.x*.3+c.z*.23; float sw=sin(uTime*1.1+ph)+.5*sin(uTime*2.3+ph*2.1); transformed.x+=sw*h*h*.00055*${wind.toFixed(2)}; transformed.xyz+=sin(uTime*vec3(3.1,2.7,3.7)+position.zxy*3.+ph)*.022*${wind.toFixed(2)}*length(position.xz); ${fade ? `vFd=distance(c.xz,uCam.xz);` : ''} }`);
    const di = fade ? `{ float d=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584)))); if(1.-smoothstep(uLod.x,uLod.y,vFd)<d) discard; }` : '';
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${fade ? 'uniform vec2 uLod;' : ''}${fadeV}`).replace('#include <map_fragment>', di + '\n#include <map_fragment>');
    if (!depth) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${transGLSL(trans)}`); };
  m.customProgramCacheKey = () => 'fol' + wind + trans + (fade || '') + depth; return m;
}
export const transGLSL = k => `{ vec3 sV=(viewMatrix*vec4(${v3(SUN)},0.)).xyz; float t=pow(max(dot(-geometryViewDir,sV),0.),3.)*${k.toFixed(2)}; reflectedLight.directDiffuse += diffuseColor.rgb*directLight.color*t*(.35+.65*float(1.)); }`;
