import { ink, pixels } from "./pixels";

export const spots = [
  { x: 155, y: 86, left: true },
  { x: 238, y: 101, left: false },
  { x: 402, y: 86, left: true },
  { x: 485, y: 101, left: false },
];

// Shadow, base, highlight, glint, skin shadow, skin, jacket and collar.
const colors = [
  ["#493074", "#7841bb", "#995eed", "#cf95ff", "#d8846b", "#ffce9e", "#8054da", "#d9cafa"],
  ["#402637", "#723e34", "#ad5e3b", "#e19161", "#ab593e", "#e89a65", "#3978ce", "#accffa"],
  ["#9b355c", "#e75b7b", "#ff8c9e", "#ffbfbd", "#dc8167", "#ffd4a5", "#de5269", "#fff0d6"],
  ["#154954", "#197571", "#27aa92", "#72dfad", "#b3634c", "#f4b37d", "#379978", "#9ce4b9"],
  ["#392239", "#753c30", "#aa5730", "#e1844d", "#ce7655", "#f9ba83", "#6d60dd", "#ded5ff"],
];

export function person(index: number, blink = false, typing = false) {
  const { canvas, sprite, box, panel, oval } = pixels(32, 40);
  const [dark, hair, light, gleam, shade, skin, jacket, collar] = colors[index];
  const palette = { k: ink, d: dark, h: hair, l: light, g: gleam, s: shade, f: skin, w: "#fff5df" };
  // Hoodie and sleeves
  panel(4, 26, 24, 16, jacket, ink, 3);
  box(5, 28, 22, 3, collar);
  box(9, 31, 14, 8, jacket);
  box(9, 33, 1, 6, ink);
  box(22, 33, 1, 6, ink);
  panel(11, 25, 10, 7, shade);
  box(13, 32, 6, 1, collar);
  box(12, 33, 1, 4, collar);
  box(19, 33, 1, 4, collar);
  if (index === 0 || index === 2) {
    panel(2, 10, 28, 21, dark, ink, 3);
    box(3, 15, 3, 12, hair);
    box(26, 15, 3, 12, hair);
  }
  sprite(
    2,
    2,
    [
      ".........kkkkkkkkkk.........",
      "......kkkllllllhhhhkkk......",
      "....kklllllllllllhhhhhkk....",
      "...kllllggglllllllllhhhhk...",
      "..klllggglllllggllllllhhhk..",
      "..klllllllllllllllhlllhhhk..",
      ".klllllllhlllllllhhhhlhhhhk.",
      ".klllhlllhhhlllhhhhhhhhhhhk.",
      ".khhhhhhhhhhhlhhhhhhhhhhddk.",
      ".khhhhhhhdhhhhhhhdhhhhhhddk.",
      ".khhhhhhdssdhhhhdssdhhhhddk.",
      ".kdhhhhdfffsdhhdffffdhhhddk.",
      ".kdhhhdsfffffsdffffffdhhddk.",
      ".kddhdsfffffffffffffffdhddk.",
      "..kddffffffffffffffffffddk..",
      ".ksskffffffffffffffffffkssk.",
      ".kffkffffffffffffffffffkffk.",
      ".ksfkffffffffffffffffffkfsk.",
      "..kskffffffffffffffffffksk..",
      "...kkffffffffffffffffffkk...",
      "....ksffffffffffffffffsk....",
      ".....kssffffffffffffssk.....",
      "......kkssffffffffsskk......",
      "........kksssssssskk........",
      "..........kkkkkkkk..........",
    ],
    palette,
  );
  if (index === 0) {
    for (const x of [4, 27]) {
      oval(x, 6, 4, 4, ink);
      oval(x, 6, 3, 3, hair);
      box(x - 2, 4, 3, 1, gleam);
      box(x - 2, 9, 4, 2, "#ffc768");
    }
  }
  if (index === 1 || index === 4) {
    sprite(
      6,
      0,
      [
        "..k...kk.......kk...",
        "..kkk.klkkkkkkklk...",
        ".klllkkllgglllllk...",
        ".klllllgglllllllk...",
        "klllgglllllllllllk..",
      ],
      palette,
    );
    box(5, 14, 3, 4, dark);
    box(24, 14, 3, 4, dark);
  }
  if (index === 2) {
    box(6, 11, 18, 4, hair);
    box(8, 14, 15, 1, dark);
    box(16, 12, 1, 3, skin);
    box(6, 11, 5, 2, "#ffe489");
  }
  if (index === 3) {
    box(16, 13, 6, 2, hair);
    box(21, 14, 2, 2, dark);
    box(23, 11, 3, 1, gleam);
    box(23, 13, 3, 1, gleam);
  }
  for (const x of [10, 20]) {
    box(x, blink ? 20 : 17, 2, blink ? 1 : 4, "#352238");
    if (!blink) box(x, 17, 1, 1, "#fff6e7");
    box(x - 2, 21, 4, 1, "#f08674");
    if (index === 1 || index === 4) {
      box(x - 3, 16, 8, 1, ink);
      box(x - 3, 17, 1, 4, ink);
      box(x + 4, 17, 1, 4, ink);
      box(x - 2, 21, 6, 1, ink);
      box(14, 17, 4, 1, ink);
    }
  }
  box(15, 22, 2, 1, "#72354a");
  if (index === 0 || index === 3) {
    for (const x of [1, 26]) {
      panel(x, 14, 5, 8, "#4b496e");
      box(x + 1, 15, 2, 5, collar);
    }
  }
  for (const x of [5, 20]) panel(x, 35 + (typing ? (x === 5 ? 1 : -1) : 0), 7, 5, skin);
  return canvas;
}
