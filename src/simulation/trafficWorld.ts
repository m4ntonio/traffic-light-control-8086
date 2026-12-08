import { DIRECTIONS, Direction } from '../core/protocol8086';
import { ControllerSnapshot, VehicleAxis } from '../core/trafficController';
import {
  DESPAWN_S,
  INTERSECTION_EXIT_S,
  laneToWorld,
  PED_CORRIDOR_COUNT,
  PED_CROSSWALK_EXIT_S,
  PED_DESPAWN_S,
  PED_SPAWN_S,
  PED_STOP_S,
  RIGHT_TURN_EXIT_APPROACH,
  RIGHT_TURN_EXIT_OFFSET,
  rightTurnArcToWorld,
  ROAD_MAX,
  sidewalkToWorld,
  SPAWN_S,
  STOP_LINE_S,
  TURN_END_S,
  TURN_START_S,
} from './geometry';

export type TrafficDensity = 'low' | 'medium' | 'high';

export type VehicleKind =
  | 'sedan'
  | 'hatchback'
  | 'suv'
  | 'taxi'
  | 'van'
  | 'truck'
  | 'bus';

export type VehicleTurn = 'straight' | 'right';

export interface Vehicle {
  id: number;
  approach: Direction;
  kind: VehicleKind;
  turn: VehicleTurn;
  turnSignalActive: boolean;
  exitingFromRightTurn: boolean;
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

export type PedestrianLifecycle = 'approaching' | 'waiting' | 'crossing' | 'leaving';

export interface Pedestrian {
  id: number;
  crosswalkIndex: number;
  reverse: boolean;
  lifecycle: PedestrianLifecycle;
  /** 1D position along the sidewalk corridor (from PED_SPAWN_S to PED_DESPAWN_S). */
  s: number;
  hasCountedCross: boolean;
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
  weight: number;
  colors: readonly string[];
}

const VEHICLE_SPECS: readonly VehicleSpec[] = [
  {
    kind: 'sedan',
    length: 46,
    width: 24,
    maxSpeed: 145,
    weight: 28,
    colors: ['#3b82f6', '#ef4444', '#e2e8f0', '#64748b', '#10b981'],
  },
  {
    kind: 'hatchback',
    length: 41,
    width: 23,
    maxSpeed: 152,
    weight: 24,
    colors: ['#f97316', '#06b6d4', '#a855f7', '#ec4899', '#cbd5e1'],
  },
  {
    kind: 'suv',
    length: 50,
    width: 26,
    maxSpeed: 136,
    weight: 18,
    colors: ['#1e293b', '#334155', '#0f766e', '#7c2d12', '#475569'],
  },
  {
    kind: 'taxi',
    length: 46,
    width: 24,
    maxSpeed: 148,
    weight: 12,
    colors: ['#facc15'],
  },
  {
    kind: 'van',
    length: 56,
    width: 27,
    maxSpeed: 126,
    weight: 8,
    colors: ['#f8fafc', '#94a3b8', '#2563eb'],
  },
  {
    kind: 'truck',
    length: 76,
    width: 30,
    maxSpeed: 108,
    weight: 5,
    colors: ['#dc2626', '#2563eb', '#0f766e', '#d97706', '#334155'],
  },
  {
    kind: 'bus',
    length: 84,
    width: 31,
    maxSpeed: 112,
    weight: 5,
    colors: ['#0284c7', '#16a34a', '#ea580c', '#e11d48', '#2563eb'],
  },
];

const TOTAL_VEHICLE_WEIGHT = VEHICLE_SPECS.reduce((sum, spec) => sum + spec.weight, 0);

function pickVehicleSpec(forcedKind?: VehicleKind): VehicleSpec {
  if (forcedKind) {
    const found = VEHICLE_SPECS.find((spec) => spec.kind === forcedKind);
    if (found) return found;
  }

  let roll = Math.random() * TOTAL_VEHICLE_WEIGHT;
  for (const spec of VEHICLE_SPECS) {
    roll -= spec.weight;
    if (roll <= 0) {
      return spec;
    }
  }
  return VEHICLE_SPECS[0];
}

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

const MAX_PEDESTRIANS = 14;
const PED_MIN_GAP = 16;

type CautionTurn = 'NS' | 'EW' | 'PED';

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
  private cautionGrantedTurn: CautionTurn | null = null;
  private cautionLastAxis: VehicleAxis = 'EW';
  private cautionWaveStarted = false;
  private cautionTurnsSincePed = 0;
  private cautionPedGraceElapsed = 0;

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
    this.cautionGrantedTurn = null;
    this.cautionLastAxis = 'EW';
    this.cautionWaveStarted = false;
    this.cautionTurnsSincePed = 0;
    this.cautionPedGraceElapsed = 0;
    this.spawnTimers = { N: 0.4, E: 1.1, S: 0.7, W: 1.6 };
    this.pedestrianSpawnTimer = 1.2;
    this.seedInitialTraffic();
  }

  public ensureWaitingPedestrians(): void {
    const waitingOrApproaching = this.pedestrians.filter(
      (p) => p.s <= PED_STOP_S + 2
    ).length;
    const needed = Math.max(0, 2 - waitingOrApproaching);
    for (let i = 0; i < needed; i++) {
      this.trySpawnPedestrian();
    }
  }

  public step(dt: number, snapshot: ControllerSnapshot): void {
    if (dt <= 0) return;

    this.updateSpawning(dt);
    this.updateCautionArbiter(dt, snapshot);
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
    this.spawnVehicle('N', 195, undefined, 'right');
    this.spawnVehicle('S', 135, undefined, 'right');
    this.spawnVehicle('E', 205, 'bus', 'straight');
    this.spawnVehicle('W', 150, 'truck', 'straight');
    this.spawnPedestrian(0, false, 70);
    this.spawnPedestrian(1, true, 145);
    this.spawnPedestrian(2, false, 205);
    this.spawnPedestrian(3, true, 115);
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
      this.pedestrianSpawnTimer = 1.7 + Math.random() * 1.4;
      if (this.pedestrians.length < MAX_PEDESTRIANS) {
        this.trySpawnPedestrian();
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

  private spawnVehicle(
    dir: Direction,
    frontS: number,
    forcedKind?: VehicleKind,
    forcedTurn?: VehicleTurn
  ): void {
    const spec = pickVehicleSpec(forcedKind);
    const turnChance = spec.kind === 'truck' || spec.kind === 'bus' ? 0.2 : 0.3;
    const turn: VehicleTurn =
      forcedTurn ?? (Math.random() < turnChance ? 'right' : 'straight');
    const color = spec.colors[Math.floor(Math.random() * spec.colors.length)];
    const speedJitter = 0.92 + Math.random() * 0.16;
    const centerS = frontS - spec.length / 2;
    const pose = laneToWorld(dir, centerS);

    this.vehicles.push({
      id: this.nextId++,
      approach: dir,
      kind: spec.kind,
      turn,
      turnSignalActive: false,
      exitingFromRightTurn: false,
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

  private trySpawnPedestrian(): void {
    if (this.pedestrians.length >= MAX_PEDESTRIANS) return;

    const startCorridor = Math.floor(Math.random() * PED_CORRIDOR_COUNT);
    for (let offset = 0; offset < PED_CORRIDOR_COUNT; offset++) {
      const corridor = (startCorridor + offset) % PED_CORRIDOR_COUNT;
      const reverse = Math.random() < 0.5;
      const blocked = this.pedestrians.some(
        (p) =>
          p.crosswalkIndex === corridor &&
          p.reverse === reverse &&
          p.s < PED_SPAWN_S + 32
      );
      if (!blocked) {
        this.spawnPedestrian(corridor, reverse, PED_SPAWN_S);
        return;
      }
    }
  }

  private spawnPedestrian(
    forcedCrosswalk?: number,
    forcedReverse?: boolean,
    initialS: number = PED_SPAWN_S
  ): void {
    const crosswalkIndex =
      forcedCrosswalk ?? Math.floor(Math.random() * PED_CORRIDOR_COUNT);
    const reverse = forcedReverse ?? Math.random() < 0.5;
    const lateralOffset = (Math.random() - 0.5) * 10;
    const pose = sidewalkToWorld(crosswalkIndex, reverse, initialS, lateralOffset);

    this.pedestrians.push({
      id: this.nextId++,
      crosswalkIndex,
      reverse,
      lifecycle: 'approaching',
      s: initialS,
      hasCountedCross: false,
      lateralOffset,
      speed: 44 + Math.random() * 12,
      walkPhase: Math.random() * Math.PI * 2,
      x: pose.x,
      y: pose.y,
      angle: pose.angle,
      shirtColor: SHIRT_COLORS[Math.floor(Math.random() * SHIRT_COLORS.length)],
      hairColor: HAIR_COLORS[Math.floor(Math.random() * HAIR_COLORS.length)],
    });
  }

  private updatePedestrians(dt: number, snapshot: ControllerSnapshot): void {
    let canStartCrossing = snapshot.pedestrianState === 'WALK';
    if (snapshot.mode === 'night_blink') {
      const anyCarReady =
        this.hasApproachingVehicle('NS') || this.hasApproachingVehicle('EW');
      canStartCrossing =
        this.cautionGrantedTurn === 'PED' &&
        (!anyCarReady || !this.cautionWaveStarted || this.cautionPedGraceElapsed < 0.6);
    }
    const isFlashing = snapshot.pedestrianState === 'FLASHING';
    const survivors: Pedestrian[] = [];

    for (let corridor = 0; corridor < PED_CORRIDOR_COUNT; corridor++) {
      for (const reverse of [false, true]) {
        const streamPeds = this.pedestrians
          .filter((p) => p.crosswalkIndex === corridor && p.reverse === reverse)
          .sort((a, b) => b.s - a.s);

        for (let i = 0; i < streamPeds.length; i++) {
          const ped = streamPeds[i];
          const lead = i > 0 ? streamPeds[i - 1] : null;

          if (ped.s > PED_STOP_S + 2) {
            const inCrosswalk = ped.s < PED_CROSSWALK_EXIT_S;
            const speedMultiplier = inCrosswalk && isFlashing ? 1.45 : 1.0;
            ped.s += ped.speed * speedMultiplier * dt;
            ped.walkPhase += dt * 11 * speedMultiplier;

            if (ped.s >= PED_CROSSWALK_EXIT_S) {
              if (!ped.hasCountedCross) {
                ped.hasCountedCross = true;
                this.pedestriansCrossed += 1;
              }
              ped.lifecycle = 'leaving';
            } else {
              ped.lifecycle = 'crossing';
            }
          } else {
            let maxAllowedS = Infinity;
            if (!canStartCrossing) {
              maxAllowedS = Math.min(maxAllowedS, PED_STOP_S);
            }
            if (lead && lead.s <= PED_STOP_S + 2) {
              maxAllowedS = Math.min(maxAllowedS, lead.s - PED_MIN_GAP);
            }

            if (ped.s >= maxAllowedS - 0.5) {
              ped.s = Math.min(ped.s, maxAllowedS);
              ped.lifecycle = 'waiting';
            } else {
              ped.s = Math.min(maxAllowedS, ped.s + ped.speed * dt);
              ped.walkPhase += dt * 11;
              ped.lifecycle = ped.s > PED_STOP_S + 2 ? 'crossing' : 'approaching';
            }
          }

          const pose = sidewalkToWorld(
            ped.crosswalkIndex,
            ped.reverse,
            ped.s,
            ped.lateralOffset
          );
          ped.x = pose.x;
          ped.y = pose.y;
          ped.angle = pose.angle;

          if (ped.s <= PED_DESPAWN_S) {
            survivors.push(ped);
          }
        }
      }
    }

    this.pedestrians = survivors;
  }

  private findExitLaneMergeLead(
    exitApproach: Direction,
    lanesByDir: Record<Direction, Vehicle[]>,
    keptVehicles: readonly Vehicle[]
  ): Vehicle | null {
    let closest: Vehicle | null = null;

    const consider = (candidate: Vehicle) => {
      if (candidate.approach !== exitApproach) return;
      if (candidate.s < ROAD_MAX - 35) return;
      if (!closest || candidate.s < closest.s) {
        closest = candidate;
      }
    };

    for (const v of lanesByDir[exitApproach]) {
      consider(v);
    }
    for (const v of keptVehicles) {
      consider(v);
    }

    return closest;
  }

  private updateVehicles(dt: number, snapshot: ControllerSnapshot): void {
    const anyPedestrianCrossing = this.pedestrians.some((p) => p.lifecycle === 'crossing');
    const keptVehicles: Vehicle[] = [];

    // Snapshot lane arrays before mutating `car.approach` on turn completion
    // so each vehicle is updated exactly once per step.
    const lanesByDir: Record<Direction, Vehicle[]> = { N: [], E: [], S: [], W: [] };
    for (const v of this.vehicles) {
      lanesByDir[v.approach].push(v);
    }
    for (const dir of DIRECTIONS) {
      lanesByDir[dir].sort((a, b) => b.s - a.s);
    }

    for (const dir of DIRECTIONS) {
      const laneCars = lanesByDir[dir];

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

        // 1b. Right-turn cornering slowdown & exit-lane merge guard
        if (car.turn === 'right' && car.s >= STOP_LINE_S - 60) {
          desiredSpeed = Math.min(desiredSpeed, car.maxSpeed * 0.58);

          if (car.s >= STOP_LINE_S - 30) {
            const exitApproach = RIGHT_TURN_EXIT_APPROACH[car.approach];
            const exitLead = this.findExitLaneMergeLead(exitApproach, lanesByDir, keptVehicles);
            if (exitLead) {
              const virtualFrontS = car.s + RIGHT_TURN_EXIT_OFFSET;
              const gap = exitLead.s - exitLead.length - virtualFrontS;
              const safeDist = Math.max(0, gap - MIN_CAR_GAP);
              const vSafeMerge =
                safeDist < 0.5 ? 0 : Math.sqrt(2 * COMFORT_DECEL * safeDist);
              if (vSafeMerge < desiredSpeed) {
                desiredSpeed = vSafeMerge;
                hasObstacleAhead = true;
              }
            }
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
        let pose;

        if (car.turn === 'right' && centerS >= TURN_END_S) {
          car.approach = RIGHT_TURN_EXIT_APPROACH[car.approach];
          car.s = car.s + RIGHT_TURN_EXIT_OFFSET;
          car.turn = 'straight';
          car.turnSignalActive = false;
          car.exitingFromRightTurn = true;
          pose = laneToWorld(car.approach, car.s - car.length / 2);
        } else if (car.turn === 'right' && centerS > TURN_START_S) {
          car.turnSignalActive = true;
          pose = rightTurnArcToWorld(car.approach, centerS - TURN_START_S);
        } else {
          car.turnSignalActive = car.turn === 'right' && car.s >= STOP_LINE_S - 140;
          pose = laneToWorld(car.approach, centerS);
        }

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
      const otherWaiting =
        this.hasApproachingVehicle(otherAxis) ||
        (this.hasWaitingPedestrian() && this.cautionTurnsSincePed >= 1);
      const canProceed =
        this.cautionGrantedTurn === carAxis &&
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
    if (v.exitingFromRightTurn) return false;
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

  private isPedestrianInCrosswalk(p: Pedestrian): boolean {
    return p.s > PED_STOP_S + 2 && p.s < PED_CROSSWALK_EXIT_S;
  }

  private hasWaitingPedestrian(): boolean {
    for (const p of this.pedestrians) {
      if (p.s >= PED_STOP_S - 14 && p.s <= PED_STOP_S + 2) {
        return true;
      }
    }
    return false;
  }

  private updateCautionArbiter(dt: number, snapshot: ControllerSnapshot): void {
    if (snapshot.mode !== 'night_blink') {
      this.cautionGrantedTurn = null;
      this.cautionWaveStarted = false;
      this.cautionTurnsSincePed = 0;
      this.cautionPedGraceElapsed = 0;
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

    let pedInBox = false;
    for (const p of this.pedestrians) {
      if (this.isPedestrianInCrosswalk(p)) {
        pedInBox = true;
        break;
      }
    }

    if (this.cautionGrantedTurn === 'PED') {
      this.cautionPedGraceElapsed += dt;
    }

    if (pedInBox && !nsInBox && !ewInBox) {
      this.cautionGrantedTurn = 'PED';
      this.cautionWaveStarted = true;
      return;
    }

    if (nsInBox && !ewInBox && !pedInBox) {
      this.cautionGrantedTurn = 'NS';
      this.cautionLastAxis = 'NS';
      this.cautionWaveStarted = true;
      return;
    }

    if (ewInBox && !nsInBox && !pedInBox) {
      this.cautionGrantedTurn = 'EW';
      this.cautionLastAxis = 'EW';
      this.cautionWaveStarted = true;
      return;
    }

    if (nsInBox || ewInBox || pedInBox) {
      this.cautionWaveStarted = true;
      return;
    }

    const nsReady = this.hasApproachingVehicle('NS');
    const ewReady = this.hasApproachingVehicle('EW');
    const pedReady = this.hasWaitingPedestrian();

    if (this.cautionWaveStarted) {
      if (this.cautionGrantedTurn === 'PED') {
        this.cautionTurnsSincePed = 0;
      } else if (this.cautionGrantedTurn === 'NS' || this.cautionGrantedTurn === 'EW') {
        this.cautionTurnsSincePed += 1;
      }
      this.cautionWaveStarted = false;
      this.cautionGrantedTurn = null;
      this.cautionPedGraceElapsed = 0;
    }

    if (this.cautionGrantedTurn !== null) {
      const stillReady =
        this.cautionGrantedTurn === 'NS'
          ? nsReady
          : this.cautionGrantedTurn === 'EW'
            ? ewReady
            : pedReady;
      if (!stillReady) {
        this.cautionGrantedTurn = null;
        this.cautionPedGraceElapsed = 0;
      }
    }

    if (this.cautionGrantedTurn === null) {
      if (pedReady && ((!nsReady && !ewReady) || this.cautionTurnsSincePed >= 2)) {
        this.cautionGrantedTurn = 'PED';
        this.cautionWaveStarted = false;
        this.cautionPedGraceElapsed = 0;
      } else if (nsReady && ewReady) {
        this.cautionGrantedTurn = this.cautionLastAxis === 'NS' ? 'EW' : 'NS';
        this.cautionLastAxis = this.cautionGrantedTurn;
        this.cautionWaveStarted = false;
      } else if (nsReady) {
        this.cautionGrantedTurn = 'NS';
        this.cautionLastAxis = 'NS';
        this.cautionWaveStarted = false;
      } else if (ewReady) {
        this.cautionGrantedTurn = 'EW';
        this.cautionLastAxis = 'EW';
        this.cautionWaveStarted = false;
      } else if (pedReady) {
        this.cautionGrantedTurn = 'PED';
        this.cautionWaveStarted = false;
        this.cautionPedGraceElapsed = 0;
      }
    }
  }
}
