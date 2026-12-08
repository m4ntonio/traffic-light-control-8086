import { describe, expect, it } from 'vitest';
import { TrafficController } from '../../core/trafficController';
import { INTERSECTION_EXIT_S, STOP_LINE_S } from '../geometry';
import { TrafficWorld } from '../trafficWorld';

describe('TrafficWorld night_blink caution flow', () => {
  it('alternates safely between NS and EW with zero collisions and no deadlock', () => {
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

      // Zero perpendicular collisions inside intersection box
      expect(nsInBox && ewInBox).toBe(false);
    }

    // Healthy throughput & fair turn-taking across both axes
    expect(world.getStats().carsPassed).toBeGreaterThanOrEqual(10);
    expect(nsEnteredBox).toBe(true);
    expect(ewEnteredBox).toBe(true);
  });
});
