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

export const PED_SPAWN_S = -22;
export const PED_STOP_S = 310;
export const PED_CROSSWALK_EXIT_S = 482;
export const PED_DESPAWN_S = WORLD_SIZE + 24;
export const PED_CORRIDOR_COUNT = 4;

const NEAR_SIDEWALK_CENTER = 313;
const FAR_SIDEWALK_CENTER = 487;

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

export const TURN_RADIUS = LANE_OFFSET; // 39
export const TURN_START_S = ROAD_MIN; // 322
export const TURN_ARC_LEN = (Math.PI / 2) * TURN_RADIUS;
export const TURN_END_S = TURN_START_S + TURN_ARC_LEN;
export const RIGHT_TURN_EXIT_OFFSET = ROAD_MAX - TURN_END_S;

export const RIGHT_TURN_EXIT_APPROACH: Record<Direction, Direction> = {
  N: 'E',
  E: 'S',
  S: 'W',
  W: 'N',
};

/**
 * Computes world `(x, y, angle)` along a 90-degree right-turn circular arc
 * around the inner corner for the given approach.
 */
export function rightTurnArcToWorld(approach: Direction, arcDistance: number): WorldPose {
  const theta = Math.max(0, Math.min(Math.PI / 2, arcDistance / TURN_RADIUS));

  switch (approach) {
    case 'N':
      return {
        x: ROAD_MIN + TURN_RADIUS * Math.cos(theta),
        y: ROAD_MIN + TURN_RADIUS * Math.sin(theta),
        angle: Math.PI / 2 + theta,
      };
    case 'S':
      return {
        x: ROAD_MAX - TURN_RADIUS * Math.cos(theta),
        y: ROAD_MAX - TURN_RADIUS * Math.sin(theta),
        angle: -Math.PI / 2 + theta,
      };
    case 'W':
      return {
        x: ROAD_MIN + TURN_RADIUS * Math.sin(theta),
        y: ROAD_MAX - TURN_RADIUS * Math.cos(theta),
        angle: theta,
      };
    case 'E':
      return {
        x: ROAD_MAX - TURN_RADIUS * Math.sin(theta),
        y: ROAD_MIN + TURN_RADIUS * Math.cos(theta),
        angle: Math.PI + theta,
      };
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

/**
 * Maps a 1D sidewalk corridor coordinate `s` (from PED_SPAWN_S to PED_DESPAWN_S)
 * to 2D world coordinates `(x, y)` and heading `angle`.
 * Corridors:
 * - 0: NORTH horizontal sidewalk (y ≈ 313)
 * - 1: SOUTH horizontal sidewalk (y ≈ 487)
 * - 2: WEST vertical sidewalk (x ≈ 313)
 * - 3: EAST vertical sidewalk (x ≈ 487)
 */
export function sidewalkToWorld(
  corridor: number,
  reverse: boolean,
  s: number,
  lateralOffset: number
): WorldPose {
  const posAlong = reverse ? WORLD_SIZE - s : s;

  switch (corridor) {
    case 0:
      return {
        x: posAlong,
        y: NEAR_SIDEWALK_CENTER + lateralOffset,
        angle: reverse ? Math.PI : 0,
      };
    case 1:
      return {
        x: posAlong,
        y: FAR_SIDEWALK_CENTER + lateralOffset,
        angle: reverse ? Math.PI : 0,
      };
    case 2:
      return {
        x: NEAR_SIDEWALK_CENTER + lateralOffset,
        y: posAlong,
        angle: reverse ? -Math.PI / 2 : Math.PI / 2,
      };
    default:
      return {
        x: FAR_SIDEWALK_CENTER + lateralOffset,
        y: posAlong,
        angle: reverse ? -Math.PI / 2 : Math.PI / 2,
      };
  }
}
