import { type Brush, ink, pixels, random } from "./pixels";
import { spots } from "./people";

const wood = "#934f50";
const trim = "#745379";
const brass = "#ffbe6d";
const paper = "#fff7dc";

export function windowView(p: Brush, x: number, night: boolean) {
  const { box, panel, oval, line } = p;
  const rand = random(x);
  box(x + 2, -2, 116, 67, "#ac93bd");
  panel(x, -4, 116, 66, "#fdf6e8", trim);
  panel(x + 3, -5, 110, 63, "#79bfff", trim);
  for (let y = 0; y < 55; y++) box(x + 4, y, 108, 1, "rgba(218,248,255," + y / 58 + ")");
  if (night) {
    for (let y = 0; y < 57; y++) box(x + 4, y, 108, 1, `rgb(${38 + y * 2},${38 + y},${100 + y * 2})`);
    for (let i = 0; i < 29; i++) box(x + 5 + rand(105), rand(36), 1, 1, "#ffe6cf");
    if (x === 262) {
      oval(x + 58, 15, 8, 8, "#fff0c1");
      oval(x + 54, 12, 7, 7, "#473786");
    }
  } else
    for (const [cx, cy] of [
      [20, 19],
      [75, 13],
      [87, 26],
    ]) {
      const y = cy + rand(6);
      for (let i = 0; i < 4; i++) oval(x + cx - 7 + i * 6, y - rand(4), 5 + rand(5), 3 + rand(4), "#fffdf5");
      box(x + cx - 15, y, 34, 3, "#fffdf5");
      box(x + cx - 18, y + 3, 37, 2, "#dffaff");
    }
  for (let j = 0; j < 2; j++) {
    for (let dx = 4; dx < 111; ) {
      const w = Math.min(112 - dx, 6 + rand(11));
      const y = 24 + j * 11 + rand(17);
      const color = night ? (j ? "#373164" : "#48438a") : j ? "#879ace" : "#a1c0ee";
      if (rand(3) === 1) box(x + dx + 2, y - 4, 2, 5, color);
      box(x + dx, y, w, 57 - y, color);
      box(x + dx, y + 1, 2, 56 - y, night ? "#6761a7" : j ? "#99b8e7" : "#b9dbfd");
      for (let oy = y + 3; oy < 55; oy += 5) {
        for (let ox = 3; ox < w - 2; ox += 4)
          box(
            x + dx + ox,
            oy,
            2,
            2,
            night ? (rand(3) ? "#786bcc" : "#ffcf76") : rand(4) ? "#c7e8ff" : "#fff1c6",
          );
      }
      dx += w;
    }
  }
  for (const dx of [5, 52, 65]) {
    for (let i = 0; i < (dx === 52 ? 5 : 11); i++) line(x + dx + i, 56, x + dx + i + 32, 0, "#ffffff46");
  }
  for (const dx of [37, 76]) {
    box(x + dx, 0, 4, 58, trim);
    box(x + dx + 1, 0, 2, 58, "#fffaef");
  }
  panel(x - 3, 58, 122, 6, "#fff7df", trim);
  box(x - 2, 62, 120, 2, "#d6b6c9");
  box(x, 65, 116, 2, "#aa8cb5");
  box(x + 1, 0, 114, 3, "#a194cc77");
  for (const side of [0, 1]) {
    for (let i = 0; i < 3; i++) {
      const w = 15 - i * 4;
      const left = side ? x + 116 - w : x;
      box(left, 0, w, 10 + i * 6, "#7062a4");
      box(left + 1, 0, w - 2, 9 + i * 6, "#ae93df");
      box(left + 1, 0, 2, 9 + i * 6, "#d0b6fa");
    }
  }
}

export function plant(p: Brush, x: number, y: number, size = 1, pot = "#ff9062") {
  const { canvas, ctx, box, oval, line, panel } = pixels(25, 26);
  ctx.translate(12, 26);
  oval(0, -1, 7, 1, "#60366044");
  panel(-5, -9, 11, 9, pot);
  box(-4, -3, 9, 2, "#894d6266");
  box(-3, -7, 2, 4, "#fff6d995");
  panel(-6, -10, 13, 4, pot);
  box(-5, -9, 10, 1, "#ffebc9");
  for (const [dx, dy] of [
    [-3, -25],
    [4, -23],
    [-8, -20],
    [8, -17],
    [0, -18],
    [-6, -14],
    [5, -12],
  ]) {
    line(0, -10, dx, dy, "#21595a", 2);
    const sign = dx > 0 ? 1 : -1;
    for (let i = 0; i < 6; i++) {
      const h = [2, 4, 5, 5, 5, 3][i];
      const left = dx + (i - 2) * sign;
      const top = dy + Math.floor(Math.abs(2 - i) / 2);
      box(left, top, 1, h, "#194857");
      box(left, top + 1, 1, h - 2, i < 3 ? "#3eaf78" : "#27906c");
      if (i > 1 && i < 5) box(left, top + 1, 1, 1, "#98db73");
    }
  }
  const width = Math.round(canvas.width * size);
  const height = Math.round(canvas.height * size);
  p.ctx.drawImage(canvas, x - Math.floor(width / 2), y - height, width, height);
}

export function books(p: Brush, x: number, y: number, n: number) {
  const rand = random(x * 39 + y);
  for (let i = 0; i < n; i++) {
    const h = 8 + rand(7);
    const w = 3 + rand(4);
    const c = ["#ee7861", "#74c4a4", "#ffbb5f", "#8498e8", "#ffe0a8", "#9981b9"][rand(6)];
    p.box(x, y - h, w, h, ink);
    p.box(x + 1, y - h + 1, w - 1, h - 1, c);
    p.box(x + 1, y - h + 3, w - 1, 1, paper);
    x += w;
  }
}

function lounge(p: Brush) {
  const { panel, box, oval } = p;
  panel(4, 6, 61, 88, "#aa645a");
  box(6, 7, 57, 85, "#e58d64");
  box(8, 9, 53, 81, "#6c4355");
  for (const y of [27, 47, 67, 87]) {
    panel(6, y, 57, 4, "#f6af72");
    box(9, y - 16, 52, 2, "#52334d");
  }
  books(p, 11, 27, 6);
  books(p, 30, 47, 6);
  books(p, 10, 67, 5);
  panel(42, 16, 16, 11, "#eccf96");
  box(47, 19, 6, 2, wood);
  panel(39, 55, 20, 12, "#a291db");
  box(45, 59, 7, 2, paper);
  plant(p, 19, 47, 0.7, "#9f85ed");
  plant(p, 76, 106, 2, "#f8dfb6");
  // Sofa and throw pillows
  oval(39, 135, 41, 6, "#79456450");
  for (const x of [3, 69]) panel(x, 125, 6, 11, wood);
  panel(-4, 82, 81, 49, "#6150a5", ink, 4);
  for (const x of [1, 37]) {
    panel(x, 83, 36, 27, "#9382e6", "#554882", 3);
    box(x + 3, 84, 30, 2, "#c5b4ff");
    box(x + 3, 106, 30, 3, "#7764c4");
    box(x + 17, 96, 2, 2, "#695aaf");
    panel(x, 110, 36, 14, "#ae97f8", "#554882", 2);
    box(x + 1, 119, 34, 4, "#816cce");
    box(x + 2, 111, 32, 1, "#d7c6ff");
  }
  for (const x of [10, 48]) {
    panel(x, 97, 16, 16, x === 10 ? "#ff986d" : "#ffe8ce", "#764964", 3);
    box(x + 3, 98, 10, 2, "#fff4dc80");
    box(x + 2, 109, 12, 3, "#c3696e77");
    box(x + 7, 104, 2, 2, "#e99778");
  }
  for (const x of [-4, 70]) {
    panel(x, 101, 11, 29, "#8e76d5", ink, 2);
    box(x + 1, 103, 9, 3, "#cebbff");
    box(x + 1, 117, 9, 12, "#6f57b5");
  }
  panel(17, 148, 48, 14, "#b87155");
  panel(13, 137, 56, 19, "#efab72", wood, 3);
  box(16, 139, 50, 2, "#ffd897");
  panel(39, 142, 17, 10, "#d9746f");
  box(40, 143, 15, 2, paper);
  plant(p, 27, 149, 0.7);
}

export function vendingMachine(p: Brush) {
  const { box, panel, oval } = p;
  oval(597, 114, 31, 5, "#6e44604d");
  panel(568, 38, 58, 76, "#b13f59", ink, 3);
  panel(568, 36, 54, 76, "#ee645c", ink, 3);
  box(570, 38, 50, 2, "#ffae77");
  panel(573, 42, 44, 44, "#554863");
  for (const y of [46, 59, 72]) {
    box(575, y - 2, 40, 11, "#a0e3ec");
    for (let i = 0; i < 6; i++) {
      const x = 577 + i * 6;
      const c = ["#eb655c", "#fba45b", "#f0edf5", "#6387d6", "#63b195"][(i + y) % 5];
      box(x, y, 5, 9, "#514765");
      box(x + 1, y + 1, 3, 7, c);
      box(x + 1, y + 3, 3, 2, paper);
      box(x, y + 10, 4, 1, "#ffbe7d");
    }
  }
  panel(606, 88, 10, 8, "#473958");
  box(608, 90, 6, 2, "#93eeba");
  panel(576, 96, 27, 10, "#833754");
  box(578, 98, 23, 3, ink);
  plant(p, 566, 134, 2, "#fff1cc");
  plant(p, 625, 163, 2.6, "#e09064");
  plant(p, 598, 167, 1.2, "#749db7");
}

function wallDecor(p: Brush) {
  const { box, panel, oval, line } = p;
  // Mountain print
  panel(211, 13, 41, 36, wood);
  box(213, 15, 37, 32, paper);
  box(216, 18, 31, 26, "#ffb590");
  oval(236, 26, 5, 5, "#fff296");
  for (let i = 0; i < 31; i++) {
    const h = Math.max(0, 15 - Math.abs(i - 10));
    box(216 + i, 44 - h, 1, h, "#9363a9");
    const front = Math.max(0, 11 - Math.abs(i - 21));
    box(216 + i, 44 - front, 1, front, "#5d4b92");
  }
  panel(391, 36, 55, 5, "#efaa75");
  books(p, 395, 36, 5);
  plant(p, 432, 36, 1, "#f7dca3");
  for (const x of [393, 438]) box(x, 41, 3, 5, trim);
  for (const [x, y, c] of [
    [392, 53, "#ffe286"],
    [403, 55, "#ff9f96"],
    [399, 65, "#faf2cc"],
  ] as const) {
    box(x, y, 8, 8, c);
    box(x + 2, y - 1, 4, 2, "#9484b0");
  }
  oval(594, 15, 14, 14, ink);
  oval(594, 15, 13, 13, "#ad6976");
  oval(594, 15, 11, 11, paper);
  for (let i = 0; i < 12; i++)
    box(594 + 9 * Math.sin((i * Math.PI) / 6), 15 + 9 * Math.cos((i * Math.PI) / 6), 1, 1, ink);
  line(594, 15, 589, 12, ink, 2);
  line(594, 15, 598, 9, ink);
  plant(p, 102, 61, 0.85);
  plant(p, 367, 61, 0.8, "#8296e1");
  plant(p, 538, 61, 1, "#faf4e2");
}

export function desk(p: Brush, spot: (typeof spots)[number], rand: ReturnType<typeof random>) {
  const { oval, panel, box, line } = p;
  const x = spot.x + (spot.left ? -15 : 15);
  const y = spot.y + 22;
  oval(x, y + 45, 49, 8, "#773c6340");
  // Chair back
  panel(spot.x - 20, y - 13, 40, 43, "#514971", ink, 4);
  box(spot.x - 17, y - 12, 34, 2, "#9189b6");
  for (const dx of [-18, 15]) box(spot.x + dx, y - 8, 4, 26, "#716891");
  // Desk legs and drawers
  for (const dx of [-45, 40]) {
    panel(x + dx, y + 27, 6, 25, "#90525a");
    box(x + dx + 1, y + 32, 2, 17, "#d98961");
  }
  const drawers = x + (spot.left ? -44 : 23);
  panel(drawers, y + 28, 23, 22, "#914a55");
  for (const h of [30, 39]) {
    panel(drawers + 1, y + h, 21, 9, "#dd8960", wood);
    box(drawers + 8, y + h + 2, 7, 2, ink);
  }
  panel(x - 49, y + 8, 98, 24, "#bc6951", ink, 2);
  box(x - 48, y + 9, 96, 18, "#f6ac73");
  box(x - 48, y + 9, 96, 1, "#ffe6b9");
  box(x - 48, y + 26, 96, 2, "#ffcd8c");
  for (let i = 0; i < 9; i++) box(x - 44 + rand(67), y + 11 + rand(14), rand(18) + 3, 1, "#da805756");
  line(x - 47, y + 28, x + 47, y + 28, wood);
  plant(p, x + (spot.left ? -40 : 40), y + 20, 0.82, "#fdf6e3");
  const cup = spot.x + (spot.left ? 23 : -24);
  panel(cup + 5, y + 15, 5, 5, brass);
  panel(cup, y + 13, 7, 9, paper);
  box(cup + 1, y + 14, 5, 2, wood);
  box(cup + 1, y + 19, 5, 2, "#a6a6d3");
  panel(spot.x - 14, y + 17, 27, 7, "#a9acd4");
  for (let k = 0; k < 8; k++) box(spot.x - 12 + k * 3, y + 18, 2, 2, paper);
  box(spot.x - 6, y + 21, 11, 1, paper);
  // Monitor with live screen
  const monitor = spot.x + (spot.left ? -30 : 30);
  panel(monitor - 10, y + 18, 21, 4, "#605b7d");
  panel(monitor - 3, y + 9, 7, 11, "#6d6a8a");
  panel(monitor - 17, y - 9, 35, 25, "#534f71", ink, 2);
  box(monitor - 16, y - 8, 33, 1, "#9592b2");
  box(monitor - 15, y - 6, 31, 18, "#292844");
  box(monitor - 1, y + 13, 3, 1, "#96ffc2");
}

export function room(night: boolean) {
  const p = pixels(640, 196);
  const { box, panel, oval, line } = p;
  const rand = random(289);
  box(0, 0, 640, 90, "#dac9ec");
  for (let x = 0; x < 640; x += 16) {
    box(x, 0, 1, 85, "#cdbbe2");
    box(x + 1, 0, 1, 85, "#e8dcf1");
  }
  box(0, 77, 640, 9, trim);
  box(0, 78, 640, 3, "#fff0df");
  box(0, 81, 640, 3, "#bc92aa");
  for (let y = 86; y < 196; y += 10) {
    for (let x = -rand(75); x < 640; x += 74) {
      box(x, y, 74, 10, "#d28c75");
      box(x + 1, y, 73, 9, ["#f8bd88", "#fac790", "#ffc996", "#f7b886"][rand(4)]);
      box(x + 1, y, 73, 1, "#ffdcac");
      for (let i = 0; i < 5; i++)
        box(x + 3 + rand(50), y + 2 + rand(7), rand(18) + 2, 1, rand(2) ? "#ffffff40" : "#d686633b");
    }
  }
  box(0, 86, 640, 4, "#ad637555");
  for (const x of [82, 262, 442]) {
    windowView(p, x, night);
    for (let y = 87; y < 196; y++) {
      const offset = Math.floor((y - 87) * 0.72);
      for (const dx of [0, 39, 78]) box(x + dx - offset, y, 34, 1, "#fffacb47");
    }
  }
  // Woven rug and tasseled border in the lounge.
  for (let i = 0; i < 18; i++) box(i * 5, 130, 3, 53, "#f7d6b3");
  panel(-5, 131, 94, 50, "#be7183", "#9c6377", 3);
  for (const y of [133, 135, 176, 178]) box(0, y, 86, 1, "#ffd6aa");
  for (let x = 0; x < 90; x += 10) {
    line(x, 165, x + 4, 160, "#ec9c8e");
    line(x + 4, 160, x + 9, 165, "#ec9c8e");
  }
  wallDecor(p);
  lounge(p);
  vendingMachine(p);
  plant(p, 320, 115, 2.25, "#f9e9bc");
  for (const spot of spots) desk(p, spot, rand);
  // Trailing vines near the window frames.
  for (const x of [69, 76, 201, 378, 384, 554, 560]) {
    const length = 12 + rand(26);
    line(x, 0, x, length, "#276466");
    for (let y = 0; y < length; y += 4) {
      const dx = y % 8 === 0 ? -3 : 0;
      box(x + dx, y, 4, 3, "#215565");
      box(x + dx + 1, y + 1, 2, 3, "#29946f");
      box(x + dx + 1, y, 2, 1, "#86d582");
    }
  }
  if (night) {
    box(0, 0, 640, 196, "#22185f78");
    for (const cx of [41, 156, 320, 490, 595]) {
      for (let radius = 48; radius > 0; radius -= 6)
        oval(cx, 118, radius, Math.floor(radius * 0.85), "#ff956010");
    }
  }
  for (const start of [83, 263, 443]) {
    let last = 0;
    for (let n = 0; n <= 10; n++) {
      const y = Math.round(10 * Math.sin((n * Math.PI) / 10));
      const x = start + n * 11;
      if (n > 0) line(x - 11, last, x, y, ink);
      last = y;
      if (night) oval(x, y + 3, 6, 6, "#ffc6573d");
      box(x - 1, y + 1, 3, 4, "#734651");
      box(x - 1, y + 2, 3, 2, night ? "#ffcf72" : "#ffd791");
      box(x, y + 3, 1, 2, "#fff9da");
    }
  }
  if (night) {
    for (const spot of spots) {
      const cx = spot.x + (spot.left ? -30 : 30);
      for (let radius = 30; radius >= 6; radius -= 4)
        oval(cx, spot.y + 25, radius, Math.floor(radius * 0.65), "#957bff15");
    }
    box(575, 44, 40, 40, "#ffad7977");
  }
  return p.canvas;
}

export function display(active: boolean, frame: number) {
  const { canvas, box } = pixels(29, 16);
  const rand = random(192);
  box(0, 0, 29, 16, active ? "#363063" : "#393763");
  box(0, 0, 29, 2, "#7775b1");
  for (let i = 0; i < 3; i++) box(1 + i * 2, 0, 1, 1, [brass, "#e6a2b4", "#a6ffdb"][i]);
  box(1, 3, 3, 12, "#605b92");
  for (let i = 0; i < 6; i++) {
    const y = ((i + frame) % 6) * 2 + 4;
    const w = 4 + rand(6);
    const indent = 6 + rand(4);
    box(indent, y, w, 1, ["#67e2cd", "#ff9d92", "#ac91ec"][i % 3]);
    box(indent + w + 1, y, rand(7) + 2, 1, "#a6c8ff");
  }
  return canvas;
}

export function cat(awake: boolean) {
  const { canvas, oval, box, sprite } = pixels(38, 22);
  oval(19, 19, 18, 2, "#a5575a50");
  oval(22, 13, 12, 6, ink);
  oval(22, 13, 11, 5, paper);
  oval(23, 11, 7, 3, "#ef9750");
  for (let i = 0; i < 3; i++) box(19 + i * 4, 9, 2, 3, wood);
  sprite(
    1,
    awake ? 4 : 6,
    [
      "..kk........kk..",
      "..kakk....kkak..",
      "..kppakkkkappk..",
      "..kaaaafffaaak..",
      ".kaaaafffffaafk.",
      ".kaaffffffffffk.",
      "kafffffffffffffk",
      "kfffkkffffkkfffk",
      "kffffffppffffffk",
      ".kffffffffffffk.",
      "..kkffffffffkk..",
      "...kkkkkkkkkk...",
    ],
    { k: ink, a: "#ed904b", f: paper, p: "#ff9b91" },
  );
  oval(24, 17, 10, 2, ink);
  oval(24, 17, 9, 1, "#f69c59");
  return canvas;
}
