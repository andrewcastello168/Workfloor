import { loft, loftSpots } from "./loft";
import { spots } from "./people";
import { room } from "./room";

// Both the static project card and the live Pixi scene use these pixel coordinates.
export const layouts = {
  Loft: { width: 480, height: 344, spots: loftSpots, background: loft, petX: 220, petY: 130 },
  Classic: { width: 640, height: 196, spots, background: room, petX: 301, petY: 150 },
};
export type Layout = keyof typeof layouts;
