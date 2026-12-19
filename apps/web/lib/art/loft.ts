import { type Brush, pixels, ink, random } from "./pixels";
import { windowView, plant, books, desk, vendingMachine } from "./room";
export const loftSpots = [
  { x: 114, y: 92, left: true },
  { x: 354, y: 83, left: false },
  { x: 96, y: 225, left: false },
  { x: 385, y: 216, left: true },
];
const ivory = "#fff2ce",
  oak = "#9c5154",
  teal = "#34777b",
  leaf = "#56bd80",
  gold = "#ffb552";
function planks(p: Brush, y: number, h: number, cool: boolean) {
  const { box } = p,
    rand = random(y * 51);
  const colors = cool
    ? ["#e7a481", "#e8a67d", "#efa979", "#ecad80"]
    : ["#f6bd8a", "#ffcd92", "#f6ba82", "#fcc88d"];
  for (let row = y; row < y + h; row += 11)
    for (let x = -rand(73); x < 480; x += 73) {
      box(x, row, 73, 11, cool ? "#b07069" : "#ce8365");
      box(x + 1, row, 72, 10, colors[rand(4)]);
      box(x + 1, row, 72, 1, "#ffebac99");
      for (let i = 0; i < 5; i++)
        box(x + 3 + rand(46), row + 2 + rand(8), 3 + rand(20), 1, rand(2) ? "#fff6d43d" : "#b94b5e27");
    }
}
function rug(p: Brush, x: number, y: number, w: number, h: number, col: string, trim: string) {
  const { box, panel, line } = p;
  for (let i = 4; i < w - 5; i += 4) box(x + i, y - 3, 2, h + 6, ivory);
  panel(x, y, w, h, col, trim, 4);
  for (const k of [3, 6]) {
    for (const a of [x + k, x + w - k - 1]) box(a, y + k, 1, h - 2 * k, trim);
    for (const b of [y + k, y + h - k - 1]) box(x + k, b, w - 2 * k, 1, trim);
  }
  for (let i = x + 11; i < x + w - 10; i += 9)
    for (const j of [y + 8, y + h - 12]) {
      line(i, j, i + 3, j + 3, trim);
      line(i + 3, j + 3, i + 6, j, trim);
    }
}
function lamp(p: Brush, x: number, y: number, on: boolean) {
  const { panel, box, oval } = p;
  box(x, 0, 2, y, ink);
  panel(x - 3, y - 1, 8, 5, oak);
  oval(x + 1, y + 11, 5, 5, "#fff3a6");
  for (let i = 0; i < 9; i++)
    box(x - 4 - i, y + 3 + i, 10 + i * 2, 1, i === 8 ? ink : i < 3 ? "#6c517f" : "#59406c");
  box(x - 10, y + 10, 22, 2, gold);
  if (on) for (let r = 36; r > 0; r -= 3) oval(x, y + 15, r, r, "#ffbc5712");
}
function shelf(p: Brush, x: number) {
  const { box, panel } = p;
  panel(x, -3, 41, 96, "#6a4058", ink, 2);
  box(x + 2, 0, 3, 92, "#ce795e");
  for (const y of [18, 40, 62, 84]) {
    books(p, x + 7, y, 5);
    panel(x + 1, y, 39, 5, "#ee9f65", oak);
    box(x + 2, y + 1, 37, 1, ivory);
  }
  plant(p, x + 24, 41, 1.2, "#ffc46d");
  panel(x + 7, 72, 25, 12, "#a48add");
  box(x + 14, 76, 10, 2, ivory);
}
function sofa(p: Brush) {
  const { box, oval, panel } = p;
  oval(240, 139, 57, 9, "#60387561");
  for (const x of [195, 279]) panel(x, 123, 6, 18, oak);
  panel(188, 89, 104, 47, "#7150aa", ink, 4);
  for (let i = 0; i < 3; i++) {
    const x = 194 + i * 31;
    panel(x, 90, 31, 29, "#a28ce7", "#634d96", 3);
    box(x + 3, 92, 25, 2, "#daceff");
    box(x + 14, 103, 3, 3, "#7853ae");
    panel(x, 117, 31, 15, "#b7a0ff", "#7253a7", 2);
    box(x + 2, 118, 27, 2, "#e3d9ff");
  }
  for (const x of [188, 281]) panel(x, 108, 11, 27, "#8c6dd5", ink, 3);
  for (const x of [203, 259]) {
    panel(x, 105, 17, 17, x === 203 ? "#ff9877" : ivory, "#714465", 3);
    box(x + 3, 108, 11, 2, "#fffac750");
    box(x + 4, 117, 9, 2, "#c26b7766");
  }
}
function meeting(p: Brush) {
  const { oval, box, panel } = p;
  oval(240, 274, 68, 39, "#9b4f6270");
  oval(240, 270, 67, 38, "#494b82");
  oval(240, 270, 65, 37, "#7064ba");
  for (const i of [0, 1]) {
    oval(240, 270, 62 - i * 2, 34 - i * 2, i ? "#9888e8" : "#ffdcbe");
  }
  for (const dy of [-1, 1]) {
    for (const x of [211, 269]) {
      const y = 254 + dy * 25;
      panel(x - 7, y + 7, 14, 17, "#985462");
      panel(x - 12, y, 24, 18, "#4d968f", ink, 4);
      panel(x - 12, y - 3, 24, 16, "#86d7b7", teal, 4);
      box(x - 8, y, 16, 2, "#c3ffd7");
    }
  }
  panel(213, 251, 54, 27, oak);
  oval(240, 253, 55, 24, ink);
  oval(240, 252, 54, 23, oak);
  oval(240, 249, 54, 23, ink);
  oval(240, 249, 53, 22, "#ffbc70");
  oval(240, 248, 52, 21, "#ffe3a3");
  oval(240, 249, 51, 20, "#ffce85");
  for (const x of [203, 254]) {
    panel(x, 244, 18, 13, ivory, oak);
    for (let k = 0; k < 3; k++) box(x + 3, 247 + k * 3, 11 - k, 1, "#ba98b2");
    panel(x + 14, 247, 3, 11, "#795fca");
  }
  plant(p, 238, 249, 1, "#9469df");
}
function tree(p: Brush, x: number, y: number) {
  const { box, oval, panel } = p;
  oval(x, y, 20, 5, "#75485e55");
  panel(x - 11, y - 16, 23, 17, "#e18a66", ink, 3);
  panel(x - 13, y - 19, 27, 6, ivory, oak);
  box(x - 5, y - 11, 3, 8, "#ffbc83");
  panel(x - 3, y - 48, 7, 31, "#bb7057", ink);
  for (const [a, b, r] of [
    [-9, 33, 11],
    [9, 33, 10],
    [0, 46, 13],
    [-2, 36, 9],
  ]) {
    oval(x + a, y - b, r, r, ink);
    oval(x + a, y - b, r - 1, r - 1, "#26846b");
    oval(x + a - 1, y - b - 3, r - 3, r - 4, leaf);
    box(x + a - 4, y - b - 6, 5, 2, "#abdf72");
  }
}
function neon(p: Brush, night: boolean) {
  const { box, panel } = p;
  panel(196, 10, 88, 42, "#7762ae", ink, 4);
  panel(198, 12, 84, 37, "#39375e", "#bda4ff", 3);
  for (let i = 2; i >= 0; i--) {
    const y = 17 + i * 7;
    for (let j = -16; j <= 16; j++) {
      const off = Math.floor(Math.abs(j) * 0.46);
      box(240 + j, y + off, 1, 16 - off * 2, ["#e6d5ff", "#a181ff", "#694beb"][i]);
    }
  }
  for (const dx of [-29, 29]) {
    box(240 + dx, 27, 1, 7, ivory);
    box(238 + dx, 30, 5, 1, ivory);
  }
  if (night) for (let r = 8; r < 47; r += 5) p.oval(240, 30, r, Math.floor(r / 2), "#b874fa12");
}

function tiers(p: Brush) {
  const { box, panel, line } = p;
  // Open staircase with timber balustrades and planter boxes.
  for (const x of [0, 278]) {
    panel(x, 171, 202, 30, "#875363", ink);
    box(x, 174, 202, 14, "#b36c64");
    for (let a = x; a < x + 200; a += 17) box(a, 174, 2, 15, oak);
    box(x, 177, 200, 3, "#84465f66");
    box(x, 191, 202, 3, "#ee935d");
    box(x, 201, 201, 4, "#7753674a");
    panel(x, 166, 202, 10, "#f8ae74", oak);
    box(x, 167, 200, 2, ivory);
    for (let a = x + 7; a < x + 202; a += 24) panel(a, 151, 5, 17, "#c47d5f");
    panel(x, 148, 202, 6, "#faa56e", ink);
    box(x, 149, 200, 1, ivory);
  }
  for (let i = 0; i < 7; i++) {
    const x = 198 - i * 3,
      y = 165 + i * 7,
      w = 84 + i * 6;
    panel(x, y, w, 9, "#af5b54", oak);
    box(x + 1, y + 1, w - 2, 4, "#ed9f6d");
    box(x + 2, y + 1, w - 4, 1, "#ffe5b7");
    box(x + 17, y, w - 34, 6, "#8f577d");
    box(x + 17, y, w - 34, 3, "#da7684");
    for (const xx of [x + 20, x + w - 22]) box(xx, y, 2, 6, "#ffce91");
  }
  for (const side of [-1, 1]) {
    const x = 240 + side * 42;
    for (const j of [0, 9, 18]) panel(x + side * j - 2, 149 + j * 2.35, 6, 23, "#ca784f");
    line(x, 148, x + 18 * side, 190, ink, 5);
    line(x + 1, 148, x + 18 * side + 1, 190, "#ffc476", 3);
    for (const shift of [0, 18]) panel(x + side * shift - 3, 145 + shift * 2.35, 11, 9, gold, ink, 2);
  }
}
export function loft(night: boolean) {
  const p = pixels(480, 344);
  const { box, panel, oval, line, ctx } = p;
  box(0, 0, 480, 83, "#d3bfed");
  for (let x = 0; x < 480; x += 13) {
    box(x, 0, 1, 80, "#b6a0d8");
    box(x + 1, 0, 1, 80, "#e9d2ee");
  }
  box(0, 68, 480, 10, "#846193");
  box(0, 69, 480, 3, ivory);
  planks(p, 78, 99, false);
  planks(p, 177, 167, true);
  for (const x of [59, 304]) {
    ctx.save();
    const windowX = x === 59 ? 262 : x;
    ctx.translate(x - windowX, 0);
    windowView(p, windowX, night);
    ctx.restore();
    for (let y = 78; y < 169; y++) {
      const dx = Math.floor((y - 78) * 0.54);
      for (const j of [0, 38, 76]) box(x + j - dx, y, 33, 1, "#fffac843");
    }
  }
  shelf(p, 1);
  shelf(p, 438);
  // Overhead flowers and fairy lights.
  const rand = random(987);
  for (let x = 0; x < 480; x += 5) {
    const y = rand(9);
    box(x, 0, 7, y + 2, "#225064");
    box(x, 0, 6, y, teal);
    if (rand(3) === 0) box(x + 1, y, 3, 3, leaf);
    if (rand(6) === 1) box(x, y - 2, 4, 3, "#ff9887");
  }
  for (const x of [43, 49, 176, 182, 297, 305, 425, 432]) {
    const n = rand(25) + 21;
    line(x, 0, x, n, teal);
    for (let i = 5; i < n; i += 4) {
      const a = x + (i % 8 === 1 ? -5 : 0);
      panel(a, i, 6, 6, leaf, teal, 2);
      box(a + 2, i, 3, 2, "#b4e37b");
    }
  }
  for (const x of [59, 304])
    for (let i = 0, prev = 6; i < 12; i++) {
      const y = Math.round(6 + Math.sin((Math.PI * (i + 1)) / 12) * 10);
      line(x + i * 10, prev, x + (i + 1) * 10, y, ink);
      prev = y;
      box(x + i * 10, y, 3, 4, gold);
      box(x + i * 10, y + 2, 2, 2, ivory);
    }
  neon(p, false);
  shelfPlants(p);
  rug(p, 184, 127, 112, 31, "#d66a71", "#ffd79b");
  sofa(p);
  tiers(p);
  for (const [x, y] of [
    [3, 167],
    [469, 168],
    [146, 208],
    [329, 208],
  ])
    plant(p, x, y, 1.55, "#ffe3bb");
  rug(p, 26, 266, 153, 55, "#4a9d99", "#fce4b5");
  rug(p, 300, 260, 153, 55, "#d07076", "#ffdc9a");
  meeting(p);
  ctx.save();
  ctx.translate(-566, 163);
  vendingMachine(p);
  ctx.restore();
  tree(p, 452, 253);
  tree(p, 28, 154);
  for (const spot of loftSpots) desk(p, spot, rand);
  for (const x of [164, 314]) plant(p, x, 310, 1.55, "#fbe2c4");
  for (const x of [0, 475]) tree(p, x, 342);
  // Small personal touches at each end of the mezzanine.
  for (const [x, y] of [
    [162, 133],
    [299, 126],
    [63, 266],
    [410, 258],
  ]) {
    const cover = x < 200 ? "#9d7add" : "#65c9c5";
    panel(x, y, 15, 10, cover, ink);
    box(x + 1, y + 7, 13, 2, ivory);
    box(x + 3, y + 1, 2, 6, "#685994");
    box(x + 8, y + 3, 4, 1, ivory);
  }
  // Foreground balcony
  box(0, 334, 480, 10, "#623d5c");
  for (let x = 0; x < 480; x += 18) panel(x, 316, 5, 27, "#b16a66");
  panel(0, 311, 480, 8, "#ffaa70");
  box(0, 312, 480, 2, ivory);
  for (let i = 0; i < 480; i += 5) {
    const y = 329 + rand(8);
    oval(i, y + 6, 7, 8, "#256069");
    oval(i, y + 2, 6, 6, "#429378");
    box(i - 3, y - 3, 4, 3, leaf);
    if (rand(3) === 0) {
      oval(i, y + 1, 3, 3, rand(2) ? "#ff957c" : "#f899bf");
      box(i - 1, y, 2, 2, ivory);
    }
  }
  if (night) {
    box(0, 0, 480, 344, "#21185970");
    for (const x of [59, 304])
      for (let i = 0; i < 12; i++) {
        const y = Math.round(7 + Math.sin((Math.PI * i) / 12) * 10);
        oval(x + i * 10 + 1, y + 1, 6, 6, "#ffd96342");
        box(x + i * 10, y, 3, 3, "#fff3a4");
      }
    for (let r = 40; r > 0; r -= 4) oval(240, 124, r, Math.round(0.75 * r), "#ffb37e0e");
    for (const s of loftSpots)
      for (let r = 31; r > 0; r -= 3)
        oval(s.x + (s.left ? -30 : 30), s.y + 25, r, Math.round(0.67 * r), "#8279ff1a");

    for (const s of loftSpots)
      for (let r = 55; r > 0; r -= 5) oval(s.x, s.y + 26, r, Math.round(0.73 * r), "#ffc1780e");
    for (let r = 60; r > 0; r -= 6) oval(240, 250, r, Math.round(0.6 * r), "#ffbe7a13");
    box(8, 207, 40, 40, "#ffac795a");
    neon(p, true);
  }
  for (const x of [23, 191, 289, 457]) lamp(p, x, x === 23 || x === 457 ? 23 : 38, night);
  return p.canvas;
}
function shelfPlants(p: Brush) {
  p.panel(201, 65, 78, 6, "#f3a274", oak);
  books(p, 217, 65, 4);
  plant(p, 262, 65, 1, "#f7d892");
  for (const x of [63, 160, 315, 408]) plant(p, x, 64, 1.05, x % 2 ? ivory : "#ff926f");
}
