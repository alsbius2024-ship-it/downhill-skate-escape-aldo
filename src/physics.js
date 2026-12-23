// Skateboard dynamics, tricks, balance and crashes. Runs at a fixed 120 Hz, no rendering,
// so the same code plays the game, drives the menu demo and runs in the test bot.
import * as THREE from 'three';
import { clamp, lerp, damp, smooth, wrapPi, noise2 } from './util.js';

const G = 9.81, UP = new THREE.Vector3(0, 1, 0), _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _z = new THREE.Vector3(), _n = new THREE.Vector3();
export const GRIP = .94;
const FLIPS = { kick: ['Kickflip', 200, 1, 0, .5], heel: ['Heelflip', 220, -1, 0, .5], tre: ['360 flip', 450, 1, 1, .62] };

export class Sim {
  constructor(track, world, ents, emit) { this.t = track; this.w = world; this.ents = ents; this.emit = emit; this.st = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), vel: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0) }; this.kit = { grip: 1, aero: 1, pop: 1, slide: 1, roll: 1 }; this.reset(track.start); }

  reset(s, v = 0) {
    const S = this.st, t = this.t; Object.assign(S, { s, l: 0, psi: t.h[s | 0], speed: v, vy: 0, onGround: true, lean: 0, leanVis: 0, slide: 0, slideVis: 0, slideDir: 1, spin: 0, spinV: 0, sw: false, flipT: 0, flip: 0, shuv: 0, flipKind: null, prep: 0, charge: -1, popPitch: 0, tuckVis: 0, manual: false, manT: 0, braking: false, pushing: false, grab: false, grabT: 0, impact: 0, velYaw: 0, balance: 1, crashed: false, airT: 0, airTop: 0, offroad: false, rumble: 0, wob: 0, scrape: 0, slideT: 0, slidePts: 0, invuln: 1.2, wasGap: false });
    const p = t.xz(s, 0); S.pos.set(p[0], t.surface(s, 0), p[1]); this.combo = []; this.comboT = 0; this.prevVy = -v * t.g[s | 0]; this.pose();
  }
  gy(x, z) { const L = this.t.locate(x, z, this.st.s); return this.t.ground(x, z, L); }
  slopes() { const S = this.st, e = .32, sx = Math.sin(S.psi), cz = Math.cos(S.psi), { x, z } = S.pos; S.sf = (this.gy(x + sx * e, z + cz * e) - this.gy(x - sx * e, z - cz * e)) / (2 * e); S.sl = (this.gy(x + cz * .2, z - sx * .2) - this.gy(x - cz * .2, z + sx * .2)) / .4; S.sf = clamp(S.sf, -1.6, 1.6); S.sl = clamp(S.sl, -1.2, 1.2); S.n.set(-S.sf * sx - S.sl * cz, 1, -S.sf * cz + S.sl * sx).normalize(); }

  // combo handling -------------------------------------------------------
  trick(name, pts) { this.combo.push({ name, pts: Math.round(pts) }); this.comboT = 2.8; this.emit('trick', { name, pts: Math.round(pts), mult: this.mult() }); }
  mult() { return Math.min(10, Math.max(1, this.combo.length)); }
  bank() { if (!this.combo.length) return; const pts = this.combo.reduce((a, c) => a + c.pts, 0) * this.mult(); this.emit('bank', { pts, mult: this.mult(), n: this.combo.length }); this.combo = []; }
  crash(why, extra) { const S = this.st; if (S.crashed || S.invuln > 0 && why !== 'fall') { if (S.invuln > 0) return false; return true; } S.crashed = true; this.combo = []; S.why = why; const cf = 1 / Math.hypot(1, S.sf || 0); S.vel.set(Math.sin(S.psi) * S.speed * (S.onGround ? cf : 1), S.onGround ? Math.max(this.prevVy, -20) : S.vy, Math.cos(S.psi) * S.speed * (S.onGround ? cf : 1)); if (extra) S.vel.add(extra); this.emit('crash', { why }); return true; }
  hurt(b, why) { const S = this.st; if (S.invuln > 0) return; S.balance -= b; S.wob = Math.min(1, S.wob + b); if (S.balance <= 0) this.crash(why); }

  step(dt, I) {
    const S = this.st, t = this.t, K = this.kit; if (S.crashed) return; S.invuln = Math.max(0, S.invuln - dt); S.balance = Math.min(1, S.balance + .22 * dt); S.wob = Math.max(0, S.wob - 1.2 * dt); S.scrape = Math.max(0, S.scrape - dt * 5);
    const L = t.locate(S.pos.x, S.pos.z, S.s); S.s = L.s; S.l = L.l; const hw = t.halfWidth(S.s), al = Math.abs(S.l), st = clamp(I.steer, -1, 1);
    S.offroad = al > hw + .3 + (t.def.urban ? 5 : 0) && !t.onBridge(S.s); this.comboT -= dt * (S.manual || !S.onGround || Math.abs(S.slideVis) > .3 ? 0 : 1); if (this.comboT <= 0) this.bank();
    S.onGround ? this.ground(dt, I, st, L, hw, al, K) : this.air(dt, I, st, K); if (S.crashed) return this.pose();
    this.walls(dt, hw); if (!S.crashed) this.contacts(dt); this.pose(dt);
  }

  ground(dt, I, st, L, hw, al, K) {
    const S = this.st, t = this.t; this.slopes(); const v = S.speed, cf = 1 / Math.hypot(1, S.sf);
    const rate = Math.abs(st) > Math.abs(S.lean) ? 6.2 : 8.5; S.lean = damp(S.lean, st, rate, dt);
    // --- slide state
    const wantSlide = I.slide && v > 3.5; if (wantSlide && Math.abs(st) > .15) S.slideDir = Math.sign(st); else if (wantSlide && S.slideVis === 0) S.slideDir = Math.sign(S.lean || t.at(S.s + 6).k || 1);
    S.slide = damp(S.slide, wantSlide ? S.slideDir * (.62 + .38 * Math.abs(st)) : 0, wantSlide ? 7 : 6, dt); if (!wantSlide && Math.abs(S.slide) < .02) S.slide = 0; S.slideVis = S.slide; const sl = Math.abs(S.slide);
    if (sl > .45 && v > 5) { S.slideT += dt; S.slidePts += dt * 130 * clamp(v / 14, .5, 1.8); } else if (S.slideT > 0) { if (S.slideT > .45) this.trick('Powerslide', 60 + S.slidePts); S.slideT = S.slidePts = 0; }
    // --- posture
    S.pushing = I.up && !I.brake && !wantSlide && v < (S.pushing ? 7.2 : 5.6) && S.sf > -.3 && !S.manual; const tuck = I.up && !S.pushing && !I.brake && sl < .2 && !S.manual ? 1 : 0; S.tuckVis = damp(S.tuckVis, tuck, 5, dt); S.braking = I.brake && v > .4 && sl < .3;
    // --- forces along the board
    let a = -G * S.sf * cf; const kd = lerp(.0042, .0013, S.tuckVis * (1 - .3 * Math.abs(S.lean))) * K.aero; a -= kd * v * v; const rough = S.offroad && !t.def.urban ? smooth(hw + .2, hw + 1.6, al) : 0; let rr = .095 * K.roll + rough * 5.2;
    if (S.pushing) a += (S.pushPhase || 0) < .55 ? 3.6 : .4; if (S.braking) rr += 5.4 + (v > 22 ? -1 : 0); rr += sl * sl * 7.4 * K.slide * (1 - .25 * rough);
    // --- steering: lean sets lateral acceleration, grip caps it
    const mu = GRIP * K.grip * (1 - .42 * rough) * (1 - .2 * S.tuckVis) * (1 + .2 * sl) * (S.manual ? .55 : 1), aMax = mu * G, R0 = 3.1 + (S.manual ? 4 : 0), want = Math.min(aMax, v * v / R0), aLat = S.lean * want; rr += Math.abs(aLat) * .045; S.aLat = aLat;
    let om = v > .3 ? aLat / v : 0; if (v > .8) om += clamp(-G * S.sl * cf / v, -1.2, 1.2) * (.62 - .3 * sl); S.psi += om * dt; const wobble = S.wob > .05 ? Math.sin(S.airClock = (S.airClock || 0) + dt * 34) * S.wob * .5 : 0; S.psi += wobble * dt; S.leanVis = clamp(S.lean * clamp(want / G * 1.15, .16, 1) + wobble * .25, -1, 1);
    let nv = v + a * dt; nv = nv > 0 ? Math.max(0, nv - rr * dt) : Math.min(0, nv + rr * dt); if (I.hold) nv = 0; S.speed = clamp(nv, 0, 42); S.rumble = clamp(v / 26) * (1 + rough * 2);
    if (rough > .1 && v > 9) this.hurt((v / 12) ** 1.5 * rough * 1.15 * dt, 'offroad'); if (S.braking && v > 21) this.hurt(.5 * dt, 'speed wobble'); if (S.crashed) return;
    // --- manual
    if (I.trickHeld && !I.jump && v > 2.5 && S.prep < .1 && sl < .2 && S.balance > .3 && !S.manLock) { S.manual = true; S.manT += dt; if (S.manT > 3.4) { this.hurt(.6, 'manual'); S.manual = false; S.manLock = true; } } else { if (S.manual && S.manT > .5) this.trick('Manual', S.manT * 140); S.manual = false; S.manT = 0; if (!I.trickHeld) S.manLock = false; }
    // --- ollie: press to crouch, release to pop
    if (I.jump && S.charge < 0 && !I.hold) S.charge = 0; let pop = 0; if (S.charge >= 0) { S.charge += dt; if ((!I.jump && S.charge > .05) || S.charge > .38) { pop = 3.35 + 1.15 * clamp(S.charge / .34); S.charge = -1; S.jumpLock = I.jump; } } if (S.jumpLock) { if (!I.jump) S.jumpLock = false; else if (!pop) S.charge = -1; } S.prep = damp(S.prep, S.charge >= 0 ? 1 : 0, 16, dt);
    // --- move and test whether the road falls away faster than we do
    const py = S.pos.y, d = S.speed * cf * dt; S.pos.x += Math.sin(S.psi) * d; S.pos.z += Math.cos(S.psi) * d; const y = this.gy(S.pos.x, S.pos.z), vyN = (y - py) / dt;
    if (pop) { this.leave(Math.max(this.prevVy, -8) + pop * K.pop, true); S.pos.y = py + S.vy * dt; return; }
    if (y - py > .15 + Math.abs(S.sf) * d * 1.6) { if (S.speed > 3.5) return this.crash('wall') && 0; S.speed = 0; S.pos.x -= Math.sin(S.psi) * (d + .1); S.pos.z -= Math.cos(S.psi) * (d + .1); return; }
    if (this.prevVy - G * dt - vyN > .55) { this.leave(this.prevVy, false); S.pos.y = Math.max(py + S.vy * dt, y); return; }
    const dv = vyN - this.prevVy; if (dv > .5) S.impact = Math.min(2, (S.impact || 0) + dv * .5); S.pos.y = y; this.prevVy = lerp(this.prevVy, vyN, .5);
  }
  leave(vy, popped) { const S = this.st; S.onGround = false; S.vy = vy; S.airT = 0; S.spin = 0; S.spinV = 0; S.flipT = 0; S.flip = S.shuv = 0; S.flipKind = null; S.popped = popped; S.grabT = 0; S.tricks = []; S.y0 = S.pos.y; S.takeS = S.s; S.manual = false; S.prep = 0; S.charge = -1; if (S.slideT > .45) this.trick('Powerslide', 60 + S.slidePts); S.slideT = S.slidePts = 0; S.kick = popped ? 1 : 0; if (popped) S.popPitch = .42; this.emit(popped ? 'pop' : 'launch', { v: S.speed, vy }); }

  air(dt, I, st, K) {
    const S = this.st, t = this.t; S.airT += dt; S.vy -= G * dt; S.popPitch = damp(S.popPitch, 0, 9, dt); S.slide = S.slideVis = damp(S.slideVis, 0, 7, dt); S.lean = damp(S.lean, 0, 3, dt); S.leanVis = S.lean; S.tuckVis = damp(S.tuckVis, 0, 5, dt); S.pushing = S.braking = false; S.prep = damp(S.prep, 0, 10, dt);
    S.speed = Math.max(0, S.speed - .0035 * S.speed * S.speed * dt); S.psi += st * .1 * dt;
    // spin, with a little help squaring up
    S.spinV = damp(S.spinV, Math.abs(st) > .3 ? st * 7.4 * K.pop : 0, Math.abs(st) > .3 ? 7 : 5, dt); S.spin += S.spinV * dt; const near = Math.round(S.spin / Math.PI) * Math.PI, e = near - S.spin; if (Math.abs(st) <= .3 && Math.abs(e) < 1.1) S.spin += e * (1 - Math.exp(-6 * dt));
    if (I.trick && !S.flipKind) { S.flipKind = I.brake ? 'heel' : I.up && I.combo ? 'tre' : 'kick'; if (I.kind) S.flipKind = I.kind; S.flipT = .001; this.emit('flip', {}); }
    if (S.flipKind) { const [name, pts, sg, sh, T] = FLIPS[S.flipKind]; S.flipT += dt / T; const k = smooth(0, 1, S.flipT); S.flip = sg * k * Math.PI * 2; S.shuv = sh * k * Math.PI * 2; if (S.flipT >= 1) { S.tricks.push([name, pts]); S.flipKind = null; S.flip = S.shuv = 0; S.flipT = 0; } }
    S.grab = !!I.slide && !S.flipKind && S.airT > .12; if (S.grab) S.grabT += dt;
    S.pos.x += Math.sin(S.psi) * S.speed * dt; S.pos.z += Math.cos(S.psi) * S.speed * dt; S.pos.y += S.vy * dt; const y = this.gy(S.pos.x, S.pos.z); S.above = S.pos.y - y; S.airTop = Math.max(S.airTop, S.above);
    if (S.pos.y > y) { if (S.airT > 4 || S.vy < -19) this.crash('fall'); return; }
    // --- landing
    const wasUnder = y - S.pos.y; S.pos.y = y; this.slopes(); const cf = 1 / Math.hypot(1, S.sf), hit = (S.speed * S.sf - S.vy) * cf, turns = Math.round(S.spin / Math.PI), err = Math.abs(S.spin - turns * Math.PI); S.onGround = true; S.grab = false;
    const v0 = S.speed; S.speed = clamp(S.speed * cf + S.vy * S.sf * cf, 0, 42); this.prevVy = S.speed * S.sf * cf; S.flipT = 0; const mid = S.flipKind; S.flipKind = null; S.flip = S.shuv = 0; S.airTop = 0;
    if (wasUnder > .45 + v0 * dt * 1.2 || t.inGap(S.s, S.l)) return this.crash('gap'); if (mid) return this.crash('mid-flip'); if (err > .95) return this.crash('under-rotated'); if (hit > 11) return this.crash('hard landing');
    if (turns & 1) S.sw = !S.sw; S.spin = 0; S.impact = clamp(hit * .42, .3, 4); this.emit('land', { hit, v: S.speed }); if (err > .5) { this.hurt(.38, 'sketchy landing'); S.speed *= .93; } if (hit > 7) this.hurt((hit - 7) * .16, 'hard landing'); if (S.crashed) return;
    const g = t.features.gap, T = S.tricks; if (S.takeS < g.a + 1 && S.s > g.b - .6) T.push(['Gap cleared', 600]); if (S.popped && S.airT > .3 && !T.length && !turns) T.push(['Ollie', 50]); if (turns) T.push([Math.abs(turns) * 180 + ' spin', [0, 150, 400, 750, 1200, 1800][Math.min(5, Math.abs(turns))]]); if (S.grabT > .25) T.push(['Indy grab', 100 + S.grabT * 260]); if (S.airT > .95) T.push(['Big air', S.airT * 180]); for (const [n, p] of T) this.trick(n, p); S.airT = 0;
  }

  walls(dt, hw) {
    const S = this.st, t = this.t, i = clamp(S.s | 0, 0, t.n - 1), side = S.l > 0 ? 1 : -1, br = t.onBridge(S.s), gal = t.inGallery(S.s), rail = br || gal || t.def.urban || this.w?.railAt?.[side > 0 ? 0 : 1][i]; if (!rail) return; const lim = br ? hw + .06 : hw + .66 + 3.3 * t.walk(S.s), base = t.surface(S.s, side * lim, false); if (Math.abs(S.l) < lim || Math.abs(S.l) > lim + 1.1 || S.pos.y > base + (gal || t.def.urban && !br ? 4.5 : .72)) return;
    const rel = wrapPi(S.psi - t.h[i]), vn = S.speed * Math.sin(rel) * side; const p = t.xz(S.s, side * (lim - .02)); S.pos.x = p[0]; S.pos.z = p[1]; if (S.onGround) S.pos.y = this.gy(p[0], p[1]); if (vn <= 0) return;
    if (vn > 4.2) return this.crash('rail', new THREE.Vector3(0, 1.6, 0)); S.psi = t.h[i] - side * .035; S.speed *= 1 - clamp(vn * .05 + dt * .8, 0, .5); S.scrape = 1; this.hurt(vn * .09 + dt * .25, 'rail'); this.emit('scrape', { v: S.speed, side });
  }
  contacts(dt) {
    const S = this.st, c = this.w?.hitTest?.(S.pos.x, S.pos.z, S.pos.y, .22); if (c) { if (S.speed > 3) return this.crash(c.type); S.speed = 0; const dx = S.pos.x - c.x, dz = S.pos.z - c.z, d = Math.hypot(dx, dz) || 1; S.pos.x = c.x + dx / d * (c.r + .24); S.pos.z = c.z + dz / d * (c.r + .24); }
    for (const e of this.ents.near(S.s)) {
      if (e.dead) continue; const ds = S.s - e.s, dl = S.l - e.l, ya = S.pos.y - e.y; const over = Math.abs(ds) < e.hs + .3 && Math.abs(dl) < e.hl + .2;
      if (e.coin) { if (Math.abs(ds) < .9 && Math.abs(dl) < 1.0 && ya < 2.3 && ya > -1.6) { e.dead = true; this.emit('coin', e); } continue; }
      if (over && ya < e.h) { if (e.soft) { if (!e.hit) { e.hit = true; S.impact = Math.min(3, S.impact + e.soft * 2.4); S.speed *= 1 - e.soft * .12; this.emit('bump', { k: e.soft }); this.hurt(e.soft * clamp(S.speed / 13, .3, 1.3), e.type); } } else if (S.speed > 3 || e.v) { const x = e.v ? new THREE.Vector3(Math.sin(t0(this.t, e.s)) * e.v * .6, 1.5, Math.cos(t0(this.t, e.s)) * e.v * .6) : null; if (e.light) this.emit('knock', e); if (this.crash(e.type, x)) { S.vel.multiplyScalar(e.light ? .75 : .42); return; } } else if (S.invuln <= 0) { S.speed = 0; S.pos.x -= Math.sin(S.psi) * .05; S.pos.z -= Math.cos(S.psi) * .05; } }
      else if (!e.soft && !e.passed && ds > e.hs + .3 && ds < e.hs + 3) { e.passed = true; const gapL = Math.abs(dl) - e.hl; if (S.speed > 9) { if (gapL < 0 && ya >= e.h) this.trick('Cleared it', 180); else if (gapL < 1.05) this.trick('Near miss', 120 + (e.v ? 100 : 0)); } }
    }
  }
  pose(dt = 0) {
    const S = this.st, tn = S.onGround ? S.n : UP; S.up ||= UP.clone(); S.up.lerp(S.onGround ? tn : _n.copy(S.up).lerp(UP, .3), S.onGround ? 1 - Math.exp(-28 * dt) || 1 : .015).normalize(); const beta = S.slideVis * 1.42, yaw = S.psi + beta + S.spin; S.yaw = yaw; S.velYaw = clamp(wrapPi(-beta - S.spin), -2.2, 2.2); _z.set(Math.sin(yaw), 0, Math.cos(yaw)); _x.crossVectors(S.up, _z).normalize(); _z.crossVectors(_x, S.up); _m.makeBasis(_x, S.up, _z); S.quat.setFromRotationMatrix(_m);
    if (!S.crashed) { const c = S.onGround ? 1 / Math.hypot(1, S.sf || 0) : 1; S.vel.set(Math.sin(S.psi) * S.speed * c, S.onGround ? this.prevVy : S.vy, Math.cos(S.psi) * S.speed * c); }
  }
}
const t0 = (t, s) => t.h[clamp(s | 0, 0, t.n - 1)];

// Autopilot: rides the menu demo and proves in tests that the course can be finished.
export class Bot {
  constructor(sim, skill = .86) { this.m = sim; this.skill = skill; this.l = 0; }
  input() {
    const S = this.m.st, t = this.m.t, v = S.speed, I = { steer: 0, up: true, brake: false, slide: false, jump: false }; let vt = 60, kMax = 0; const aM = GRIP * this.m.kit.grip * G * this.skill;
    for (let d = 2; d < 130; d += 4) { const k = Math.abs(t.k[Math.min(t.n - 1, (S.s + d) | 0)]); const vc = Math.sqrt(aM / Math.max(k * .93, 1e-4)); vt = Math.min(vt, Math.sqrt(vc * vc + 2 * 4.3 * Math.max(0, d - 6))); if (d < 40) kMax = Math.max(kMax, k); }
    const kA = t.at(S.s + 14 + v * .5).k; let tl = clamp(kA * 70, -1, 1) * (t.halfWidth(S.s + 15) - 1.5) * .55; const g = t.features.gap; if (S.s > g.a - 75 && S.s < g.b + 4) tl = this.ledge ? -3.0 : 1.2;
    const bad = this.m.ents.near(S.s, 60).filter(e => !e.coin && !e.dead && (e.s - S.s) > -2 && (e.s - S.s) < 12 + v * (e.v && e.dir < 0 ? 2.6 : 1.7)).sort((a, b) => a.s - b.s);
    if (bad.length) { const hw = t.halfWidth(S.s + 12) - .45; let best = 1e9, bl = tl; for (let l = -hw; l <= hw; l += .3) { let c = Math.abs(l - tl) * .5 + Math.abs(l - this.l) * .35; for (const e of bad) { const m = Math.abs(l - e.l) - e.hl; if (m < .95) c += (e.soft ? 4 : 26) * (1.1 - m); } if (c < best) { best = c; bl = l; } } tl = bl; }
    this.l += clamp(tl - this.l, -.05, .05); const Ld = 5 + v * .62, a = t.xz(S.s + Ld, this.l), al = wrapPi(Math.atan2(a[0] - S.pos.x, a[1] - S.pos.z) - S.psi), kap = 2 * Math.sin(al) / Ld; I.steer = clamp(kap * v * v / Math.min(GRIP * G, Math.max(v * v / 3.1, .1)) * 1.12, -1, 1);
    if (S.s > g.a - 90 && S.s < g.a) vt = Math.max(vt, 17); if (v > vt) { I.up = false; if (v > vt + .6) { if (v - vt > 3 && Math.abs(I.steer) > .25 && kMax > .02) I.slide = true; else I.brake = true; } } if (v > vt - 1.2) I.up = I.up && v < 6; if (!S.onGround) I.steer = 0; return I;
  }
}
