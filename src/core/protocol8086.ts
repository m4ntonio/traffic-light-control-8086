export type Direction = 'N' | 'E' | 'S' | 'W';

export type SignalColor = 'red' | 'yellow' | 'green';

export interface LightColorState {
  red: boolean;
  yellow: boolean;
  green: boolean;
}

export type IntersectionSignals = Record<Direction, LightColorState>;

export interface RegisterBitInfo {
  bit: number;
  label: string;
  direction: Direction | null;
  color: SignalColor | null;
  active: boolean;
}

export const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'] as const;

const DIRECTION_BIT_OFFSET: Record<Direction, number> = {
  N: 0,
  E: 3,
  S: 6,
  W: 9,
};

/** Exact 12-bit port 4 (AX register) bitmasks from Project #6 - Traffic Light Control.asm */
export const MASK_ALL_RED = 0x0249;
export const MASK_TRANSITION_1 = 0x030c; // N/S Green, E/W Red
export const MASK_TRANSITION_2 = 0x079e; // N/S Green+Yellow, E/W Red+Yellow
export const MASK_TRANSITION_3 = 0x0861; // E/W Green, N/S Red
export const MASK_TRANSITION_4 = 0x0cf3; // E/W Green+Yellow, N/S Red+Yellow

/** Realistic mode & auxiliary masks */
export const MASK_NS_YELLOW = 0x028a; // N/S Yellow, E/W Red
export const MASK_EW_YELLOW = 0x0451; // E/W Yellow, N/S Red
export const MASK_ALL_YELLOW = 0x0492; // All Yellow
export const MASK_ALL_OFF = 0x0000;

/**
 * Encodes a 4-way signal state into the 16-bit AX register format used on I/O port 4.
 * Bits 0..2 = N, 3..5 = E, 6..8 = S, 9..11 = W (R, Y, G in each 3-bit group).
 */
export function encodeSignals(signals: IntersectionSignals): number {
  let ax = 0;
  for (const dir of DIRECTIONS) {
    const offset = DIRECTION_BIT_OFFSET[dir];
    const light = signals[dir];
    if (light.red) ax |= 1 << offset;
    if (light.yellow) ax |= 1 << (offset + 1);
    if (light.green) ax |= 1 << (offset + 2);
  }
  return ax & 0x0fff;
}

/**
 * Decodes a 16-bit AX register value into individual R/Y/G LED states per direction.
 */
export function decodeRegisterAX(ax: number): IntersectionSignals {
  const masked = ax & 0xffff;
  return {
    N: decodeDirectionBits(masked, DIRECTION_BIT_OFFSET.N),
    E: decodeDirectionBits(masked, DIRECTION_BIT_OFFSET.E),
    S: decodeDirectionBits(masked, DIRECTION_BIT_OFFSET.S),
    W: decodeDirectionBits(masked, DIRECTION_BIT_OFFSET.W),
  };
}

function decodeDirectionBits(ax: number, offset: number): LightColorState {
  return {
    red: ((ax >> offset) & 1) === 1,
    yellow: ((ax >> (offset + 1)) & 1) === 1,
    green: ((ax >> (offset + 2)) & 1) === 1,
  };
}

/** Formats AX as 4-digit uppercase hexadecimal, e.g. `0x030C`. */
export function formatHex16(ax: number): string {
  return `0x${(ax & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

/** Formats AX as 16-bit underscore-grouped binary, e.g. `0000_0011_0000_1100`. */
export function formatBinary16(ax: number): string {
  const bin = (ax & 0xffff).toString(2).padStart(16, '0');
  return `${bin.slice(0, 4)}_${bin.slice(4, 8)}_${bin.slice(8, 12)}_${bin.slice(12, 16)}`;
}

const COLOR_BY_SLOT: readonly SignalColor[] = ['red', 'yellow', 'green'] as const;

/**
 * Returns metadata for all 16 bits of AX from MSB (15 / F) down to LSB (0),
 * ready for rendering in the 8086 register inspector UI.
 */
export function getBitInfo(ax: number): RegisterBitInfo[] {
  const masked = ax & 0xffff;
  const result: RegisterBitInfo[] = [];

  for (let bit = 15; bit >= 0; bit--) {
    const active = ((masked >> bit) & 1) === 1;
    if (bit >= 12) {
      result.push({
        bit,
        label: bit.toString(16).toUpperCase(),
        direction: null,
        color: null,
        active,
      });
      continue;
    }

    const dirIndex = Math.floor(bit / 3);
    const slot = bit % 3;
    const direction = DIRECTIONS[dirIndex];
    const color = COLOR_BY_SLOT[slot];

    result.push({
      bit,
      label: bit.toString(16).toUpperCase(),
      direction,
      color,
      active,
    });
  }

  return result;
}
