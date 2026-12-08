import { Direction } from '../core/protocol8086';

export const WORLD_SIZE = 800;
export const CENTER = WORLD_SIZE / 2;

export const ROAD_HALF_WIDTH = 78;
export const ROAD_MIN = CENTER - ROAD_HALF_WIDTH; // 322
export const ROAD_MAX = CENTER + ROAD_HALF_WIDTH; // 478
export const ROAD_WIDTH = ROAD_HALF_WIDTH * 2; // 156

export const LANE_OFFSET = 39;
export const SIDEWALK_WIDTH = 34;
export const PARK_INNER_EDGE = ROAD_MIN - SIDEWALK_WIDTH; // 288
export const PARK_FAR_EDGE = ROAD_MAX + SIDEWALK_WIDTH; // 512

export const CROSSWALK_NEAR_MIN = 286;
export const CROSSWALK_NEAR_MAX = 320;
export const CROSSWALK_FAR_MIN = 480;
export const CROSSWALK_FAR_MAX = 514;

export const STOP_LINE_S = 276;
export const INTERSECTION_ENTRY_S = 286;
export const INTERSECTION_EXIT_S = 514;
export const SPAWN_S = -60;
export const DESPAWN_S = WORLD_SIZE + 65;

export interface Point2D {
  x: number;
  y: number;
}

export interface WorldPose {
  x: number;
  y: number;
  angle: number;
}

/**
 * Maps a 1D lane travel coordinate `s` (distance from spawn edge along travel direction)
 * to 2D world coordinates `(x, y)` and heading `angle` (in radians).
 * Right-hand traffic:
 * - 'N' approaches from top (y=0) moving South (+Y) on x = CENTER - LANE_OFFSET (361)
 * - 'S' approaches from bottom (y=800) moving North (-Y) on x = CENTER + LANE_OFFSET (439)
 * - 'W' approaches from left (x=0) moving East (+X) on y = CENTER + LANE_OFFSET (439)
 * - 'E' approaches from right (x=800) moving West (-X) on y = CENTER - LANE_OFFSET (361)
 */
export function laneToWorld(approach: Direction, centerS: number): WorldPose {
  switch (approach) {
    case 'N':
      return { x: CENTER - LANE_OFFSET, y: centerS, angle: Math.PI / 2 };
    case 'S':
      return { x: CENTER + LANE_OFFSET, y: WORLD_SIZE - centerS, angle: -Math.PI / 2 };
    case 'W':
      return { x: centerS, y: CENTER + LANE_OFFSET, angle: 0 };
    case 'E':
      return { x: WORLD_SIZE - centerS, y: CENTER - LANE_OFFSET, angle: Math.PI };
  }
}

export interface CornerPedestrianButton {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export const PEDESTRIAN_BUTTONS: readonly CornerPedestrianButton[] = [
  { id: 'NW', x: 296, y: 296, radius: 13 },
  { id: 'NE', x: 504, y: 296, radius: 13 },
  { id: 'SE', x: 504, y: 504, radius: 13 },
  { id: 'SW', x: 296, y: 504, radius: 13 },
] as const;

export const PEDESTRIAN_BUTTON_HIT_RADIUS = 20;

export function isPointOnPedestrianButton(worldX: number, worldY: number): boolean {
  for (const btn of PEDESTRIAN_BUTTONS) {
    const dx = worldX - btn.x;
    const dy = worldY - btn.y;
    if (dx * dx + dy * dy <= PEDESTRIAN_BUTTON_HIT_RADIUS * PEDESTRIAN_BUTTON_HIT_RADIUS) {
      return true;
    }
  }
  return false;
}

export interface CrosswalkSegment {
  id: string;
  start: Point2D;
  end: Point2D;
  waitForward: Point2D;
  waitReverse: Point2D;
}

export const CROSSWALKS: readonly CrosswalkSegment[] = [
  {
    id: 'NORTH',
    start: { x: 326, y: 303 },
    end: { x: 474, y: 303 },
    waitForward: { x: 308, y: 305 },
    waitReverse: { x: 492, y: 305 },
  },
  {
    id: 'SOUTH',
    start: { x: 326, y: 497 },
    end: { x: 474, y: 497 },
    waitForward: { x: 308, y: 495 },
    waitReverse: { x: 492, y: 495 },
  },
  {
    id: 'WEST',
    start: { x: 303, y: 326 },
    end: { x: 303, y: 474 },
    waitForward: { x: 305, y: 308 },
    waitReverse: { x: 305, y: 492 },
  },
  {
    id: 'EAST',
    start: { x: 497, y: 326 },
    end: { x: 497, y: 474 },
    waitForward: { x: 495, y: 308 },
    waitReverse: { x: 495, y: 492 },
  },
] as const;
