// The main character, drawn by the player who made this game, taken from their sprite sheet (native pixel size)
// and cleaned of scan noise. Facing right; each frame's last row is the feet.
// The old pale gun has been taken out of the frames: the gun is drawn on top
// (GUN at GUN_AT), redrawn from the player's own weapon sheet (its second gun).
// Keys: D body, d body shade, R cloak, r cloak fold, W pale pink (cape tip, tassel), P pink (lining, tassel).
// Gun keys (grey and white): K outline, N mid grey, B light grey, G grey, g dark grey, L white, M magenta light, Y white stripe, w white glint.

export const ORIGINAL = {D: "#391411", d: "#521f1d", R: "#702828", r: "#541a1e", W: "#f7d5d4", P: "#fcaeae",
  K: "#0a080c", N: "#55525c", B: "#aeacb4", G: "#807d86", g: "#3e3c44", L: "#f4f2f6", M: "#e2188c", Y: "#ffffff", w: "#fff6fc"};

export const FRAMES = {
  idle: [
    "....D..D......",
    "...dDDDDD.....",
    "...DDDdd......",
    "...DDDdd......",
    "P..DDDDD......",
    "P.RDDDDDR.....",
    ".RRRdDDdR.....",
    ".RRRRRRRRR....",
    ".RRDdRRRRRR...",
    ".RdDdDDDDDd...",
    ".RddddDDDDd...",
    ".RdDdDDDDddd..",
    ".RRDDDDDdd....",
    ".RRDDDDD......",
    ".RRD...D......",
    "...D...D......",
    "...d...d......",
  ],
  run: [
    "........dDDd.....",
    "......DDDDDd.....",
    "....PPDDDdd......",
    "......DDDdd......",
    ".....RDDDDD......",
    "....RRdDDDDR.....",
    "....RRRRddRRR....",
    "....RRRRRRRRR....",
    "..RRRRDdDDDDDd...",
    "RRRRRddddDDDDd...",
    "..RdddDdDDDDD....",
    "....RdDDDDDD.....",
    "......DDDDD......",
    "......dD..D......",
    ".....D....d......",
  ],
  shoot: [
    "......d.d.....",
    "......DDD.....",
    "....dDDDP.....",
    "..PPdDDDP.....",
    "....DDDDd.....",
    "..RdDDDDD.....",
    ".RRRdDDDDD....",
    ".RRdDDDDDDd...",
    "RRdddDDDDdd...",
    "RRRdDDDDDDdD..",
    "RRRdDDDDDD....",
    "RRRdDDDDDD....",
    "RR..DDDDDD....",
    "....D....D....",
    "....d....d....",
  ],
  cape: [
    "..........D..D......",
    ".........dDDDDD.....",
    ".........DDDdd......",
    ".........DDDdd......",
    "......P..DDDDD......",
    "RR....P.RDDDDDR.....",
    ".RRRRRRRRRdDDdR.....",
    "..RRRRRRRRRRRRRR....",
    "RRRrrrrRRRDdRRRRR...",
    ".RRRRRRRRDdDDDDDd...",
    "...RRrrrRDddDDDDd...",
    ".RRRRRRRRdDdDDDddd..",
    "...RPP.RPDDDDDdd....",
    ".........DDDDD......",
    "........DD...D......",
    "........d....d......",
  ],
  // The same jump a beat later: the cape's trailing edge flutters.
  capeFlap: [
    "..........D..D......",
    ".........dDDDDD.....",
    ".........DDDdd......",
    ".........DDDdd......",
    "......P..DDDDD......",
    ".R....P.RDDDDDR.....",
    "RRRRRRRRRRdDDdR.....",
    ".RRRRRRRRRRRRRRR....",
    "..RrrrrRRRDdRRRRR...",
    "RRRRRRRRRDdDDDDDd...",
    ".RRRRrrrRDddDDDDd...",
    "...RRRRRRdDdDDDddd..",
    ".PPR..RPPDDDDDdd....",
    ".........DDDDD......",
    "........DD...D......",
    "........d....d......",
  ],
  crouch: [
    "....D.dD...",
    "...DDDDd...",
    "PPdDDdd....",
    "P.DDDDD....",
    ".RDDDDD....",
    "RRRDDDDR...",
    "RRRRdddRR..",
    "RRRRRRRRR..",
    "RRDDDDDDRR.",
    "RdDDDDDDDR.",
    "RdDDDDDDDR.",
    "RdDDDdDDRR.",
    "RdddddDDd..",
    "RRDDDDD.dd.",
  ],
};

// The gun in hand: the second gun of the player's weapon sheet, redrawn at the character's scale.
export const GUN = [
  "..KKKKK..K.",
  ".KBLLGGGGGK",
  ".KNLKKKKKKK",
  "KGKKLLLLMK.",
  ".KKKBYK....",
  "...KKK.....",
];
// Where the gun's top-left sits in each frame (no gun while the cape flies).
export const GUN_AT = {idle: {x: 3, y: 8}, run: {x: 6, y: 7}, shoot: {x: 2, y: 5}, crouch: {x: 0, y: 8},
  cape: {x: 9, y: 8}, capeFlap: {x: 9, y: 8}};

// The double jump: curled up inside the cloak, spinning. Horns at the top, the
// lining's pink swirl across the middle, the gun's white barrel at the bottom.
export const BALL = [
  "....DD..D...",
  "..RRDDDDDR..",
  ".RRDDDddDRR.",
  ".RrDDDDDDrR.",
  "RRRRRRRRRRRR",
  "RrPPPPRRRrRR",
  "RRRRrPPPPRRR",
  "RRRRRRRRRRRr",
  ".RRrDDDDRRR.",
  ".RRKLLLLKRR.",
  "..RRRRRRrR..",
  "....RRRR....",
];


// The shot, from the same sheet: a magenta ring at the muzzle, a thin line with sparks,
// and a long magenta bolt with a white glint.
export const MUZZLE = [
  ".MMM.",
  "MMMMM",
  "MMMMM",
  "wMMMM",
  ".wwM.",
];
export const BOLT = [
  ".MMMMww.",
  "MMMMMMMM",
  ".MMMMMM.",
];
// The ring's top-left relative to the gun's top-left (centred on the muzzle).
export const MUZZLE_AT = {x: 10, y: -1};

// Lays the gun over a frame; returns rows wide enough for both.
export function withGun(rows, at, gun = GUN) {
  if (!at) return rows;
  const ox = Math.max(0, -at.x), w = Math.max(...rows.map(r => r.length + ox), at.x + ox + gun[0].length);
  const h = Math.max(rows.length, at.y + gun.length);
  const g = Array.from({length: h}, () => Array(w).fill("."));
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c !== ".") g[y][x + ox] = c; }));
  gun.forEach((r, y) => [...r].forEach((c, x) => { if (c !== ".") g[at.y + y][at.x + ox + x] = c; }));
  return g.map(r => r.join(""));
}
