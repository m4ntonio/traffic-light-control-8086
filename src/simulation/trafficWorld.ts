import { DIRECTIONS, Direction } from '../core/protocol8086';
import { ControllerSnapshot, VehicleAxis } from '../core/trafficController';
import {
  CROSSWALKS,
  DESPAWN_S,
  INTERSECTION_EXIT_S,
  laneToWorld,
  Point2D,
  SPAWN_S,
  STOP_LINE_S,
} from './geometry';

export type TrafficDensity = 'low' | 'medium' | 'high';

export type VehicleKind = 'sedan' | 'hatchback' | 'suv' | 'taxi' | 'van';

export interface Vehicle {
  id: number;
  approach: Direction;
  kind: VehicleKind;
  color: string;
  length: number;
  width: number;
  /** Front bumper position along the approach lane (from SPAWN_S to DESPAWN_S). */
  s: number;
  speed: number;
  maxSpeed: number;
  isBraking: boolean;
  x: number;
  y: number;
  angle: number;
}

export type PedestrianLifecycle = 'waiting' | 'crossing' | 'leaving';

export interface Pedestrian {
  id: number;
  crosswalkIndex: number;
  reverse: boolean;
  lifecycle: PedestrianLifecycle;
  progress: number;
  lateralOffset: number;
  speed: number;
  walkPhase: number;
  x: number;
  y: number;
  angle: number;
  shirtColor: string;
  hairColor: string;
}

export interface WorldStats {
  carsPassed: number;
  carsWaiting: number;
  activeCars: number;
  pedestriansCrossed: number;
  waitingPedestrians: number;
}

interface VehicleSpec {
  kind: VehicleKind;
  length: number;
  width: number;
  maxSpeed: number;
  colors: readonly string[];
}

const VEHICLE_SPECS: readonly VehicleSpec[] = [
  {
    kind: 'sedan',
    length: 46,
    width: 24,
    maxSpeed: 145,
    colors: ['#3b82f6', '#ef4444', '#e2e8f0', '#64748b', '#10b981'],
  },
  {
    kind: 'hatchback',
    length: 41,
    width: 23,
    maxSpeed: 152,
    colors: ['#f97316', '#06b6d4', '#a855f7', '#ec4899', '#cbd5e1'],
  },
  {
    kind: 'suv',
    length: 50,
    width: 26,
    maxSpeed: 136,
    colors: ['#1e293b', '#334155', '#0f766e', '#7c2d12', '#475569'],
  },
  {
    kind: 'taxi',
    length: 46,
    width: 24,
    maxSpeed: 148,
    colors: ['#facc15'],
  },
  {
    kind: 'van',
    length: 56,
    width: 27,
    maxSpeed: 126,
    colors: ['#f8fafc', '#94a3b8', '#2563eb'],
  },
];

const SHIRT_COLORS = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];
const HAIR_COLORS = ['#1e1b18', '#4a3525', '#78350f', '#d97706', '#94a3b8'];

const DENSITY_INTERVAL: Record<TrafficDensity, [number, number]> = {
  low: [3.2, 5.4],
  medium: [1.8, 3.3],
  high: [0.95, 1.85],
};

const MAX_CARS_PER_LANE = 7;
const MIN_CAR_GAP = 14;
const ACCEL = 115;
const COMFORT_DECEL = 165;
const MAX_DECEL = 260;

export class TrafficWorld {
  private vehicles: Vehicle[] = [];
  private pedestrians: Pedestrian[] = [];
  private nextId = 1;
  private density: TrafficDensity = 'medium';
  private spawnTimers: Record<Direction, number> = {
    N: 0.4,
    E: 1.1,
    S: 0.7,
    W: 1.6,
  };
  private pedestrianSpawnTimer = 1.2;

  private carsPassed = 0;
  private pedestriansCrossed = 0;
  private cautionGrantedAxis: VehicleAxis | null = null;
  private cautionLastAxis: VehicleAxis = 'EW';
  private cautionWaveStarted = false;

  constructor() {
    this.seedInitialTraffic();
  }

  public setDensity(density: TrafficDensity): void {
    this.density = density;
  }

  public getDensity(): TrafficDensity {
    return this.density;
  }

  public reset(): void {
    this.vehicles = [];
    this.pedestrians = [];
    this.carsPassed = 0;
    this.pedestriansCrossed = 0;
    this.cautionGrantedAxis = null;
    this.cautionLastAxis = 'EW';
    this.cautionWaveStarted = false;
    this.spawnTimers = { N: 0.4, E: 1.1, S: 0.7, W: 1.6 };
    this.pedestrianSpawnTimer = 1.2;
    this.seedInitialTraffic();
  }

  public ensureWaitingPedestrians(): void {
    const waitingCount = this.pedestrians.filter((p) => p.lifecycle === 'waiting').length;
    const needed = Math.max(0, 3 - waitingCount);
    for (let i = 0; i < needed; i++) {
      this.spawnPedestrian();
    }
  }

  public step(dt: number, snapshot: ControllerSnapshot): void {
    if (dt <= 0) return;

    this.updateSpawning(dt);
    this.updatePedestrians(dt, snapshot);
    this.updateVehicles(dt, snapshot);
  }

  public getVehicles(): readonly Vehicle[] {
    return this.vehicles;
  }

  public getPedestrians(): readonly Pedestrian[] {
    return this.pedestrians;
  }

  public getStats(): WorldStats {
    let carsWaiting = 0;
    for (const v of this.vehicles) {
      if (v.speed < 8 && v.s <= STOP_LINE_S + 4) {
        carsWaiting += 1;
      }
    }

    let waitingPedestrians = 0;
    for (const p of this.pedestrians) {
      if (p.lifecycle === 'waiting') {
        waitingPedestrians += 1;
      }
    }

    return {
      carsPassed: this.carsPassed,
      carsWaiting,
      activeCars: this.vehicles.length,
      pedestriansCrossed: this.pedestriansCrossed,
      waitingPedestrians,
    };
  }

  private seedInitialTraffic(): void {
    this.spawnVehicle('N', 195);
    this.spawnVehicle('S', 135);
    this.spawnVehicle('E', 210);
    this.spawnVehicle('W', 150);
    this.spawnPedestrian(0, false);
    this.spawnPedestrian(1, true);
  }

  private updateSpawning(dt: number): void {
    const [minInterval, maxInterval] = DENSITY_INTERVAL[this.density];

    for (const dir of DIRECTIONS) {
      this.spawnTimers[dir] -= dt;
      if (this.spawnTimers[dir] <= 0) {
        this.spawnTimers[dir] = minInterval + Math.random() * (maxInterval - minInterval);
        this.trySpawnVehicle(dir);
      }
    }

    this.pedestrianSpawnTimer -= dt;
    if (this.pedestrianSpawnTimer <= 0) {
      this.pedestrianSpawnTimer = 2.4 + Math.random() * 2.6;
      if (this.pedestrians.length < 10) {
        this.spawnPedestrian();
      }
    }
  }

  private trySpawnVehicle(dir: Direction): void {
    const laneCars = this.vehicles.filter((v) => v.approach === dir);
    if (laneCars.length >= MAX_CARS_PER_LANE) return;

    const minRearS = laneCars.reduce((min, v) => Math.min(min, v.s - v.length), Infinity);
    if (minRearS < SPAWN_S + 28) return;

    this.spawnVehicle(dir, SPAWN_S);
  }

  private spawnVehicle(dir: Direction, frontS: number): void {
    const spec = VEHICLE_SPECS[Math.floor(Math.random() * VEHICLE_SPECS.length)];
    const color = spec.colors[Math.floor(Math.random() * spec.colors.length)];
    const speedJitter = 0.92 + Math.random() * 0.16;
    const centerS = frontS - spec.length / 2;
    const pose = laneToWorld(dir, centerS);

    this.vehicles.push({
      id: this.nextId++,
      approach: dir,
      kind: spec.kind,
      color,
      length: spec.length,
      width: spec.width,
      s: frontS,
      speed: 75,
      maxSpeed: spec.maxSpeed * speedJitter,
      isBraking: false,
      x: pose.x,
      y: pose.y,
      angle: pose.angle,
    });
  }

  private spawnPedestrian(forcedCrosswalk?: number, forcedReverse?: boolean): void {
    const crosswalkIndex =
      forcedCrosswalk ?? Math.floor(Math.random() * CROSSWALKS.length);
    const reverse = forcedReverse ?? Math.random() < 0.5;
    const cw = CROSSWALKS[crosswalkIndex];
    const waitPos = reverse ? cw.waitReverse : cw.waitForward;
    const lateralOffset = (Math.random() - 0.5) * 14;
    const pos = this.applyCrosswalkOffset(crosswalkIndex, waitPos, lateralOffset);

    this.pedestrians.push({
      id: this.nextId++,
      crosswalkIndex,
      reverse,
      lifecycle: 'waiting',
      progress: 0,
      lateralOffset,
      speed: 44 + Math.random() * 12,
      walkPhase: Math.random() * Math.PI * 2,
      x: pos.x,
      y: pos.y,
      angle: this.getCrosswalkHeading(crosswalkIndex, reverse),
      shirtColor: SHIRT_COLORS[Math.floor(Math.random() * SHIRT_COLORS.length)],
      hairColor: HAIR_COLORS[Math.floor(Math.random() * HAIR_COLORS.length)],
    });
  }

  private updatePedestrians(dt: number, snapshot: ControllerSnapshot): void {
    const canStartCrossing = snapshot.pedestrianState === 'WALK';
    const isFlashing = snapshot.pedestrianState === 'FLASHING';
    const survivors: Pedestrian[] = [];

    for (const ped of this.pedestrians) {
      const cw = CROSSWALKS[ped.crosswalkIndex];
      const dx = cw.end.x - cw.start.x;
      const dy = cw.end.y - cw.start.y;
      const span = Math.hypot(dx, dy);

      if (ped.lifecycle === 'waiting') {
        if (canStartCrossing) {
          ped.lifecycle = 'crossing';
          ped.progress = 0;
        }
        survivors.push(ped);
        continue;
      }

      if (ped.lifecycle === 'crossing') {
        const speedMultiplier = isFlashing ? 1.45 : 1.0;
        ped.progress += ((ped.speed * speedMultiplier) / span) * dt;
        ped.walkPhase += dt * 11 * speedMultiplier;

        const t = ped.reverse ? 1 - Math.min(1, ped.progress) : Math.min(1, ped.progress);
        const base: Point2D = {
          x: cw.start.x + dx * t,
          y: cw.start.y + dy * t,
        };
        const offsetPos = this.applyCrosswalkOffset(ped.crosswalkIndex, base, ped.lateralOffset);
        ped.x = offsetPos.x;
        ped.y = offsetPos.y;

        if (ped.progress >= 1) {
          ped.lifecycle = 'leaving';
          ped.progress = 0;
          this.pedestriansCrossed += 1;
        }
        survivors.push(ped);
        continue;
      }

      // 'leaving': step onto opposite sidewalk and fade out
      ped.progress += (ped.speed / 28) * dt;
      ped.walkPhase += dt * 9;
      ped.x += Math.cos(ped.angle) * ped.speed * dt;
      ped.y += Math.sin(ped.angle) * ped.speed * dt;

      if (ped.progress < 1) {
        survivors.push(ped);
      }
    }

    this.pedestrians = survivors;
  }

  private applyCrosswalkOffset(
    crosswalkIndex: number,
    point: Point2D,
    lateralOffset: number
  ): Point2D {
    // North & South crosswalks run horizontally -> offset along Y
    if (crosswalkIndex === 0 || crosswalkIndex === 1) {
      return { x: point.x, y: point.y + lateralOffset };
    }
    // West & East crosswalks run vertically -> offset along X
    return { x: point.x + lateralOffset, y: point.y };
  }

  private getCrosswalkHeading(crosswalkIndex: number, reverse: boolean): number {
    if (crosswalkIndex === 0 || crosswalkIndex === 1) {
      return reverse ? Math.PI : 0;
    }
    return reverse ? -Math.PI / 2 : Math.PI / 2;
  }

  private updateVehicles(dt: number, snapshot: ControllerSnapshot): void {
    this.updateCautionArbiter(snapshot);
    const anyPedestrianCrossing = this.pedestrians.some((p) => p.lifecycle === 'crossing');
    const keptVehicles: Vehicle[] = [];

    for (const dir of DIRECTIONS) {
      const laneCars = this.vehicles
        .filter((v) => v.approach === dir)
        .sort((a, b) => b.s - a.s);

      for (let i = 0; i < laneCars.length; i++) {
        const car = laneCars[i];
        const lead = i > 0 ? laneCars[i - 1] : null;

        let desiredSpeed = car.maxSpeed;
        let hasObstacleAhead = false;

        // 1. Car-following safety constraint
        if (lead) {
          const leadRearS = lead.s - lead.length;
          const gap = leadRearS - car.s;
          const safeDist = Math.max(0, gap - MIN_CAR_GAP);
          const vSafeLead = safeDist < 0.5 ? 0 : Math.sqrt(2 * COMFORT_DECEL * safeDist);
          if (vSafeLead < desiredSpeed) {
            desiredSpeed = vSafeLead;
            hasObstacleAhead = true;
          }
        }

        // 2. Traffic light / stop-line constraint (only before crossing the stop line)
        if (car.s <= STOP_LINE_S + 2) {
          const signalDecision = this.evaluateSignalForCar(
            car,
            snapshot,
            anyPedestrianCrossing
          );

          if (signalDecision.speedCap < desiredSpeed) {
            desiredSpeed = signalDecision.speedCap;
          }

          if (signalDecision.mustStop) {
            const distToStop = Math.max(0, STOP_LINE_S - 4 - car.s);
            const vSafeStop =
              distToStop < 0.5 ? 0 : Math.sqrt(2 * COMFORT_DECEL * distToStop);
            if (vSafeStop < desiredSpeed) {
              desiredSpeed = vSafeStop;
              hasObstacleAhead = true;
            }
          }
        }

        // 3. Integrate speed & position
        const prevSpeed = car.speed;
        if (desiredSpeed > car.speed) {
          car.speed = Math.min(desiredSpeed, car.speed + ACCEL * dt);
          car.isBraking = false;
        } else {
          const drop = car.speed - desiredSpeed;
          car.speed = Math.max(desiredSpeed, car.speed - MAX_DECEL * dt);
          car.isBraking = drop > 3 || (hasObstacleAhead && car.speed < 10);
        }

        // Keep brake lights on when stopped in a queue or at red light
        if (car.speed < 4 && (hasObstacleAhead || prevSpeed < 4)) {
          car.isBraking = true;
        }

        car.s += car.speed * dt;

        // Hard non-overlap guard against leading vehicle
        if (lead) {
          const maxAllowedS = lead.s - lead.length - MIN_CAR_GAP;
          if (car.s > maxAllowedS) {
            car.s = maxAllowedS;
            car.speed = Math.min(car.speed, lead.speed);
          }
        }

        const centerS = car.s - car.length / 2;
        const pose = laneToWorld(car.approach, centerS);
        car.x = pose.x;
        car.y = pose.y;
        car.angle = pose.angle;

        if (car.s - car.length > DESPAWN_S) {
          this.carsPassed += 1;
        } else {
          keptVehicles.push(car);
        }
      }
    }

    this.vehicles = keptVehicles;
  }

  private evaluateSignalForCar(
    car: Vehicle,
    snapshot: ControllerSnapshot,
    anyPedestrianCrossing: boolean
  ): { mustStop: boolean; speedCap: number } {
    if (anyPedestrianCrossing) {
      return { mustStop: true, speedCap: car.maxSpeed };
    }

    if (snapshot.mode === 'night_blink') {
      const carAxis: VehicleAxis =
        car.approach === 'N' || car.approach === 'S' ? 'NS' : 'EW';
      const otherAxis: VehicleAxis = carAxis === 'NS' ? 'EW' : 'NS';
      const approachingBox = car.s >= STOP_LINE_S - 110 && car.s <= INTERSECTION_EXIT_S;
      const otherWaiting = this.hasApproachingVehicle(otherAxis);
      const canProceed =
        this.cautionGrantedAxis === carAxis &&
        !(this.cautionWaveStarted && otherWaiting);
      return {
        mustStop: !canProceed,
        speedCap: approachingBox ? car.maxSpeed * 0.62 : car.maxSpeed,
      };
    }

    const light = snapshot.signals[car.approach];

    if (light.red) {
      return { mustStop: true, speedCap: car.maxSpeed };
    }

    // In 8086 mode, transition2/transition4 keep green + yellow lit together for 60s.
    // Proceed cautiously and prepare to stop in the final 4 seconds.
    if (light.green && light.yellow) {
      if (snapshot.remaining <= 4) {
        const distToStop = Math.max(0, STOP_LINE_S - 4 - car.s);
        const minStopDist = (car.speed * car.speed) / (2 * MAX_DECEL);
        return {
          mustStop: distToStop >= minStopDist - 4,
          speedCap: car.maxSpeed * 0.85,
        };
      }
      return { mustStop: false, speedCap: car.maxSpeed * 0.88 };
    }

    // Standard yellow light: stop if comfortably before stop line
    if (light.yellow && !light.green) {
      const distToStop = Math.max(0, STOP_LINE_S - 4 - car.s);
      const minStopDist = (car.speed * car.speed) / (2 * MAX_DECEL);
      return {
        mustStop: distToStop >= minStopDist - 4,
        speedCap: car.maxSpeed,
      };
    }

    if (light.green) {
      return { mustStop: false, speedCap: car.maxSpeed };
    }

    // Fallback when all LEDs are off
    return { mustStop: true, speedCap: car.maxSpeed };
  }

  private isVehicleInsideBox(v: Vehicle): boolean {
    return v.s > STOP_LINE_S + 2 && v.s - v.length < INTERSECTION_EXIT_S + 6;
  }

  private hasApproachingVehicle(axis: VehicleAxis): boolean {
    for (const v of this.vehicles) {
      const vAxis: VehicleAxis = v.approach === 'N' || v.approach === 'S' ? 'NS' : 'EW';
      if (vAxis === axis && v.s >= STOP_LINE_S - 75 && v.s <= STOP_LINE_S + 2) {
        return true;
      }
    }
    return false;
  }

  private updateCautionArbiter(snapshot: ControllerSnapshot): void {
    if (snapshot.mode !== 'night_blink') {
      this.cautionGrantedAxis = null;
      this.cautionWaveStarted = false;
      return;
    }

    let nsInBox = false;
    let ewInBox = false;
    for (const v of this.vehicles) {
      if (!this.isVehicleInsideBox(v)) continue;
      if (v.approach === 'N' || v.approach === 'S') {
        nsInBox = true;
      } else {
        ewInBox = true;
      }
    }

    if (nsInBox && !ewInBox) {
      this.cautionGrantedAxis = 'NS';
      this.cautionLastAxis = 'NS';
      this.cautionWaveStarted = true;
      return;
    }

    if (ewInBox && !nsInBox) {
      this.cautionGrantedAxis = 'EW';
      this.cautionLastAxis = 'EW';
      this.cautionWaveStarted = true;
      return;
    }

    if (nsInBox && ewInBox) {
      this.cautionWaveStarted = true;
      return;
    }

    const nsReady = this.hasApproachingVehicle('NS');
    const ewReady = this.hasApproachingVehicle('EW');

    if (this.cautionWaveStarted) {
      this.cautionWaveStarted = false;
      this.cautionGrantedAxis = null;
    }

    if (this.cautionGrantedAxis !== null) {
      const stillReady = this.cautionGrantedAxis === 'NS' ? nsReady : ewReady;
      if (!stillReady) {
        this.cautionGrantedAxis = null;
      }
    }

    if (this.cautionGrantedAxis === null) {
      if (nsReady && ewReady) {
        this.cautionGrantedAxis = this.cautionLastAxis === 'NS' ? 'EW' : 'NS';
      } else if (nsReady) {
        this.cautionGrantedAxis = 'NS';
      } else if (ewReady) {
        this.cautionGrantedAxis = 'EW';
      }

      if (this.cautionGrantedAxis !== null) {
        this.cautionLastAxis = this.cautionGrantedAxis;
        this.cautionWaveStarted = false;
      }
    }
  }
}
