import {
  decodeRegisterAX,
  IntersectionSignals,
  MASK_ALL_OFF,
  MASK_ALL_RED,
  MASK_ALL_YELLOW,
  MASK_EW_YELLOW,
  MASK_NS_YELLOW,
  MASK_TRANSITION_1,
  MASK_TRANSITION_2,
  MASK_TRANSITION_3,
  MASK_TRANSITION_4,
} from './protocol8086';

export type ControllerMode = 'realistic' | '8086' | 'night_blink' | 'emergency';

export type PedestrianSignalState = 'DONT_WALK' | 'WALK' | 'FLASHING';

export type VehicleAxis = 'NS' | 'EW';

export type PhaseId =
  | 'NS_GREEN'
  | 'NS_YELLOW'
  | 'ALL_RED_TO_EW'
  | 'EW_GREEN'
  | 'EW_YELLOW'
  | 'ALL_RED_TO_NS'
  | 'INIT_ALL_RED'
  | 'TRANSITION_1'
  | 'TRANSITION_2'
  | 'TRANSITION_3'
  | 'TRANSITION_4'
  | 'CYCLE_ALL_RED'
  | 'PEDESTRIAN_WALK'
  | 'PEDESTRIAN_CLEAR'
  | 'NIGHT_BLINK_ON'
  | 'NIGHT_BLINK_OFF'
  | 'EMERGENCY_ALL_RED';

export interface StepOptions {
  hasWaitingPedestrians?: boolean;
}

export interface ControllerSnapshot {
  mode: ControllerMode;
  phase: PhaseId;
  phaseLabel: string;
  phaseDuration: number;
  remaining: number;
  elapsed: number;
  registerAX: number;
  signals: IntersectionSignals;
  pedestrianState: PedestrianSignalState;
  pedestrianRequested: boolean;
  autoPedestrian: boolean;
  nextVehicleAxis: VehicleAxis;
  completedCycles: number;
  totalTime: number;
}

interface PhaseDefinition {
  label: string;
  duration: number;
  mask: number;
}

const PHASE_DEFINITIONS: Record<PhaseId, PhaseDefinition> = {
  NS_GREEN: { label: 'Norte/Sul Verde', duration: 18, mask: MASK_TRANSITION_1 },
  NS_YELLOW: { label: 'Norte/Sul Amarelo', duration: 3.5, mask: MASK_NS_YELLOW },
  ALL_RED_TO_EW: { label: 'Segurança (All-Red)', duration: 1.5, mask: MASK_ALL_RED },
  EW_GREEN: { label: 'Leste/Oeste Verde', duration: 18, mask: MASK_TRANSITION_3 },
  EW_YELLOW: { label: 'Leste/Oeste Amarelo', duration: 3.5, mask: MASK_EW_YELLOW },
  ALL_RED_TO_NS: { label: 'Segurança (All-Red)', duration: 1.5, mask: MASK_ALL_RED },

  INIT_ALL_RED: { label: '8086: All-Red Inicial', duration: 5, mask: MASK_ALL_RED },
  TRANSITION_1: { label: '8086: Transition 1 (N/S Verde)', duration: 120, mask: MASK_TRANSITION_1 },
  TRANSITION_2: { label: '8086: Transition 2 (+4 Amarelos)', duration: 60, mask: MASK_TRANSITION_2 },
  TRANSITION_3: { label: '8086: Transition 3 (L/O Verde)', duration: 120, mask: MASK_TRANSITION_3 },
  TRANSITION_4: { label: '8086: Transition 4 (+4 Amarelos)', duration: 60, mask: MASK_TRANSITION_4 },
  CYCLE_ALL_RED: { label: '8086: All-Red Fim de Ciclo', duration: 5, mask: MASK_ALL_RED },

  PEDESTRIAN_WALK: { label: 'Travessia de Pedestres', duration: 10, mask: MASK_ALL_RED },
  PEDESTRIAN_CLEAR: { label: 'Liberação de Pedestres', duration: 2, mask: MASK_ALL_RED },

  NIGHT_BLINK_ON: { label: 'Amarelo Intermitente (ON)', duration: 0.7, mask: MASK_ALL_YELLOW },
  NIGHT_BLINK_OFF: { label: 'Amarelo Intermitente (OFF)', duration: 0.7, mask: MASK_ALL_OFF },

  EMERGENCY_ALL_RED: { label: 'Emergência (All-Red)', duration: 0, mask: MASK_ALL_RED },
};

const PEDESTRIAN_WALK_SOLID_SECONDS = 7;

export class TrafficController {
  private mode: ControllerMode;
  private phase!: PhaseId;
  private phaseDuration!: number;
  private remaining!: number;
  private elapsed!: number;
  private pedestrianRequested = false;
  private autoPedestrian = true;
  private pedestrianServedInCycle = false;
  private nextVehicleAxis: VehicleAxis = 'NS';
  private completedCycles = 0;
  private totalTime = 0;

  constructor(initialMode: ControllerMode = 'realistic') {
    this.mode = initialMode;
    this.enterInitialPhaseForMode(initialMode);
  }

  public setMode(mode: ControllerMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.pedestrianRequested = false;
    this.pedestrianServedInCycle = false;
    this.nextVehicleAxis = 'NS';
    this.enterInitialPhaseForMode(mode);
  }

  public setAutoPedestrian(enabled: boolean): void {
    this.autoPedestrian = enabled;
  }

  public isAutoPedestrianEnabled(): boolean {
    return this.autoPedestrian;
  }

  public reset(): void {
    this.pedestrianRequested = false;
    this.pedestrianServedInCycle = false;
    this.nextVehicleAxis = 'NS';
    this.completedCycles = 0;
    this.totalTime = 0;
    this.enterInitialPhaseForMode(this.mode);
  }

  public requestPedestrianCrossing(): boolean {
    if (this.mode !== 'realistic' && this.mode !== '8086') {
      return false;
    }
    if (this.phase === 'PEDESTRIAN_WALK') {
      return false;
    }

    this.pedestrianRequested = true;

    if (this.isGreenPhase(this.phase) && this.remaining > 4) {
      const targetRemaining = Math.max(3, 5 - this.elapsed);
      if (targetRemaining < this.remaining) {
        this.remaining = targetRemaining;
        this.phaseDuration = this.elapsed + this.remaining;
      }
    }

    return true;
  }

  public skipPhase(): void {
    if (this.phase === 'EMERGENCY_ALL_RED') {
      return;
    }
    this.remaining = 0;
    this.advancePhase(false);
  }

  public step(dtSeconds: number, options?: StepOptions): void {
    if (dtSeconds <= 0 || !Number.isFinite(dtSeconds)) {
      return;
    }

    const hasWaitingPedestrians = options?.hasWaitingPedestrians ?? false;
    this.totalTime += dtSeconds;

    if (this.phase === 'EMERGENCY_ALL_RED') {
      this.elapsed += dtSeconds;
      return;
    }

    let left = dtSeconds;
    while (left > 0) {
      if (left < this.remaining) {
        this.remaining -= left;
        this.elapsed += left;
        left = 0;
      } else {
        left -= this.remaining;
        this.remaining = 0;
        this.advancePhase(hasWaitingPedestrians);
      }
    }
  }

  public getSnapshot(): ControllerSnapshot {
    const def = PHASE_DEFINITIONS[this.phase];
    const registerAX = def.mask;

    return {
      mode: this.mode,
      phase: this.phase,
      phaseLabel: def.label,
      phaseDuration: this.phaseDuration,
      remaining: this.remaining,
      elapsed: this.elapsed,
      registerAX,
      signals: decodeRegisterAX(registerAX),
      pedestrianState: this.computePedestrianState(),
      pedestrianRequested: this.pedestrianRequested,
      autoPedestrian: this.autoPedestrian,
      nextVehicleAxis: this.nextVehicleAxis,
      completedCycles: this.completedCycles,
      totalTime: this.totalTime,
    };
  }

  private enterInitialPhaseForMode(mode: ControllerMode): void {
    switch (mode) {
      case 'realistic':
        this.enterPhase('NS_GREEN');
        break;
      case '8086':
        this.enterPhase('INIT_ALL_RED');
        break;
      case 'night_blink':
        this.enterPhase('NIGHT_BLINK_ON');
        break;
      case 'emergency':
        this.enterPhase('EMERGENCY_ALL_RED');
        break;
    }
  }

  private enterPhase(phase: PhaseId): void {
    const def = PHASE_DEFINITIONS[phase];
    this.phase = phase;
    this.phaseDuration = def.duration;
    this.remaining = def.duration;
    this.elapsed = 0;

    if (phase === 'PEDESTRIAN_WALK') {
      this.pedestrianRequested = false;
      this.pedestrianServedInCycle = true;
    } else if (phase === 'NS_GREEN') {
      this.pedestrianServedInCycle = false;
    }
  }

  private isGreenPhase(phase: PhaseId): boolean {
    return (
      phase === 'NS_GREEN' ||
      phase === 'EW_GREEN' ||
      phase === 'TRANSITION_1' ||
      phase === 'TRANSITION_3'
    );
  }

  private computePedestrianState(): PedestrianSignalState {
    if (this.phase !== 'PEDESTRIAN_WALK') {
      return 'DONT_WALK';
    }
    return this.elapsed < PEDESTRIAN_WALK_SOLID_SECONDS ? 'WALK' : 'FLASHING';
  }

  private advancePhase(hasWaitingPedestrians: boolean): void {
    switch (this.phase) {
      // Realistic mode transitions
      case 'NS_GREEN':
        this.enterPhase('NS_YELLOW');
        break;
      case 'NS_YELLOW':
        this.nextVehicleAxis = 'EW';
        if (this.pedestrianRequested) {
          this.enterPhase('PEDESTRIAN_WALK');
        } else {
          this.enterPhase('ALL_RED_TO_EW');
        }
        break;
      case 'ALL_RED_TO_EW':
        this.nextVehicleAxis = 'EW';
        if (this.pedestrianRequested) {
          this.enterPhase('PEDESTRIAN_WALK');
        } else {
          this.enterPhase('EW_GREEN');
        }
        break;
      case 'EW_GREEN':
        this.enterPhase('EW_YELLOW');
        break;
      case 'EW_YELLOW': {
        this.nextVehicleAxis = 'NS';
        const shouldAutoCross =
          this.autoPedestrian && hasWaitingPedestrians && !this.pedestrianServedInCycle;
        if (this.pedestrianRequested || shouldAutoCross) {
          this.enterPhase('PEDESTRIAN_WALK');
        } else {
          this.enterPhase('ALL_RED_TO_NS');
        }
        break;
      }
      case 'ALL_RED_TO_NS':
        this.nextVehicleAxis = 'NS';
        if (this.pedestrianRequested) {
          this.enterPhase('PEDESTRIAN_WALK');
        } else {
          this.completedCycles += 1;
          this.enterPhase('NS_GREEN');
        }
        break;

      // 8086 faithful mode transitions
      case 'INIT_ALL_RED':
        this.nextVehicleAxis = 'NS';
        if (this.pedestrianRequested) {
          this.enterPhase('PEDESTRIAN_WALK');
        } else {
          this.enterPhase('TRANSITION_1');
        }
        break;
      case 'TRANSITION_1':
        this.enterPhase('TRANSITION_2');
        break;
      case 'TRANSITION_2':
        this.nextVehicleAxis = 'EW';
        if (this.pedestrianRequested) {
          this.enterPhase('PEDESTRIAN_WALK');
        } else {
          this.enterPhase('TRANSITION_3');
        }
        break;
      case 'TRANSITION_3':
        this.enterPhase('TRANSITION_4');
        break;
      case 'TRANSITION_4':
        this.nextVehicleAxis = 'NS';
        if (this.pedestrianRequested) {
          this.enterPhase('PEDESTRIAN_WALK');
        } else {
          this.enterPhase('CYCLE_ALL_RED');
        }
        break;
      case 'CYCLE_ALL_RED':
        this.nextVehicleAxis = 'NS';
        if (this.pedestrianRequested) {
          this.enterPhase('PEDESTRIAN_WALK');
        } else {
          this.completedCycles += 1;
          this.enterPhase('TRANSITION_1');
        }
        break;

      // Shared pedestrian phases
      case 'PEDESTRIAN_WALK':
        this.enterPhase('PEDESTRIAN_CLEAR');
        break;
      case 'PEDESTRIAN_CLEAR':
        if (this.mode === '8086') {
          if (this.nextVehicleAxis === 'NS') {
            this.completedCycles += 1;
            this.enterPhase('TRANSITION_1');
          } else {
            this.enterPhase('TRANSITION_3');
          }
        } else {
          if (this.nextVehicleAxis === 'NS') {
            this.completedCycles += 1;
            this.enterPhase('NS_GREEN');
          } else {
            this.enterPhase('EW_GREEN');
          }
        }
        break;

      // Night blink mode
      case 'NIGHT_BLINK_ON':
        this.enterPhase('NIGHT_BLINK_OFF');
        break;
      case 'NIGHT_BLINK_OFF':
        this.enterPhase('NIGHT_BLINK_ON');
        break;

      case 'EMERGENCY_ALL_RED':
        break;
    }
  }
}
