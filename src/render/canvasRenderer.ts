import { Direction, LightColorState } from '../core/protocol8086';
import { ControllerSnapshot, PedestrianSignalState } from '../core/trafficController';
import {
  CENTER,
  CROSSWALK_FAR_MIN,
  CROSSWALK_NEAR_MAX,
  CROSSWALK_NEAR_MIN,
  LANE_OFFSET,
  PARK_FAR_EDGE,
  PARK_INNER_EDGE,
  PEDESTRIAN_BUTTONS,
  ROAD_MAX,
  ROAD_MIN,
  ROAD_WIDTH,
  STOP_LINE_S,
  WORLD_SIZE,
} from '../simulation/geometry';
import { Pedestrian, TrafficWorld, Vehicle } from '../simulation/trafficWorld';

export type SceneTheme = 'day' | 'night';

interface TreePlacement {
  x: number;
  y: number;
  radius: number;
  shade: string;
}

const PARK_TREES: readonly TreePlacement[] = [
  // NW park
  { x: 75, y: 78, radius: 34, shade: '#2d6a3e' },
  { x: 185, y: 66, radius: 28, shade: '#357a47' },
  { x: 64, y: 205, radius: 30, shade: '#2f7241' },
  { x: 205, y: 210, radius: 26, shade: '#3a844d' },
  { x: 138, y: 142, radius: 22, shade: '#265c34' },
  // NE park
  { x: 605, y: 74, radius: 30, shade: '#357a47' },
  { x: 726, y: 84, radius: 35, shade: '#2d6a3e' },
  { x: 594, y: 214, radius: 25, shade: '#3a844d' },
  { x: 732, y: 208, radius: 29, shade: '#2f7241' },
  { x: 666, y: 146, radius: 24, shade: '#265c34' },
  // SW park
  { x: 74, y: 596, radius: 29, shade: '#357a47' },
  { x: 204, y: 592, radius: 25, shade: '#2f7241' },
  { x: 68, y: 722, radius: 35, shade: '#2d6a3e' },
  { x: 196, y: 730, radius: 30, shade: '#3a844d' },
  { x: 138, y: 662, radius: 23, shade: '#265c34' },
  // SE park
  { x: 596, y: 594, radius: 26, shade: '#3a844d' },
  { x: 728, y: 598, radius: 30, shade: '#357a47' },
  { x: 608, y: 728, radius: 31, shade: '#2f7241' },
  { x: 728, y: 722, radius: 36, shade: '#2d6a3e' },
  { x: 668, y: 664, radius: 22, shade: '#265c34' },
];

interface SignalHousingLayout {
  direction: Direction;
  x: number;
  y: number;
  horizontal: boolean;
  armStartX: number;
  armStartY: number;
  armEndX: number;
  armEndY: number;
}

const SIGNAL_LAYOUTS: readonly SignalHousingLayout[] = [
  {
    direction: 'N',
    x: 298,
    y: 232,
    horizontal: false,
    armStartX: 298,
    armStartY: 260,
    armEndX: 334,
    armEndY: 260,
  },
  {
    direction: 'E',
    x: 568,
    y: 298,
    horizontal: true,
    armStartX: 540,
    armStartY: 298,
    armEndX: 540,
    armEndY: 334,
  },
  {
    direction: 'S',
    x: 502,
    y: 568,
    horizontal: false,
    armStartX: 502,
    armStartY: 540,
    armEndX: 466,
    armEndY: 540,
  },
  {
    direction: 'W',
    x: 232,
    y: 502,
    horizontal: true,
    armStartX: 260,
    armStartY: 502,
    armEndX: 260,
    armEndY: 466,
  },
];

interface PedestrianHeadPos {
  x: number;
  y: number;
}

const PEDESTRIAN_HEADS: readonly PedestrianHeadPos[] = [
  { x: 274, y: 306 },
  { x: 526, y: 306 },
  { x: 526, y: 494 },
  { x: 274, y: 494 },
];

export class CanvasRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.syncSize();
  }

  public syncSize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetSize = Math.round(WORLD_SIZE * dpr);
    if (this.canvas.width !== targetSize || this.canvas.height !== targetSize) {
      this.canvas.width = targetSize;
      this.canvas.height = targetSize;
    }
  }

  public render(
    world: TrafficWorld,
    snapshot: ControllerSnapshot,
    theme: SceneTheme,
    visualTime: number
  ): void {
    this.syncSize();
    const ctx = this.ctx;
    const dpr = this.canvas.width / WORLD_SIZE;

    ctx.save();
    ctx.scale(dpr, dpr);

    this.drawParksAndSidewalks(ctx, theme);
    this.drawRoadsAndMarkings(ctx, theme);
    this.drawParkTrees(ctx, theme);

    if (theme === 'night') {
      this.drawHeadlightBeams(ctx, world.getVehicles());
    }

    this.drawPedestrians(ctx, world.getPedestrians());
    this.drawVehicles(ctx, world.getVehicles(), theme, visualTime);

    if (theme === 'night') {
      this.drawStreetlightPools(ctx);
    }

    this.drawTrafficLights(ctx, snapshot, theme);
    this.drawPedestrianHeadsAndButtons(ctx, snapshot, theme, visualTime);

    ctx.restore();
  }

  private drawParksAndSidewalks(ctx: CanvasRenderingContext2D, theme: SceneTheme): void {
    const isNight = theme === 'night';

    // Base grass / corner park blocks
    ctx.fillStyle = isNight ? '#13261b' : '#4a8c56';
    ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);

    // Subtle inner lawn rectangles in each corner
    const corners: [number, number][] = [
      [18, 18],
      [PARK_FAR_EDGE + 18, 18],
      [18, PARK_FAR_EDGE + 18],
      [PARK_FAR_EDGE + 18, PARK_FAR_EDGE + 18],
    ];
    const lawnSize = PARK_INNER_EDGE - 36;
    ctx.fillStyle = isNight ? '#183022' : '#559c62';
    for (const [cx, cy] of corners) {
      this.fillRoundedRect(ctx, cx, cy, lawnSize, lawnSize, 16);
    }

    // Sidewalks around all 4 corners
    ctx.fillStyle = isNight ? '#334155' : '#cbd5e1';
    ctx.fillRect(PARK_INNER_EDGE, 0, WORLD_SIZE - PARK_INNER_EDGE * 2, WORLD_SIZE);
    ctx.fillRect(0, PARK_INNER_EDGE, WORLD_SIZE, WORLD_SIZE - PARK_INNER_EDGE * 2);

    // Sidewalk outer border against grass
    ctx.strokeStyle = isNight ? '#1e293b' : '#94a3b8';
    ctx.lineWidth = 2;
    const cornerBoxes: [number, number, number, number][] = [
      [0, 0, PARK_INNER_EDGE, PARK_INNER_EDGE],
      [PARK_FAR_EDGE, 0, WORLD_SIZE - PARK_FAR_EDGE, PARK_INNER_EDGE],
      [0, PARK_FAR_EDGE, PARK_INNER_EDGE, WORLD_SIZE - PARK_FAR_EDGE],
      [PARK_FAR_EDGE, PARK_FAR_EDGE, WORLD_SIZE - PARK_FAR_EDGE, WORLD_SIZE - PARK_FAR_EDGE],
    ];
    for (const [bx, by, bw, bh] of cornerBoxes) {
      ctx.strokeRect(bx, by, bw, bh);
    }

    // Expansion joint lines on sidewalks
    ctx.strokeStyle = isNight ? 'rgba(15, 23, 42, 0.45)' : 'rgba(100, 116, 139, 0.32)';
    ctx.lineWidth = 1;
    for (let pos = 24; pos < WORLD_SIZE; pos += 36) {
      if (pos > PARK_INNER_EDGE && pos < PARK_FAR_EDGE) continue;
      // Vertical sidewalk joints (left & right of vertical road)
      ctx.beginPath();
      ctx.moveTo(PARK_INNER_EDGE, pos);
      ctx.lineTo(ROAD_MIN, pos);
      ctx.moveTo(ROAD_MAX, pos);
      ctx.lineTo(PARK_FAR_EDGE, pos);
      ctx.stroke();

      // Horizontal sidewalk joints (top & bottom of horizontal road)
      ctx.beginPath();
      ctx.moveTo(pos, PARK_INNER_EDGE);
      ctx.lineTo(pos, ROAD_MIN);
      ctx.moveTo(pos, ROAD_MAX);
      ctx.lineTo(pos, PARK_FAR_EDGE);
      ctx.stroke();
    }
  }

  private drawRoadsAndMarkings(ctx: CanvasRenderingContext2D, theme: SceneTheme): void {
    const isNight = theme === 'night';

    // Asphalt
    ctx.fillStyle = isNight ? '#141821' : '#2c333d';
    ctx.fillRect(ROAD_MIN, 0, ROAD_WIDTH, WORLD_SIZE);
    ctx.fillRect(0, ROAD_MIN, WORLD_SIZE, ROAD_WIDTH);

    // Subtle curb edges along asphalt
    ctx.strokeStyle = isNight ? '#475569' : '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    // Vertical road borders
    ctx.moveTo(ROAD_MIN, 0);
    ctx.lineTo(ROAD_MIN, ROAD_MIN);
    ctx.moveTo(ROAD_MAX, 0);
    ctx.lineTo(ROAD_MAX, ROAD_MIN);
    ctx.moveTo(ROAD_MIN, ROAD_MAX);
    ctx.lineTo(ROAD_MIN, WORLD_SIZE);
    ctx.moveTo(ROAD_MAX, ROAD_MAX);
    ctx.lineTo(ROAD_MAX, WORLD_SIZE);
    // Horizontal road borders
    ctx.moveTo(0, ROAD_MIN);
    ctx.lineTo(ROAD_MIN, ROAD_MIN);
    ctx.moveTo(0, ROAD_MAX);
    ctx.lineTo(ROAD_MIN, ROAD_MAX);
    ctx.moveTo(ROAD_MAX, ROAD_MIN);
    ctx.lineTo(WORLD_SIZE, ROAD_MIN);
    ctx.moveTo(ROAD_MAX, ROAD_MAX);
    ctx.lineTo(WORLD_SIZE, ROAD_MAX);
    ctx.stroke();

    // Double yellow center lines
    ctx.strokeStyle = isNight ? '#b45309' : '#f59e0b';
    ctx.lineWidth = 2;
    const drawDoubleLineV = (y1: number, y2: number) => {
      ctx.beginPath();
      ctx.moveTo(CENTER - 2.5, y1);
      ctx.lineTo(CENTER - 2.5, y2);
      ctx.moveTo(CENTER + 2.5, y1);
      ctx.lineTo(CENTER + 2.5, y2);
      ctx.stroke();
    };
    const drawDoubleLineH = (x1: number, x2: number) => {
      ctx.beginPath();
      ctx.moveTo(x1, CENTER - 2.5);
      ctx.lineTo(x2, CENTER - 2.5);
      ctx.moveTo(x1, CENTER + 2.5);
      ctx.lineTo(x2, CENTER + 2.5);
      ctx.stroke();
    };

    drawDoubleLineV(0, STOP_LINE_S - 6);
    drawDoubleLineV(WORLD_SIZE - STOP_LINE_S + 6, WORLD_SIZE);
    drawDoubleLineH(0, STOP_LINE_S - 6);
    drawDoubleLineH(WORLD_SIZE - STOP_LINE_S + 6, WORLD_SIZE);

    // Crosswalks (zebra stripes)
    ctx.fillStyle = isNight ? 'rgba(226, 232, 240, 0.72)' : 'rgba(248, 250, 252, 0.92)';
    const stripeWidth = 10;
    const stripeGap = 10;
    const cwThickness = CROSSWALK_NEAR_MAX - CROSSWALK_NEAR_MIN;

    // North & South crosswalks
    for (let x = ROAD_MIN + 8; x <= ROAD_MAX - 14; x += stripeWidth + stripeGap) {
      ctx.fillRect(x, CROSSWALK_NEAR_MIN, stripeWidth, cwThickness);
      ctx.fillRect(x, CROSSWALK_FAR_MIN, stripeWidth, cwThickness);
    }

    // West & East crosswalks
    for (let y = ROAD_MIN + 8; y <= ROAD_MAX - 14; y += stripeWidth + stripeGap) {
      ctx.fillRect(CROSSWALK_NEAR_MIN, y, cwThickness, stripeWidth);
      ctx.fillRect(CROSSWALK_FAR_MIN, y, cwThickness, stripeWidth);
    }

    // White Stop Lines
    ctx.fillStyle = isNight ? 'rgba(241, 245, 249, 0.78)' : '#f8fafc';
    // North approach stop line (left half of top road)
    ctx.fillRect(ROAD_MIN + 4, STOP_LINE_S - 3, LANE_OFFSET * 2 - 8, 5);
    // South approach stop line (right half of bottom road)
    ctx.fillRect(CENTER + 4, WORLD_SIZE - STOP_LINE_S - 2, LANE_OFFSET * 2 - 8, 5);
    // West approach stop line (bottom half of left road)
    ctx.fillRect(STOP_LINE_S - 3, CENTER + 4, 5, LANE_OFFSET * 2 - 8);
    // East approach stop line (top half of right road)
    ctx.fillRect(WORLD_SIZE - STOP_LINE_S - 2, ROAD_MIN + 4, 5, LANE_OFFSET * 2 - 8);

    // Painted lane directional arrows
    ctx.fillStyle = isNight ? 'rgba(226, 232, 240, 0.25)' : 'rgba(248, 250, 252, 0.42)';
    this.drawLaneArrow(ctx, CENTER - LANE_OFFSET, 175, Math.PI / 2); // N -> South
    this.drawLaneArrow(ctx, CENTER + LANE_OFFSET, 625, -Math.PI / 2); // S -> North
    this.drawLaneArrow(ctx, 175, CENTER + LANE_OFFSET, 0); // W -> East
    this.drawLaneArrow(ctx, 625, CENTER - LANE_OFFSET, Math.PI); // E -> West

    // Subtle intersection box corner ticks
    ctx.strokeStyle = isNight ? 'rgba(148, 163, 184, 0.14)' : 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(ROAD_MIN, ROAD_MIN, ROAD_WIDTH, ROAD_WIDTH);
    ctx.setLineDash([]);
  }

  private drawLaneArrow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(-14, -4);
    ctx.lineTo(4, -4);
    ctx.lineTo(4, -10);
    ctx.lineTo(18, 0);
    ctx.lineTo(4, 10);
    ctx.lineTo(4, 4);
    ctx.lineTo(-14, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawParkTrees(ctx: CanvasRenderingContext2D, theme: SceneTheme): void {
    const isNight = theme === 'night';

    for (const tree of PARK_TREES) {
      // Soft ground shadow
      ctx.fillStyle = isNight ? 'rgba(0, 0, 0, 0.35)' : 'rgba(15, 23, 42, 0.2)';
      ctx.beginPath();
      ctx.arc(tree.x + 5, tree.y + 6, tree.radius, 0, Math.PI * 2);
      ctx.fill();

      // Main canopy
      ctx.fillStyle = isNight ? '#1b432a' : tree.shade;
      ctx.beginPath();
      ctx.arc(tree.x, tree.y, tree.radius, 0, Math.PI * 2);
      ctx.fill();

      // Highlight cluster
      ctx.fillStyle = isNight ? 'rgba(52, 211, 153, 0.08)' : 'rgba(167, 243, 208, 0.22)';
      ctx.beginPath();
      ctx.arc(tree.x - tree.radius * 0.25, tree.y - tree.radius * 0.25, tree.radius * 0.52, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawHeadlightBeams(ctx: CanvasRenderingContext2D, vehicles: readonly Vehicle[]): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const car of vehicles) {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.angle);

      const frontX = car.length / 2;
      const beamLength = 128;
      const halfSpread = 28;

      const grad = ctx.createLinearGradient(frontX, 0, frontX + beamLength, 0);
      grad.addColorStop(0, 'rgba(254, 249, 195, 0.34)');
      grad.addColorStop(0.45, 'rgba(254, 243, 199, 0.14)');
      grad.addColorStop(1, 'rgba(254, 243, 199, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(frontX, -car.width * 0.32);
      ctx.lineTo(frontX + beamLength, -halfSpread);
      ctx.lineTo(frontX + beamLength, halfSpread);
      ctx.lineTo(frontX, car.width * 0.32);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }

    ctx.restore();
  }

  private drawVehicles(
    ctx: CanvasRenderingContext2D,
    vehicles: readonly Vehicle[],
    theme: SceneTheme,
    visualTime: number
  ): void {
    const isNight = theme === 'night';
    const blinkerOn = Math.floor(visualTime * 4) % 2 === 0;

    for (const car of vehicles) {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.angle);

      const halfL = car.length / 2;
      const halfW = car.width / 2;

      // Ground shadow
      ctx.fillStyle = isNight ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.28)';
      this.fillRoundedRect(ctx, -halfL + 2, -halfW + 3, car.length, car.width, 6);

      if (car.kind === 'truck') {
        this.drawTruckBody(ctx, car, halfL, halfW, isNight);
      } else if (car.kind === 'bus') {
        this.drawBusBody(ctx, car, halfL, halfW, isNight);
      } else {
        this.drawLightVehicleBody(ctx, car, halfL, halfW);
      }

      // Headlights
      ctx.fillStyle = isNight ? '#fef9c3' : '#f8fafc';
      ctx.fillRect(halfL - 2.5, -halfW + 3, 2.5, 4.5);
      ctx.fillRect(halfL - 2.5, halfW - 7.5, 2.5, 4.5);

      // Tail / Brake lights
      const brakeGlow = car.isBraking;
      if (brakeGlow || isNight) {
        if (brakeGlow) {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.55)';
          ctx.beginPath();
          ctx.arc(-halfL, -halfW + 5, 7, 0, Math.PI * 2);
          ctx.arc(-halfL, halfW - 5, 7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = brakeGlow ? '#ff2d2d' : '#991b1b';
      } else {
        ctx.fillStyle = '#7f1d1d';
      }
      ctx.fillRect(-halfL, -halfW + 3, 2.5, 4.5);
      ctx.fillRect(-halfL, halfW - 7.5, 2.5, 4.5);

      // Blinking amber right turn signals
      if (car.turnSignalActive && blinkerOn) {
        const glowRadius = isNight ? 9 : 6.5;
        const glowAlpha = isNight ? 0.72 : 0.48;
        for (const bx of [halfL - 2, -halfL + 1.5]) {
          const by = halfW - 2.5;
          const grad = ctx.createRadialGradient(bx, by, 1, bx, by, glowRadius);
          grad.addColorStop(0, `rgba(250, 204, 21, ${glowAlpha})`);
          grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(bx, by, glowRadius, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }
  }

  private drawLightVehicleBody(
    ctx: CanvasRenderingContext2D,
    car: Vehicle,
    halfL: number,
    halfW: number
  ): void {
    // Side mirrors
    ctx.fillStyle = car.color;
    ctx.fillRect(halfL * 0.18, -halfW - 2, 4, 3);
    ctx.fillRect(halfL * 0.18, halfW - 1, 4, 3);

    // Main chassis
    ctx.fillStyle = car.color;
    this.fillRoundedRect(ctx, -halfL, -halfW, car.length, car.width, 6);

    // Subtle chassis outline
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = 1;
    this.strokeRoundedRect(ctx, -halfL, -halfW, car.length, car.width, 6);

    // Cabin / glass
    ctx.fillStyle = '#0f172a';
    if (car.kind === 'van') {
      // Large front windshield + slight roof ribs
      this.fillRoundedRect(ctx, halfL * 0.18, -halfW + 3, halfL * 0.56, car.width - 6, 3);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(-halfL + 5, -halfW + 4, car.length * 0.5, 2);
      ctx.fillRect(-halfL + 5, halfW - 6, car.length * 0.5, 2);
    } else {
      // Front & rear glass + roof
      this.fillRoundedRect(ctx, -halfL * 0.55, -halfW + 3, car.length * 0.62, car.width - 6, 4);
      ctx.fillStyle = car.color;
      this.fillRoundedRect(ctx, -halfL * 0.32, -halfW + 4.5, car.length * 0.34, car.width - 9, 2.5);
    }

    // Taxi roof sign
    if (car.kind === 'taxi') {
      ctx.fillStyle = '#fef08a';
      this.fillRoundedRect(ctx, -4, -5, 8, 10, 2);
      ctx.strokeStyle = '#854d0e';
      ctx.lineWidth = 0.8;
      this.strokeRoundedRect(ctx, -4, -5, 8, 10, 2);
    }
  }

  private drawTruckBody(
    ctx: CanvasRenderingContext2D,
    car: Vehicle,
    halfL: number,
    halfW: number,
    isNight: boolean
  ): void {
    const cargoLen = car.length * 0.68;
    const gapLen = 4;
    const cabLen = car.length - cargoLen - gapLen;
    const cabStart = halfL - cabLen;

    // Dark chassis coupler under the gap between cargo box and cab
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-halfL + cargoLen - 2, -halfW + 5, gapLen + 4, car.width - 10);

    // Rear cargo box (baú)
    ctx.fillStyle = '#f1f5f9';
    this.fillRoundedRect(ctx, -halfL, -halfW, cargoLen, car.width, 3);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.1;
    this.strokeRoundedRect(ctx, -halfL, -halfW, cargoLen, car.width, 3);

    // Longitudinal cargo roof ribs
    ctx.fillStyle = '#cbd5e1';
    for (let ry = -halfW + 5; ry <= halfW - 6; ry += 6) {
      ctx.fillRect(-halfL + 4, ry, cargoLen - 8, 2);
    }

    // Amber side clearance lights on cargo box at night
    if (isNight) {
      ctx.fillStyle = '#facc15';
      for (const lx of [-halfL + 8, -halfL + cargoLen - 10]) {
        ctx.fillRect(lx, -halfW + 0.5, 3, 1.5);
        ctx.fillRect(lx, halfW - 2, 3, 1.5);
      }
    }

    // Side mirrors on cab
    ctx.fillStyle = car.color;
    ctx.fillRect(halfL - 7, -halfW - 2.5, 4, 3);
    ctx.fillRect(halfL - 7, halfW - 0.5, 4, 3);

    // Front cab
    ctx.fillStyle = car.color;
    this.fillRoundedRect(ctx, cabStart, -halfW + 1.5, cabLen, car.width - 3, 5);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
    ctx.lineWidth = 1;
    this.strokeRoundedRect(ctx, cabStart, -halfW + 1.5, cabLen, car.width - 3, 5);

    // Wide panoramic cab windshield
    ctx.fillStyle = '#0f172a';
    this.fillRoundedRect(ctx, cabStart + cabLen * 0.42, -halfW + 4, cabLen * 0.42, car.width - 8, 2.5);
  }

  private drawBusBody(
    ctx: CanvasRenderingContext2D,
    car: Vehicle,
    halfL: number,
    halfW: number,
    isNight: boolean
  ): void {
    // Side mirrors near front
    ctx.fillStyle = car.color;
    ctx.fillRect(halfL - 8, -halfW - 2.5, 4.5, 3);
    ctx.fillRect(halfL - 8, halfW - 0.5, 4.5, 3);

    // Full-length bus body
    ctx.fillStyle = car.color;
    this.fillRoundedRect(ctx, -halfL, -halfW, car.length, car.width, 6);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
    ctx.lineWidth = 1.1;
    this.strokeRoundedRect(ctx, -halfL, -halfW, car.length, car.width, 6);

    // Front panoramic windshield & rear glass
    ctx.fillStyle = '#0f172a';
    this.fillRoundedRect(ctx, halfL - 12, -halfW + 3.5, 8.5, car.width - 7, 2.5);
    this.fillRoundedRect(ctx, -halfL + 3.5, -halfW + 4.5, 4.5, car.width - 9, 2);

    // Slim side window bands along both sides
    ctx.fillRect(-halfL + 11, -halfW + 1.5, car.length - 26, 2.4);
    ctx.fillRect(-halfL + 11, halfW - 3.9, car.length - 26, 2.4);

    // Subtle lighter roof panel
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    this.fillRoundedRect(ctx, -halfL + 12, -halfW + 5.5, car.length - 27, car.width - 11, 3);

    // 2 rooftop A/C units
    for (const acX of [-halfL + 22, 6]) {
      ctx.fillStyle = '#e2e8f0';
      this.fillRoundedRect(ctx, acX, -halfW + 8, 15, car.width - 16, 2);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 0.8;
      this.strokeRoundedRect(ctx, acX, -halfW + 8, 15, car.width - 16, 2);
      ctx.fillStyle = '#475569';
      ctx.fillRect(acX + 3, -halfW + 10, 9, 1.5);
      ctx.fillRect(acX + 3, halfW - 11.5, 9, 1.5);
    }

    // Amber roof clearance markers at night
    if (isNight) {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(halfL - 5, -halfW + 6, 2, 2);
      ctx.fillRect(halfL - 5, halfW - 8, 2, 2);
    }
  }

  private drawPedestrians(
    ctx: CanvasRenderingContext2D,
    pedestrians: readonly Pedestrian[]
  ): void {
    for (const ped of pedestrians) {
      ctx.save();
      ctx.translate(ped.x, ped.y);
      ctx.rotate(ped.angle);

      const stride = ped.lifecycle === 'waiting' ? 0 : Math.sin(ped.walkPhase) * 3.5;

      // Shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.beginPath();
      ctx.arc(1, 2, 6.5, 0, Math.PI * 2);
      ctx.fill();

      // Swinging arms / shoulders
      ctx.fillStyle = ped.shirtColor;
      this.fillRoundedRect(ctx, -3 + stride * 0.35, -6, 6, 3.2, 1.5);
      this.fillRoundedRect(ctx, -3 - stride * 0.35, 2.8, 6, 3.2, 1.5);

      // Torso
      this.fillRoundedRect(ctx, -3.5, -4.5, 7, 9, 3);

      // Head
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(1.5, 0, 3.6, 0, Math.PI * 2);
      ctx.fill();

      // Hair cap
      ctx.fillStyle = ped.hairColor;
      ctx.beginPath();
      ctx.arc(0.4, 0, 3.3, Math.PI * 0.55, Math.PI * 1.45);
      ctx.fill();

      ctx.restore();
    }
  }

  private drawStreetlightPools(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const lamps: [number, number][] = [
      [PARK_INNER_EDGE + 4, PARK_INNER_EDGE + 4],
      [PARK_FAR_EDGE - 4, PARK_INNER_EDGE + 4],
      [PARK_INNER_EDGE + 4, PARK_FAR_EDGE - 4],
      [PARK_FAR_EDGE - 4, PARK_FAR_EDGE - 4],
    ];

    for (const [lx, ly] of lamps) {
      const grad = ctx.createRadialGradient(lx, ly, 4, lx, ly, 125);
      grad.addColorStop(0, 'rgba(255, 224, 150, 0.24)');
      grad.addColorStop(0.5, 'rgba(255, 200, 110, 0.08)');
      grad.addColorStop(1, 'rgba(255, 190, 90, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(lx, ly, 125, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawTrafficLights(
    ctx: CanvasRenderingContext2D,
    snapshot: ControllerSnapshot,
    theme: SceneTheme
  ): void {
    const isNight = theme === 'night';

    for (const layout of SIGNAL_LAYOUTS) {
      const lightState = snapshot.signals[layout.direction];

      // Mast arm connecting corner toward lane
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(layout.armStartX, layout.armStartY);
      ctx.lineTo(layout.armEndX, layout.armEndY);
      ctx.stroke();

      const w = layout.horizontal ? 68 : 26;
      const h = layout.horizontal ? 26 : 68;
      const left = layout.x - w / 2;
      const top = layout.y - h / 2;

      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      this.fillRoundedRect(ctx, left + 2, top + 3, w, h, 8);

      // Housing body
      ctx.fillStyle = '#0f172a';
      this.fillRoundedRect(ctx, left, top, w, h, 8);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      this.strokeRoundedRect(ctx, left, top, w, h, 8);

      // 3 LEDs (R, Y, G)
      const offsets = [-20, 0, 20];
      const colors: [keyof LightColorState, string, string][] = [
        ['red', '#ef4444', 'rgba(239, 68, 68,'],
        ['yellow', '#facc15', 'rgba(250, 204, 21,'],
        ['green', '#22c55e', 'rgba(34, 197, 94,'],
      ];

      colors.forEach(([key, activeHex, glowPrefix], index) => {
        const cx = layout.horizontal ? layout.x + offsets[index] : layout.x;
        const cy = layout.horizontal ? layout.y : layout.y + offsets[index];
        const isOn = lightState[key];

        // LED socket
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(cx, cy, 7.5, 0, Math.PI * 2);
        ctx.fill();

        if (isOn) {
          // Outer bloom
          const bloomRadius = isNight ? 28 : 19;
          const bloomAlpha = isNight ? 0.72 : 0.48;
          const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, bloomRadius);
          grad.addColorStop(0, `${glowPrefix} ${bloomAlpha})`);
          grad.addColorStop(1, `${glowPrefix} 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, bloomRadius, 0, Math.PI * 2);
          ctx.fill();

          // Lit bulb
          ctx.fillStyle = activeHex;
          ctx.beginPath();
          ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
          ctx.fill();

          // Hot center highlight
          ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
          ctx.beginPath();
          ctx.arc(cx - 1.5, cy - 1.5, 2.2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = '#090d16';
          ctx.beginPath();
          ctx.arc(cx, cy, 6, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      // Direction badge label (N / E / S / W)
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const labelX = layout.horizontal ? layout.x : layout.x;
      const labelY = layout.horizontal ? top - 9 : top - 9;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      this.fillRoundedRect(ctx, labelX - 9, labelY - 7, 18, 13, 4);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(layout.direction, labelX, labelY);
    }
  }

  private drawPedestrianHeadsAndButtons(
    ctx: CanvasRenderingContext2D,
    snapshot: ControllerSnapshot,
    theme: SceneTheme,
    visualTime: number
  ): void {
    const isNight = theme === 'night';
    const pedState = snapshot.pedestrianState;
    const flashVisible = Math.floor(visualTime * 4) % 2 === 0;
    const isWalkLit =
      pedState === 'WALK' || (pedState === 'FLASHING' && flashVisible);

    const isCautionBlink = snapshot.mode === 'night_blink';
    const isCautionLit = snapshot.phase === 'NIGHT_BLINK_ON';

    // Pedestrian signal heads on the 4 corners
    for (const head of PEDESTRIAN_HEADS) {
      ctx.fillStyle = '#0f172a';
      this.fillRoundedRect(ctx, head.x - 10, head.y - 10, 20, 20, 5);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.2;
      this.strokeRoundedRect(ctx, head.x - 10, head.y - 10, 20, 20, 5);

      if (isCautionBlink) {
        if (isCautionLit) {
          this.drawPedSignalGlow(ctx, head.x, head.y, 'rgba(250, 204, 21,', isNight);
          this.drawWalkingIcon(ctx, head.x, head.y, '#facc15');
        }
      } else if (pedState === 'DONT_WALK') {
        this.drawPedSignalGlow(ctx, head.x, head.y, 'rgba(239, 68, 68,', isNight);
        this.drawStandingIcon(ctx, head.x, head.y, '#ef4444');
      } else if (isWalkLit) {
        this.drawPedSignalGlow(ctx, head.x, head.y, 'rgba(34, 197, 94,', isNight);
        this.drawWalkingIcon(ctx, head.x, head.y, '#22c55e');
      }
    }

    // Clickable corner yellow pedestrian push-button boxes
    const pulse = 0.55 + 0.45 * Math.sin(visualTime * 6);
    for (const btn of PEDESTRIAN_BUTTONS) {
      if (snapshot.pedestrianRequested) {
        const ringRadius = 17 + pulse * 4;
        const grad = ctx.createRadialGradient(btn.x, btn.y, 4, btn.x, btn.y, ringRadius);
        grad.addColorStop(0, 'rgba(250, 204, 21, 0.7)');
        grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(btn.x, btn.y, ringRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Yellow housing
      ctx.fillStyle = '#eab308';
      this.fillRoundedRect(ctx, btn.x - 9, btn.y - 9, 18, 18, 5);
      ctx.strokeStyle = '#713f12';
      ctx.lineWidth = 1.4;
      this.strokeRoundedRect(ctx, btn.x - 9, btn.y - 9, 18, 18, 5);

      // Tactile metal button
      ctx.fillStyle = snapshot.pedestrianRequested ? '#fef08a' : '#1e293b';
      ctx.beginPath();
      ctx.arc(btn.x, btn.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Tiny LED indicator dot
      ctx.fillStyle = snapshot.pedestrianRequested
        ? '#22c55e'
        : pedState !== 'DONT_WALK'
          ? '#38bdf8'
          : '#94a3b8';
      ctx.beginPath();
      ctx.arc(btn.x, btn.y - 5.5, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawPedSignalGlow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rgbaPrefix: string,
    isNight: boolean
  ): void {
    const r = isNight ? 20 : 14;
    const alpha = isNight ? 0.55 : 0.35;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, `${rgbaPrefix} ${alpha})`);
    grad.addColorStop(1, `${rgbaPrefix} 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawStandingIcon(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string
  ): void {
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    // Head
    ctx.beginPath();
    ctx.arc(x, y - 4.5, 1.8, 0, Math.PI * 2);
    ctx.fill();
    // Body & legs
    ctx.beginPath();
    ctx.moveTo(x, y - 2.5);
    ctx.lineTo(x, y + 2);
    ctx.moveTo(x - 3, y - 0.5);
    ctx.lineTo(x + 3, y - 0.5);
    ctx.moveTo(x, y + 2);
    ctx.lineTo(x - 2, y + 6);
    ctx.moveTo(x, y + 2);
    ctx.lineTo(x + 2, y + 6);
    ctx.stroke();
  }

  private drawWalkingIcon(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string
  ): void {
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    // Head
    ctx.beginPath();
    ctx.arc(x + 0.5, y - 4.5, 1.8, 0, Math.PI * 2);
    ctx.fill();
    // Stride
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y - 2.5);
    ctx.lineTo(x - 0.5, y + 2);
    ctx.moveTo(x - 2.5, y - 0.5);
    ctx.lineTo(x + 3.5, y + 0.5);
    ctx.moveTo(x - 0.5, y + 2);
    ctx.lineTo(x - 3.2, y + 6);
    ctx.moveTo(x - 0.5, y + 2);
    ctx.lineTo(x + 3.2, y + 5.8);
    ctx.stroke();
  }

  public getPedestrianSignalLabel(state: PedestrianSignalState): string {
    switch (state) {
      case 'WALK':
        return 'Travessia Liberada';
      case 'FLASHING':
        return 'Atenção: Encerrando';
      case 'DONT_WALK':
        return 'Aguarde';
    }
  }

  private fillRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  private strokeRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.stroke();
  }
}
