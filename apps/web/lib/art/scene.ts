import { Application, Sprite, Texture } from "pixi.js";
import { runners, type Runner } from "@workfloor/shared";
import { room, display, cat } from "./room";
import { person, spots } from "./people";

export type Activity = { running: Runner[]; animate: boolean };

export async function drawOffice(canvas: HTMLCanvasElement, current: () => Activity) {
  const app = new Application();
  await app.init({
    canvas,
    width: 640,
    height: 196,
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

  place(texture(room()), 0, 0);
  const screens = [
    texture(display(false, 0)),
    ...Array.from({ length: 6 }, (_, i) => texture(display(true, i))),
  ];
  const crew = spots.map(({ x, y, left }, index) => {
    const frames = [person(index), person(index, true), person(index, false, true)].map(texture);
    const character = place(frames[0], x - 16, y);
    const monitor = place(screens[0], x + (left ? -30 : 30) - 14, y + 17);
    return { frames, character, monitor };
  });
  const pets = [texture(cat(false)), texture(cat(true))];
  const pet = place(pets[0], 301, 150);
  let tick = 0;
  let previous: Activity | undefined;
  function update() {
    const activity = current();
    if (!activity.animate && activity === previous) return;
    previous = activity;
    const { running, animate } = activity;
    const frame = animate ? ++tick : 0;
    pet.texture = pets[frame % 54 >= 48 ? 1 : 0];
    crew.forEach(({ character, frames, monitor }, i) => {
      const active = running.includes(runners[i]);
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
