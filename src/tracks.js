// Course definitions. Each entry holds a layout ([length m, turn deg (+ = left), grade]),
// its set pieces, and a theme: light, air, ground tones, planting.
export const ALPINE = {
  id: 'alpine', name: 'Alpine mountain road', blurb: 'Six hairpins, a gorge bridge and a collapsed road', seed: 7, hw: 4,
  segs: [
    [150, 0, .075], [90, 38, .10], [60, 0, .11], [100, -72, .10], [70, 0, .115], [75, 62, .10], [50, 0, .12],
    [80, -48, .11], [95, 40, .10], [150, 0, .125],                       // forest esses into the first straight
    [70, -66, .10], [120, 0, .10], [54, 168, .065],                      // hairpin 1
    [165, 0, .105], [52, -170, .065],                                    // hairpin 2
    [90, 0, .11], [70, 16, .11], [52, 160, .065],                        // hairpin 3
    [110, 0, .10], [95, -110, .09], [220, 0, .13], [110, 34, .115],      // sweep onto the ridge straight (jump)
    [120, -44, .11], [60, 0, .10], [95, 52, .10], [90, 0, .085],         // down to the gorge
    [110, 0, .06], [60, 0, .09], [85, -64, .10], [90, 0, .115], [85, 60, .10],  // bridge, then out
    [140, 0, .13], [80, 70, .095], [120, 0, .11], [56, -165, .065],      // hairpin 4
    [130, 0, .11], [54, 158, .065], [125, 0, .11], [52, -160, .065],     // hairpins 5 and 6
    [90, 0, .11], [80, 60, .09], [180, 0, .13], [90, -36, .11], [100, 34, .11], [260, 0, .10],
    [120, 0, .03],
  ],
  layout: S => ({
    crests: [{ s: S(9) + 66, h: 1.5, w: 15 }, { s: S(20) + 44, h: 1.3, w: 15 }, { s: S(31) + 62, h: 1.7, w: 15 }, { s: S(41) + 70, h: 1.9, w: 16 }],
    bridge: { a: S(26) + 18, b: S(26) + 92, hw: 2.9, depth: 34 },
    // Collapsed road: a kicker launches you over it; a ledge on the right lets the careful pass.
    gap: { a: S(20) + 128, b: S(20) + 137, l0: -2.05, l1: 9, depth: 3.4 },
    ramps: [
      { s: S(20) + 116.5, len: 6.5, h: 1.15, l0: -1.0, l1: 3.3 }, { s: S(9) + 118, len: 5, h: .8, l0: -3.4, l1: -.8 }, { s: S(31) + 112, len: 5, h: .85, l0: .4, l1: 3 },
      { s: S(41) + 128, len: 6, h: 1.15, l0: -1.7, l1: 1.7 }, { s: S(44) + 90, len: 5.5, h: 1.0, l0: -2.6, l1: 0 } ],
  }),
  theme: { sun: [.62, .47, .5], sunCol: 0xffdfb6, sunI: 5.2, env: 1.3, fogCol: [.50, .62, .76], fog: .00034, airFloor: -455, airH: 170, cloud: .5, forest: 0, rail: 'steel',
    grassA: [.94, 1, .8], grassB: [1.28, 1.06, .74], rockA: [1.06, 1.08, 1.1], rockB: [1.2, 1.12, 1], snow: 1,
    bladeA: [.135, .19, .045], bladeB: [.38, .31, .12], altitude: 1640 },
};

export const COAST = {
  id: 'coast', name: 'Coastal cliff road', blurb: 'Sea cliffs, an arch bridge, a rock gallery', seed: 19, hw: 4, coast: true,
  segs: [
    [130, 0, .07], [110, -40, .08], [80, 0, .095], [120, 75, .085], [70, 0, .10], [110, -70, .085], [60, 0, .10], [120, 60, .09],  // in and out of the first coves
    [210, 0, .12], [100, -60, .09], [90, 50, .10], [70, 0, .10],                       // clifftop straight (jump)
    [120, 60, .085], [180, -130, .08],                                                 // the long sweep around the lighthouse
    [110, 0, .095], [110, 75, .085], [170, 0, .055], [70, -30, .10],                   // arch bridge over the inlet
    [220, 0, .12],                                                                     // landslide
    [90, -75, .09], [120, 0, .10], [54, 165, .065], [150, 0, .11], [54, -165, .065], [110, 0, .10], [95, 100, .085], // two hairpins down the bluff
    [240, 0, .12], [100, 45, .10], [130, -80, .09],                                    // rock gallery
    [160, 0, .12], [100, 50, .09], [90, -30, .09], [260, 0, .08], [120, 0, .03],       // last jump, then the village
  ],
  layout: S => ({
    crests: [{ s: S(8) + 66, h: 1.6, w: 15 }, { s: S(18) + 46, h: 1.2, w: 15 }, { s: S(26) + 192, h: 1.6, w: 15 }, { s: S(29) + 52, h: 1.6, w: 15 }],
    bridge: { a: S(16) + 28, b: S(16) + 138, hw: 3.0, depth: 62, arch: true },
    gap: { a: S(18) + 134, b: S(18) + 143, l0: -2.05, l1: 9, depth: 3.4 },
    gallery: { a: S(26) + 34, b: S(26) + 142 },
    ramps: [ { s: S(18) + 122.5, len: 6.5, h: 1.15, l0: -1.0, l1: 3.3 }, { s: S(8) + 128, len: 6, h: 1.1, l0: -1.6, l1: 1.6 }, { s: S(29) + 100, len: 5.5, h: 1.0, l0: .2, l1: 3 }, { s: S(32) + 70, len: 5, h: .85, l0: -3, l1: -.6 } ],
    lighthouse: { s: S(13) + 88, l: 34, r: 11, b: 62 },
    houses: [[S(32) + 12, -17], [S(32) + 40, 19], [S(32) + 48, -19], [S(32) + 82, -16], [S(32) + 90, 18], [S(32) + 118, -20], [S(32) + 134, 21], [S(32) + 152, -17], [S(32) + 186, -18], [S(32) + 190, 18], [S(32) + 222, -17], [S(32) + 232, 20], [S(31) + 30, -19], [S(30) + 40, -20]].map(([s, l]) => ({ s, l, r: 7.5 })),
  }),
  theme: { sun: [.58, .37, .73], sunCol: 0xffe3bf, sunI: 5.4, env: 1.25, fogCol: [.47, .655, .84], fog: .00017, airH: 130, cloud: .56, forest: -.34, rail: 'stone',
    grassA: [1.08, 1.0, .84], grassB: [1.62, 1.28, .98], rockA: [1.35, 1.2, .98], rockB: [1.55, 1.2, .82], snow: 0,
    bladeA: [.24, .23, .07], bladeB: [.55, .42, .19] },
};

export const JUNGLE = {
  id: 'jungle', name: 'Tropical jungle road', blurb: 'Linked curves, a cave behind a waterfall', seed: 29, hw: 4, jungle: true,
  segs: [
    [130, 0, .07], [100, 45, .09], [110, -80, .09], [110, 75, .09], [90, -45, .10], [80, 0, .105],       // into the trees
    [80, 70, .09], [90, -120, .08], [90, 100, .085], [70, -50, .10],                                     // tight esses
    [200, 0, .12],                                                                                       // temple gate, jump
    [110, -60, .09], [130, 100, .08], [90, -40, .095], [160, 0, .055],                                   // suspension bridge
    [80, -55, .10], [100, 85, .09], [80, -30, .10], [200, 0, .11],                                       // cave behind the falls
    [90, 60, .095], [56, -150, .065], [100, 0, .10], [58, 140, .065], [70, 0, .10], [90, -50, .09],      // two hairpins
    [215, 0, .12],                                                                                       // washout
    [80, 50, .095], [90, -95, .085], [90, 95, .085], [90, -90, .085], [80, 45, .095],                    // river esses
    [180, 0, .12], [100, -40, .09], [100, 40, .08], [200, 0, .08], [120, 0, .03],                        // last jump and out
  ],
  layout: S => ({
    crests: [{ s: S(10) + 74, h: 1.6, w: 15 }, { s: S(25) + 46, h: 1.2, w: 15 }, { s: S(18) + 178, h: 1.3, w: 14 }, { s: S(31) + 52, h: 1.7, w: 15 }],
    bridge: { a: S(14) + 30, b: S(14) + 130, hw: 2.9, depth: 0, susp: true },
    gap: { a: S(25) + 134, b: S(25) + 143, l0: -2.05, l1: 9, depth: 3.4 },
    gallery: { a: S(18) + 34, b: S(18) + 146 },
    ramps: [{ s: S(25) + 122.5, len: 6.5, h: 1.15, l0: -1.0, l1: 3.3 }, { s: S(10) + 132, len: 6, h: 1.1, l0: -1.6, l1: 1.6 }, { s: S(31) + 104, len: 6, h: 1.1, l0: -1.7, l1: 1.7 }, { s: S(34) + 60, len: 5, h: .85, l0: .4, l1: 3 }],
    gate: S(10) + 26, temple: { s: S(12) + 60, l: -44, r: 17, b: 26 },
    cascades: [S(3) + 60, S(16) + 45, S(28) + 40, S(32) + 60],
    falls: [[S(4) + 90, 95, 13], [S(8) + 30, 70, 8], [S(11) + 80, 130, 17], [S(16) + 90, 85, 10], [S(19) + 110, 120, 15], [S(26) + 10, 90, 11], [S(29) + 60, 75, 9], [S(33) + 90, 140, 19]],
  }),
  theme: { kind: 'jungle', soft: 1, sun: [.50, .56, .66], sunCol: 0xffe9c4, sunI: 5.6, env: 1.25, fogCol: [.56, .69, .70], fog: .00062, airFloor: -400, airH: 120, cloud: .47, forest: .42, rail: 'steel', wet: .13,
    hor: [.86, .90, .86, .72, 6.5], glow: [.5, 6, .1], rk: [.30, .52],
    grassA: [.62, .92, .50], grassB: [.92, 1.06, .52], rockA: [.70, .78, .72], rockB: [.98, .98, .88], snow: 0,
    bladeA: [.07, .17, .028], bladeB: [.17, .29, .055], altitude: 760 },
};
export const URBAN = {
  id: 'urban', name: 'Urban downhill', blurb: 'Steep streets, a tunnel, traffic and people', seed: 41, hw: 4.6, urban: true,
  segs: [
    [130, 0, .07], [60, 30, .09], [60, -30, .09], [150, 0, .12],                        // off the hilltop
    [58, -90, .065], [120, 0, .115], [58, 90, .065], [230, 0, .125],                    // round the block, first big jump
    [90, 45, .09], [90, -45, .09], [160, 0, .05],                                       // viaduct over the canal
    [58, 90, .07], [110, 0, .115], [58, -90, .07], [195, 0, .10],                       // tunnel
    [40, 62, .08], [18, 0, .08], [58, -124, .06], [30, 0, .08], [58, 124, .06], [30, 0, .08], [58, -124, .06], [18, 0, .08], [40, 62, .08], // the crooked block
    [215, 0, .12],                                                                      // roadworks
    [58, -90, .065], [130, 0, .115], [58, 90, .065], [250, 0, .125],                    // last hill, last jump
    [90, 35, .09], [90, -35, .08], [210, 0, .08], [120, 0, .03],                        // into downtown
  ],
  layout: S => ({
    crests: [{ s: S(3) + 58, h: 1.7, w: 14 }, { s: S(7) + 60, h: 1.7, w: 14 }, { s: S(24) + 46, h: 1.2, w: 15 }, { s: S(28) + 60, h: 1.9, w: 15 }],
    bridge: { a: S(10) + 28, b: S(10) + 132, hw: 3.0, depth: 15 },
    gap: { a: S(24) + 134, b: S(24) + 143, l0: -2.05, l1: 9.6, depth: 3 },
    gallery: { a: S(14) + 30, b: S(14) + 165 },
    ramps: [{ s: S(24) + 122.5, len: 6.5, h: 1.15, l0: -1.0, l1: 3.3 }, { s: S(7) + 140, len: 6, h: 1.1, l0: -1.7, l1: 1.7 }, { s: S(28) + 134, len: 6.5, h: 1.2, l0: -1.8, l1: 1.8 }, { s: S(5) + 56, len: 5, h: .8, l0: 1.2, l1: 3.8 }, { s: S(31) + 60, len: 5, h: .85, l0: -3.6, l1: -1 }],
    cross: [S(0) + 95, S(3) + 112, S(5) + 24, S(7) + 18, S(7) + 200, S(12) + 55, S(24) + 14, S(26) + 65, S(28) + 20, S(28) + 215, S(31) + 100],
  }),
  theme: { kind: 'urban', soft: 1, sun: [.52, .44, .60], sunCol: 0xffdcb0, sunI: 5.2, env: 1.2, fogCol: [.60, .67, .76], fog: .00042, airFloor: -430, airH: 160, cloud: .52, forest: 0, rail: 'steel', wet: -.16,
    hor: [.92, .85, .76, .58, 8], glow: [.5, 6, .12], rk: [.45, .7], grassA: [.72, .92, .55], grassB: [1, 1.04, .6], rockA: [1, 1, 1], rockB: [1, 1, 1], snow: 0, bladeA: [.10, .18, .04], bladeB: [.26, .3, .09], altitude: 330 },
};
export const DEFS = { urban: URBAN, alpine: ALPINE, coast: COAST, jungle: JUNGLE };
