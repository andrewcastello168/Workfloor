import { Application, Sprite, Texture } from "pixi.js";
import { type Runner } from "@workfloor/shared";
import { display, cat } from "./room";
import { layouts, type Layout } from "./layouts";
import { person } from "./people";

export type Activity = {
  ids: Runner[];
  running: Runner[];
  animate: boolean;
  night: boolean;
  avatars: number[];
  online: Runner[];
  review: Runner[];
  pet: boolean;
};

export async function drawOffice(canvas: HTMLCanvasElement, current: () => Activity, layout: Layout) {
  const { width, height, spots, background: paint, petX, petY } = layouts[layout];
  const app = new Application();
  await app.init({
    canvas,
    width,
    height,
    antialias: false,
    preference: "canvas",
    autoStart: false,
  });
  const textures: Texture[] = [];
  function texture(source: HTMLCanvasElement) {
    const t = Texture.from(source);
    t.source.scaleMode = "nearest";
    textures.push(t);
    return t;
  }
  function place(t: Texture, x: number, y: number) {
    const item = new Sprite(t);
    item.position.set(x, y);
    app.stage.addChild(item);
    return item;
  }

  const rooms = [texture(paint(false)), texture(paint(true))];
  const background = place(rooms[0], 0, 0);
  const faces = Array.from({ length: 5 }, (_, i) =>
    [person(i), person(i, true), person(i, false, true)].map(texture),
  );
  const screens = [
    texture(display(false, 0)),
    ...Array.from({ length: 6 }, (_, i) => texture(display(true, i))),
  ];
  const crew = spots.map(({ x, y, left }, index) => {
    const character = place(faces[index][0], x - 16, y);
    const monitor = place(screens[0], x + (left ? -30 : 30) - 14, y + 17);
    return { character, monitor };
  });
  const pets = [texture(cat(false)), texture(cat(true))];
  const pet = place(pets[0], petX, petY);
  let tick = 0;
  let previous: Activity | undefined;
  function update() {
    const activity = current();
    if (!activity.animate && activity === previous) return;
    previous = activity;
    const { running, animate } = activity;
    const frame = animate ? ++tick : 0;
    pet.texture = pets[activity.pet || frame % 54 >= 48 ? 1 : 0];
    background.texture = rooms[Number(activity.night)];
    crew.forEach(({ character, monitor }, i) => {
      character.visible = monitor.visible = !!activity.ids[i];
      const frames = faces[activity.avatars[i] ?? i];
      const online = activity.online.includes(activity.ids[i]);
      character.alpha = online ? 1 : 0.56;
      monitor.tint = online ? (activity.review.includes(activity.ids[i]) ? 0xffbc57 : 0xffffff) : 0x656477;
      const active = online && running.includes(activity.ids[i]);
      const blinking = (frame + 7 * i) % 37 === 1;
      character.y = spots[i].y - Number(animate && (frame + 5 * i) % 24 >= 12);
      character.texture = frames[blinking ? 1 : active && frame % 2 ? 2 : 0];
      monitor.texture = screens[active ? 1 + (frame % 6) : 0];
    });
    app.render();
  }
  update();
  const timer = window.setInterval(update, 130);
  return () => {
    clearInterval(timer);
    app.destroy({ removeView: false }, { children: true });
    textures.forEach((t) => t.destroy(true));
  };
}
