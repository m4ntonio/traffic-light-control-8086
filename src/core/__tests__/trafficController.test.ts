import { describe, expect, it } from 'vitest';
import {
  decodeRegisterAX,
  encodeSignals,
  formatBinary16,
  formatHex16,
  getBitInfo,
  MASK_ALL_OFF,
  MASK_ALL_RED,
  MASK_ALL_YELLOW,
  MASK_TRANSITION_1,
  MASK_TRANSITION_2,
  MASK_TRANSITION_3,
  MASK_TRANSITION_4,
} from '../protocol8086';
import { TrafficController } from '../trafficController';

describe('protocol8086 bitmasks', () => {
  it('round-trips all 5 original 8086 Assembly constants via decodeRegisterAX and encodeSignals', () => {
    const masks = [
      MASK_ALL_RED,
      MASK_TRANSITION_1,
      MASK_TRANSITION_2,
      MASK_TRANSITION_3,
      MASK_TRANSITION_4,
    ];

    for (const mask of masks) {
      const decoded = decodeRegisterAX(mask);
      expect(encodeSignals(decoded)).toBe(mask);
    }

    // Verify exact values from Project #6 - Traffic Light Control.asm
    expect(MASK_ALL_RED).toBe(0x0249);
    expect(MASK_TRANSITION_1).toBe(0x030c);
    expect(MASK_TRANSITION_2).toBe(0x079e);
    expect(MASK_TRANSITION_3).toBe(0x0861);
    expect(MASK_TRANSITION_4).toBe(0x0cf3);

    const t1 = decodeRegisterAX(MASK_TRANSITION_1);
    expect(t1.N).toEqual({ red: false, yellow: false, green: true });
    expect(t1.S).toEqual({ red: false, yellow: false, green: true });
    expect(t1.E).toEqual({ red: true, yellow: false, green: false });
    expect(t1.W).toEqual({ red: true, yellow: false, green: false });

    const t3 = decodeRegisterAX(MASK_TRANSITION_3);
    expect(t3.N).toEqual({ red: true, yellow: false, green: false });
    expect(t3.S).toEqual({ red: true, yellow: false, green: false });
    expect(t3.E).toEqual({ red: false, yellow: false, green: true });
    expect(t3.W).toEqual({ red: false, yellow: false, green: true });
  });

  it('formats hex, binary, and bit metadata accurately', () => {
    expect(formatHex16(MASK_TRANSITION_1)).toBe('0x030C');
    expect(formatBinary16(MASK_TRANSITION_1)).toBe('0000_0011_0000_1100');

    const bits = getBitInfo(MASK_TRANSITION_1);
    expect(bits).toHaveLength(16);
    expect(bits[0].bit).toBe(15);
    expect(bits[0].direction).toBeNull();
    // Bit 2 is N green (index 15 - 2 = 13)
    expect(bits[13]).toMatchObject({ bit: 2, direction: 'N', color: 'green', active: true });
  });
});

describe('TrafficController FSM', () => {
  it('follows the exact 8086 sequence and durations (5s -> 120s -> 60s -> 120s -> 60s -> 5s -> T1)', () => {
    const ctrl = new TrafficController('8086');

    expect(ctrl.getSnapshot().phase).toBe('INIT_ALL_RED');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_ALL_RED);

    ctrl.step(5);
    expect(ctrl.getSnapshot().phase).toBe('TRANSITION_1');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_TRANSITION_1);

    ctrl.step(120);
    expect(ctrl.getSnapshot().phase).toBe('TRANSITION_2');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_TRANSITION_2);

    ctrl.step(60);
    expect(ctrl.getSnapshot().phase).toBe('TRANSITION_3');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_TRANSITION_3);

    ctrl.step(120);
    expect(ctrl.getSnapshot().phase).toBe('TRANSITION_4');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_TRANSITION_4);

    ctrl.step(60);
    expect(ctrl.getSnapshot().phase).toBe('CYCLE_ALL_RED');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_ALL_RED);

    ctrl.step(5);
    expect(ctrl.getSnapshot().phase).toBe('TRANSITION_1');
    expect(ctrl.getSnapshot().completedCycles).toBe(1);
  });

  it('enforces the realistic mode safety invariant (NS and EW never green simultaneously)', () => {
    const ctrl = new TrafficController('realistic');

    // Step in 0.5s increments across ~3 full cycles (150 seconds)
    for (let t = 0; t < 300; t++) {
      const snap = ctrl.getSnapshot();
      const nsGreen = snap.signals.N.green || snap.signals.S.green;
      const ewGreen = snap.signals.E.green || snap.signals.W.green;
      expect(nsGreen && ewGreen).toBe(false);

      const nsRed = snap.signals.N.red && snap.signals.S.red;
      const ewRed = snap.signals.E.red && snap.signals.W.red;
      if (nsGreen) expect(ewRed).toBe(true);
      if (ewGreen) expect(nsRed).toBe(true);

      ctrl.step(0.5);
    }

    expect(ctrl.getSnapshot().completedCycles).toBeGreaterThanOrEqual(3);
  });

  it('handles pedestrian crossing button: shortens green, enforces all-red WALK -> FLASHING -> DONT_WALK, and resumes on next axis', () => {
    const ctrl = new TrafficController('realistic');

    // Advance 2s into NS_GREEN (16s remaining originally)
    ctrl.step(2);
    expect(ctrl.getSnapshot().phase).toBe('NS_GREEN');

    const accepted = ctrl.requestPedestrianCrossing();
    expect(accepted).toBe(true);
    expect(ctrl.getSnapshot().pedestrianRequested).toBe(true);
    // Green shortened safely to 3s remaining
    expect(ctrl.getSnapshot().remaining).toBeCloseTo(3, 5);

    // Finish remaining 3s of NS_GREEN -> enters NS_YELLOW (3.5s)
    ctrl.step(3);
    expect(ctrl.getSnapshot().phase).toBe('NS_YELLOW');

    // Finish NS_YELLOW -> enters PEDESTRIAN_WALK (10s)
    ctrl.step(3.5);
    const walkStart = ctrl.getSnapshot();
    expect(walkStart.phase).toBe('PEDESTRIAN_WALK');
    expect(walkStart.registerAX).toBe(MASK_ALL_RED);
    expect(walkStart.pedestrianState).toBe('WALK');
    expect(walkStart.pedestrianRequested).toBe(false);

    // After 7.5s inside PEDESTRIAN_WALK -> FLASHING
    ctrl.step(7.5);
    expect(ctrl.getSnapshot().pedestrianState).toBe('FLASHING');

    // After remaining 2.5s -> PEDESTRIAN_CLEAR (2s) with DONT_WALK and all-red
    ctrl.step(2.5);
    expect(ctrl.getSnapshot().phase).toBe('PEDESTRIAN_CLEAR');
    expect(ctrl.getSnapshot().pedestrianState).toBe('DONT_WALK');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_ALL_RED);

    // After 2s clear -> resumes on EW_GREEN (the next axis!)
    ctrl.step(2);
    expect(ctrl.getSnapshot().phase).toBe('EW_GREEN');
  });

  it('supports night_blink and emergency modes', () => {
    const ctrl = new TrafficController('night_blink');
    expect(ctrl.getSnapshot().phase).toBe('NIGHT_BLINK_ON');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_ALL_YELLOW);

    ctrl.step(0.7);
    expect(ctrl.getSnapshot().phase).toBe('NIGHT_BLINK_OFF');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_ALL_OFF);

    ctrl.setMode('emergency');
    expect(ctrl.getSnapshot().phase).toBe('EMERGENCY_ALL_RED');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_ALL_RED);
    expect(ctrl.requestPedestrianCrossing()).toBe(false);

    ctrl.step(10);
    expect(ctrl.getSnapshot().phase).toBe('EMERGENCY_ALL_RED');
    expect(ctrl.getSnapshot().registerAX).toBe(MASK_ALL_RED);
  });
});
