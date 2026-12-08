import { describe, expect, it } from 'vitest';
import { TrafficController } from '../../core/trafficController';
import {
  INTERSECTION_EXIT_S,
  PED_CROSSWALK_EXIT_S,
  PED_STOP_S,
  STOP_LINE_S,
} from '../geometry';
import { TrafficWorld } from '../trafficWorld';

describe('TrafficWorld night_blink caution flow', () => {
  it('alternates safely between NS, EW, and pedestrians with zero collisions and no deadlock', () => {
    const controller = new TrafficController('night_blink');
    const world = new TrafficWorld();

    let nsEnteredBox = false;
    let ewEnteredBox = false;

    const dt = 0.05;
    const steps = 60 / dt; // 60 simulated seconds

    for (let i = 0; i < steps; i++) {
      controller.step(dt);
      world.step(dt, controller.getSnapshot());

      let nsInBox = false;
      let ewInBox = false;

      for (const v of world.getVehicles()) {
        const insideBox = v.s > STOP_LINE_S + 2 && v.s - v.length < INTERSECTION_EXIT_S + 6;
        if (!insideBox) continue;

        if (v.approach === 'N' || v.approach === 'S') {
          nsInBox = true;
          nsEnteredBox = true;
        } else {
          ewInBox = true;
          ewEnteredBox = true;
        }
      }

      let pedInBox = false;
      for (const p of world.getPedestrians()) {
        if (p.s > PED_STOP_S + 2 && p.s < PED_CROSSWALK_EXIT_S) {
          pedInBox = true;
          break;
        }
      }

      // Zero perpendicular collisions & zero vehicle-pedestrian overlap inside intersection
      expect(nsInBox && ewInBox).toBe(false);
      expect((nsInBox || ewInBox) && pedInBox).toBe(false);
    }

    // Healthy throughput & fair turn-taking across both vehicle axes and pedestrians
    expect(world.getStats().carsPassed).toBeGreaterThanOrEqual(10);
    expect(world.getStats().pedestriansCrossed).toBeGreaterThanOrEqual(2);
    expect(nsEnteredBox).toBe(true);
    expect(ewEnteredBox).toBe(true);
  });
});

describe('TrafficWorld continuous pedestrian sidewalk flow', () => {
  it('walks along sidewalks, queues behind curb on DONT_WALK, crosses on WALK, and continues off-screen', () => {
    const controller = new TrafficController('realistic');
    const world = new TrafficWorld();
    const dt = 0.05;

    // Step 8 seconds while pedestrian light is DONT_WALK:
    // seeded pedestrians walk up to PED_STOP_S and wait without entering the crosswalk
    for (let i = 0; i < 8 / dt; i++) {
      controller.step(dt);
      const snap = controller.getSnapshot();
      world.step(dt, snap);

      if (snap.pedestrianState === 'DONT_WALK') {
        for (const ped of world.getPedestrians()) {
          expect(ped.s).toBeLessThanOrEqual(PED_STOP_S + 0.001);
        }
      }
    }

    expect(world.getStats().waitingPedestrians).toBeGreaterThanOrEqual(1);

    // Trigger pedestrian crossing button
    expect(controller.requestPedestrianCrossing()).toBe(true);

    let sawCrossing = false;
    let sawLeaving = false;

    // Step 22 seconds: covers green shortening + yellow + WALK + FLASHING + leaving sidewalk
    for (let i = 0; i < 22 / dt; i++) {
      controller.step(dt);
      world.step(dt, controller.getSnapshot());

      for (const ped of world.getPedestrians()) {
        if (ped.lifecycle === 'crossing') sawCrossing = true;
        if (ped.lifecycle === 'leaving' && ped.s >= PED_CROSSWALK_EXIT_S) {
          sawLeaving = true;
        }
      }
    }

    expect(sawCrossing).toBe(true);
    expect(sawLeaving).toBe(true);
    expect(world.getStats().pedestriansCrossed).toBeGreaterThanOrEqual(2);
  });
});

describe('TrafficWorld heavy vehicles (truck and bus)', () => {
  it('spawns trucks and buses and maintains safe non-overlapping lane gaps across cycles', () => {
    const controller = new TrafficController('realistic');
    const world = new TrafficWorld();
    world.setDensity('high');

    const initialKinds = new Set(world.getVehicles().map((v) => v.kind));
    expect(initialKinds.has('truck')).toBe(true);
    expect(initialKinds.has('bus')).toBe(true);

    const dt = 0.05;
    for (let i = 0; i < 45 / dt; i++) {
      controller.step(dt);
      world.step(dt, controller.getSnapshot());

      // Check every lane for zero vehicle overlap
      for (const dir of ['N', 'E', 'S', 'W'] as const) {
        const lane = world
          .getVehicles()
          .filter((v) => v.approach === dir)
          .sort((a, b) => b.s - a.s);
        for (let idx = 1; idx < lane.length; idx++) {
          const lead = lane[idx - 1];
          const follower = lane[idx];
          const gap = lead.s - lead.length - follower.s;
          expect(gap).toBeGreaterThanOrEqual(13.9);
        }
      }
    }

    expect(world.getStats().carsPassed).toBeGreaterThanOrEqual(10);
  });
});
