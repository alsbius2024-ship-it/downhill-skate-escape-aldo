// Headless check: the autopilot rides the course with no scenery. node test/bot.mjs [alpine|coast]
import { Track, DEFS } from '../src/track.js';
import { Sim, Bot } from '../src/physics.js';
const t = new Track(DEFS[process.argv[2] || 'alpine']), railAt = [new Uint8Array(t.n), new Uint8Array(t.n)];
for (const r of t.rails()) for (let s = r.a; s <= r.b; s++) railAt[r.side > 0 ? 0 : 1][s] = 1;
let fails = 0;
for (const skill of [.6, .75, .9]) {
  const log = [], sim = new Sim(t, { railAt }, { near: () => [] }, (k, d) => { if (/crash|trick/.test(k)) log.push(`${sim.st.s | 0}m ${k} ${d.why || d.name}`); });
  const bot = new Bot(sim, skill); let T = 0, vmax = 0, air = 0, crashes = 0, ga = 0;
  while (sim.st.s < t.finish && T < 600) { sim.step(1 / 120, bot.input()); T += 1 / 120; vmax = Math.max(vmax, sim.st.speed); ga = Math.max(ga, sim.st.airT); if (!isFinite(sim.st.pos.x)) throw Error('NaN'); if (sim.st.crashed) { crashes++; if (crashes > 15) break; let r = sim.st.s - 10; const g = t.features.gap; if (r > g.a - 60 && r < g.b + 6) r = g.a - 90; sim.reset(r, 5); } }
  console.log(`skill ${skill}: ${(T / 60 | 0)}:${(T % 60).toFixed(1)} finish=${sim.st.s >= t.finish} vmax=${(vmax * 3.6).toFixed(0)}km/h avg=${(t.finish / T * 3.6).toFixed(0)} air=${ga.toFixed(2)}s crashes=${crashes}`); console.log('  ' + log.join(' | ')); if (sim.st.s < t.finish) fails++;
}
// The careful line: past the collapse on the ledge, no jump.
{ let why = ''; const g = t.features.gap, sim = new Sim(t, { railAt }, { near: () => [] }, (k, d) => { if (k === 'crash') why = d.why; }), bot = new Bot(sim, .8); bot.ledge = true; sim.reset(g.a - 90, 12); for (let i = 0; i < 120 * 25 && sim.st.s < g.b + 20 && !why; i++) sim.step(1 / 120, bot.input()); check('ledge line', !why && sim.st.s > g.b + 19, why); }
// Tricks on the first straight, scripted like a player's inputs.
function ride(name, v, script, want, s0 = 60, setup) { const ev = [], sim = new Sim(t, { railAt }, { near: () => [] }, (k, d) => ev.push(k + ':' + (d.name || d.why || ''))); sim.reset(s0, v); sim.st.invuln = 0; setup?.(sim.st); for (let i = 0; i < 120 * 5; i++) { const T = i / 120; sim.step(1 / 120, { steer: 0, ...script(T, sim.st) }); } check(name, ev.some(e => e === want), ev.join(' ')); }
function check(n, ok, info) { console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : '  ' + info)); if (!ok) fails++; }
const jump = T => ({ jump: T < .3 });
ride('ollie', 9, jump, 'trick:Ollie'); ride('kickflip', 9, T => ({ ...jump(T), trick: Math.abs(T - .38) < .005 }), 'trick:Kickflip'); ride('heelflip', 9, T => ({ ...jump(T), trick: Math.abs(T - .38) < .005, kind: 'heel' }), 'trick:Heelflip'); ride('360 flip', 9, T => ({ ...jump(T), trick: Math.abs(T - .36) < .005, kind: 'tre' }), 'trick:360 flip');
ride('180 spin', 9, (T, S) => ({ ...jump(T), steer: !S.onGround && S.airT < .48 ? 1 : 0 }), 'trick:180 spin'); ride('360 spin off a kicker', 22, (T, S) => ({ steer: !S.onGround && Math.abs(S.spin) < 5.1 ? 1 : 0 }), 'trick:360 spin', t.features.gap.a - 13, S => { const p = t.xz(S.s, 1); S.pos.x = p[0]; S.pos.z = p[1]; });
ride('late flip bails', 9, T => ({ ...jump(T), trick: Math.abs(T - .85) < .005 }), 'crash:mid-flip'); ride('under-rotated spin bails', 9, (T, S) => ({ ...jump(T), steer: S.airT > .5 ? 1 : 0 }), 'crash:under-rotated');
ride('manual', 9, T => ({ trickHeld: T < 1.5 }), 'trick:Manual'); ride('powerslide', 14, T => ({ slide: T < 1, steer: T < 1 ? .3 : 0 }), 'trick:Powerslide');
process.exit(fails);
