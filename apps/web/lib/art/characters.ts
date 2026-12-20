// Sprite drawing and room coordinates adapted from the supplied HQ artwork.
export function drawCharacter(c: HTMLCanvasElement, a: number, working: boolean, wave: boolean, t: number) {
  const ctx = c.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, 19, 27);
  const step = Math.floor(t / 180) % 2,
    stateName = working ? "Working" : "Idle";
  const hair = ["#302338", "#77452f", "#2a2634", "#8055a3", "#c1914d", "#392a50", "#52312b", "#352b4d"][
      a % 8
    ],
    shirt = ["#6559ba", "#ac5967", "#3d859a", "#b26ec2", "#6b9c78", "#d6a45e", "#526bc9", "#8c668d"][a % 8],
    skin = ["#f2c39a", "#dfaa84", "#bc825d", "#f5c798", "#e5b18c", "#c48c65", "#e4b18e", "#ecd1a7"][a % 8];
  const rect = (x: number, y: number, w: number, h: number, col: string) => {
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w, h);
  };
  const dark = "#211d2a";
  rect(4, 25, 11, 1, "#18142488");
  rect(5, 19, 10, 5, dark);
  rect(6, 20, 3, 4, "#4d4865");
  rect(11, 20, 3, 4, "#4d4865");
  rect(5, 24, 5, 2, "#272531");
  rect(10, 24, 5, 2, "#272531");
  rect(4, 11, 11, 9, dark);
  rect(5, 12, 9, 7, shirt);
  rect(6, 12, 7, 2, "#ffffff25");
  rect(9, 13, 1, 6, "#32253e");
  rect(4, 14, 2, 4, shirt);
  rect(14, 14, 2, 4, shirt);
  rect(4, 18, 2, 2, skin);
  if (wave) {
    rect(14, 11 - step, 2, 6, shirt);
    rect(15, 8 - step * 2, 2, 4, skin);
    rect(16, 7 - step * 2, 1, 2, skin);
    rect(18, 7, 1, 1, "#ffe093");
  } else {
    rect(14, 18 - (stateName === "Working" ? step : 0), 2, 2, skin);
  }
  rect(3, 3, 13, 9, dark);
  rect(5, 1, 9, 3, dark);
  rect(4, 3, 11, 9, hair);
  rect(5, 2, 8, 2, hair);
  rect(6, 3, 2, 1, "#ffffff27");
  rect(5, 6, 9, 6, skin);
  rect(4, 8, 2, 2, skin);
  rect(14, 8, 2, 2, skin);
  rect(5, 5, 9, 2, hair);
  rect(5, 6, 3, 2, hair);
  rect(8, 6, 4, 1, hair);
  rect(7, 8, 1, 2, dark);
  rect(12, 8, 1, 2, dark);
  rect(9, 10, 2, 1, "#a96f64");
  rect(7, 11, 6, 1, "#b77953");
  if (a === 4 || a === 7) {
    rect(5, 8, 4, 1, dark);
    rect(10, 8, 4, 1, dark);
    rect(9, 8, 1, 1, dark);
  }
  if (stateName === "Working") {
    rect(1, 14, 2, 1, "#b6eeff");
    rect(0, 16, 2, 1, "#a5d3ff");
    if (step) rect(2, 12, 1, 1, "#c9f8ff");
  }
}
