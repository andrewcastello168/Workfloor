// All textures are drawn at native pixel resolution before Pixi scales the scene.
export const ink = "#39324f";

export function pixels(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  function box(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function panel(x: number, y: number, w: number, h: number, color: string, edge = ink, radius = 1) {
    box(x + radius, y, w - 2 * radius, h, edge);
    box(x, y + radius, w, h - 2 * radius, edge);
    box(x + 1, y + 1, w - 2, h - 2, color);
  }
  function line(x: number, y: number, endX: number, endY: number, color: string, size = 1) {
    const steps = Math.max(Math.abs(endX - x), Math.abs(endY - y), 1);
    for (let i = 0; i <= steps; i++) {
      box(x + ((endX - x) * i) / steps, y + ((endY - y) * i) / steps, size, size, color);
    }
  }
  function oval(x: number, y: number, rx: number, ry: number, color: string) {
    for (let i = -ry; i <= ry; i++) {
      const extent = Math.round(rx * Math.sqrt(1 - (i / (ry + 0.3)) ** 2));
      box(x - extent, y + i, extent * 2 + 1, 1, color);
    }
  }
  function sprite(x: number, y: number, rows: string[], palette: Record<string, string>) {
    rows.forEach((row, j) =>
      [...row].forEach((key, i) => {
        if (key !== ".") box(x + i, y + j, 1, 1, palette[key]);
      }),
    );
  }
  return { canvas, ctx, box, panel, line, oval, sprite };
}

export type Brush = ReturnType<typeof pixels>;

export function random(seed: number) {
  return (limit: number) => {
    seed = (seed * 16807) % 2147483647;
    return Math.floor((seed / 2147483647) * limit);
  };
}
