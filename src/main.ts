import './styles.css';
import {
  formatBinary16,
  formatHex16,
  getBitInfo,
} from './core/protocol8086';
import {
  ControllerMode,
  ControllerSnapshot,
  TrafficController,
} from './core/trafficController';
import { CanvasRenderer, SceneTheme } from './render/canvasRenderer';
import { isPointOnPedestrianButton, WORLD_SIZE } from './simulation/geometry';
import { TrafficDensity, TrafficWorld } from './simulation/trafficWorld';

const MAX_FRAME_DT = 0.05;
const MAX_PHYSICS_SUBSTEP = 0.05;

function requireElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required DOM element #${id}`);
  }
  return el as T;
}

const canvas = requireElement<HTMLCanvasElement>('traffic-canvas');
const phaseIndicatorDot = requireElement<HTMLElement>('phase-indicator-dot');
const overlayPhaseName = requireElement<HTMLElement>('overlay-phase-name');
const overlayCountdown = requireElement<HTMLElement>('overlay-countdown');
const overlayThemeBtn = requireElement<HTMLButtonElement>('overlay-theme-btn');
const themeQuickBtn = requireElement<HTMLButtonElement>('theme-quick-btn');
const themeQuickIcon = requireElement<HTMLElement>('theme-quick-icon');
const themeQuickLabel = requireElement<HTMLElement>('theme-quick-label');

const pedestrianBtn = requireElement<HTMLButtonElement>('pedestrian-btn');
const pedestrianBadge = requireElement<HTMLElement>('pedestrian-status-badge');
const pedestrianHint = requireElement<HTMLElement>('pedestrian-hint');
const autoPedestrianToggle = requireElement<HTMLButtonElement>('auto-pedestrian-toggle');

const playPauseBtn = requireElement<HTMLButtonElement>('play-pause-btn');
const skipPhaseBtn = requireElement<HTMLButtonElement>('skip-phase-btn');
const resetBtn = requireElement<HTMLButtonElement>('reset-btn');

const modeButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>('#mode-selector .mode-btn')
);
const speedPills = Array.from(
  document.querySelectorAll<HTMLButtonElement>('#speed-pills .pill')
);
const densityPills = Array.from(
  document.querySelectorAll<HTMLButtonElement>('#density-pills .pill')
);

const axHexEl = requireElement<HTMLElement>('ax-hex');
const axBinaryEl = requireElement<HTMLElement>('ax-binary');
const bitGridEl = requireElement<HTMLElement>('bit-grid');

const statPassedEl = requireElement<HTMLElement>('stat-passed');
const statWaitingEl = requireElement<HTMLElement>('stat-waiting');
const statPedestriansEl = requireElement<HTMLElement>('stat-pedestrians');
const statCyclesEl = requireElement<HTMLElement>('stat-cycles');

const controller = new TrafficController('realistic');
const world = new TrafficWorld();
const renderer = new CanvasRenderer(canvas);

let isPaused = false;
let speedMultiplier = 1;
let theme: SceneTheme = 'day';
let visualTime = 0;
let lastFrameTimestamp = performance.now();

function buildBitGridCells(): HTMLElement[] {
  const cells: HTMLElement[] = [];
  bitGridEl.innerHTML = '';

  for (let bit = 15; bit >= 0; bit--) {
    const cell = document.createElement('div');
    cell.className = 'bit-cell';
    const idx = document.createElement('span');
    idx.className = 'bit-idx';
    idx.textContent = bit.toString(16).toUpperCase();
    const val = document.createElement('span');
    val.className = 'bit-val';
    val.textContent = '0';
    cell.append(idx, val);
    bitGridEl.appendChild(cell);
    cells.push(cell);
  }
  return cells;
}

const bitCells = buildBitGridCells();

function triggerPedestrianButton(): void {
  const accepted = controller.requestPedestrianCrossing();
  if (accepted) {
    world.ensureWaitingPedestrians();
    syncUI(controller.getSnapshot());
  }
}

function toggleTheme(): void {
  theme = theme === 'day' ? 'night' : 'day';
  updateThemeButtons();
}

function updateThemeButtons(): void {
  if (theme === 'day') {
    themeQuickIcon.textContent = '☀️';
    themeQuickLabel.textContent = 'Modo Dia';
    overlayThemeBtn.textContent = '🌙 Noite';
  } else {
    themeQuickIcon.textContent = '🌙';
    themeQuickLabel.textContent = 'Modo Noite';
    overlayThemeBtn.textContent = '☀️ Dia';
  }
}

function togglePause(): void {
  isPaused = !isPaused;
  playPauseBtn.textContent = isPaused ? '▶ Continuar' : '⏸ Pausar';
}

function resetSimulation(): void {
  controller.reset();
  world.reset();
  syncUI(controller.getSnapshot());
}

function clientToWorldCoords(clientX: number, clientY: number): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const x = ((clientX - rect.left) / rect.width) * WORLD_SIZE;
  const y = ((clientY - rect.top) / rect.height) * WORLD_SIZE;
  return { x, y };
}

function getPhaseDotColor(snapshot: ControllerSnapshot): string {
  if (snapshot.pedestrianState !== 'DONT_WALK') {
    return '#38bdf8';
  }
  if (
    snapshot.phase === 'NIGHT_BLINK_ON' ||
    snapshot.phase === 'NS_YELLOW' ||
    snapshot.phase === 'EW_YELLOW' ||
    snapshot.phase === 'TRANSITION_2' ||
    snapshot.phase === 'TRANSITION_4'
  ) {
    return '#facc15';
  }
  if (
    snapshot.phase === 'NS_GREEN' ||
    snapshot.phase === 'EW_GREEN' ||
    snapshot.phase === 'TRANSITION_1' ||
    snapshot.phase === 'TRANSITION_3'
  ) {
    return '#22c55e';
  }
  return '#ef4444';
}

function syncUI(snapshot: ControllerSnapshot): void {
  overlayPhaseName.textContent = snapshot.phaseLabel;
  overlayCountdown.textContent =
    snapshot.mode === 'emergency' ? 'FIXO' : `${snapshot.remaining.toFixed(1)}s`;
  phaseIndicatorDot.style.background = getPhaseDotColor(snapshot);

  // Auto-pedestrian toggle (only active in realistic mode)
  const autoSupported = snapshot.mode === 'realistic';
  autoPedestrianToggle.disabled = !autoSupported;
  autoPedestrianToggle.classList.toggle('active', snapshot.autoPedestrian);
  autoPedestrianToggle.setAttribute('aria-checked', String(snapshot.autoPedestrian));
  const switchText = autoPedestrianToggle.querySelector('.switch-text');
  if (switchText) {
    switchText.textContent = snapshot.autoPedestrian ? 'ON' : 'OFF';
  }

  // Pedestrian button UI
  const pedSupported = snapshot.mode === 'realistic' || snapshot.mode === '8086';
  pedestrianBtn.classList.remove('requested', 'walk');
  pedestrianBadge.classList.remove('ready', 'requested', 'walk', 'disabled');

  if (snapshot.mode === 'night_blink') {
    pedestrianBtn.disabled = true;
    pedestrianBadge.classList.add('requested');
    pedestrianBadge.textContent = 'Cautela Automática';
    pedestrianHint.textContent =
      'No amarelo intermitente, os carros cedem a vez automaticamente para pedestres na faixa com segurança.';
  } else if (!pedSupported) {
    pedestrianBtn.disabled = true;
    pedestrianBadge.classList.add('disabled');
    pedestrianBadge.textContent = 'Indisponível';
    pedestrianHint.textContent =
      'O botão de pedestre opera nos modos Trânsito Real e 8086 Fiel.';
  } else if (snapshot.pedestrianState !== 'DONT_WALK') {
    pedestrianBtn.disabled = true;
    pedestrianBtn.classList.add('walk');
    pedestrianBadge.classList.add('walk');
    pedestrianBadge.textContent =
      snapshot.pedestrianState === 'WALK' ? 'Travessia Liberada!' : 'Encerrando...';
    pedestrianHint.textContent =
      'Sinal fechado nas 4 vias (0x0249) pelos 10s completos. Pedestres atravessando com segurança.';
  } else if (snapshot.pedestrianRequested) {
    pedestrianBtn.disabled = false;
    pedestrianBtn.classList.add('requested');
    pedestrianBadge.classList.add('requested');
    pedestrianBadge.textContent = 'Solicitado — Aguarde';
    pedestrianHint.textContent =
      'Pedido registrado! Fechando o verde atual para liberar a travessia.';
  } else {
    pedestrianBtn.disabled = false;
    pedestrianBadge.classList.add('ready');
    pedestrianBadge.textContent = 'Pronto';
    if (snapshot.mode === 'realistic' && snapshot.autoPedestrian) {
      pedestrianHint.innerHTML =
        'Automático ativo: abre por 10s (<code>0x0249</code>) após N/S e L/O se houver pedestre esperando. Aperte P para antecipar.';
    } else if (snapshot.mode === 'realistic') {
      pedestrianHint.innerHTML =
        'Modo manual: aperte P ou clique nas esquinas para fechar as 4 vias (<code>0x0249</code>) por 10s.';
    } else {
      pedestrianHint.innerHTML =
        'Ao solicitar, o verde atual é encurtado com segurança e todas as 4 vias fecham (<code>0x0249</code>) para travessia.';
    }
  }

  // Register AX inspector
  axHexEl.textContent = formatHex16(snapshot.registerAX);
  axBinaryEl.textContent = formatBinary16(snapshot.registerAX);

  const bitInfos = getBitInfo(snapshot.registerAX);
  bitInfos.forEach((info, index) => {
    const cell = bitCells[index];
    const valEl = cell.querySelector('.bit-val');
    if (valEl) {
      valEl.textContent = info.active ? '1' : '0';
    }
    cell.className = 'bit-cell';
    if (info.direction === null) {
      cell.classList.add('unused');
    } else if (info.active && info.color) {
      cell.classList.add('on', info.color);
    }
  });

  // Live telemetry
  const stats = world.getStats();
  statPassedEl.textContent = String(stats.carsPassed);
  statWaitingEl.textContent = String(stats.carsWaiting);
  statPedestriansEl.textContent = String(stats.pedestriansCrossed);
  statCyclesEl.textContent = String(snapshot.completedCycles);
}

// Wire DOM events
pedestrianBtn.addEventListener('click', triggerPedestrianButton);
autoPedestrianToggle.addEventListener('click', () => {
  controller.setAutoPedestrian(!controller.isAutoPedestrianEnabled());
  syncUI(controller.getSnapshot());
});
themeQuickBtn.addEventListener('click', toggleTheme);
overlayThemeBtn.addEventListener('click', toggleTheme);
playPauseBtn.addEventListener('click', togglePause);
skipPhaseBtn.addEventListener('click', () => {
  controller.skipPhase();
  syncUI(controller.getSnapshot());
});
resetBtn.addEventListener('click', resetSimulation);

for (const btn of modeButtons) {
  btn.addEventListener('click', () => {
    const nextMode = btn.dataset.mode as ControllerMode;
    controller.setMode(nextMode);
    for (const other of modeButtons) {
      other.classList.toggle('active', other === btn);
    }
    syncUI(controller.getSnapshot());
  });
}

for (const pill of speedPills) {
  pill.addEventListener('click', () => {
    speedMultiplier = Number(pill.dataset.speed) || 1;
    for (const other of speedPills) {
      other.classList.toggle('active', other === pill);
    }
  });
}

for (const pill of densityPills) {
  pill.addEventListener('click', () => {
    const density = (pill.dataset.density as TrafficDensity) || 'medium';
    world.setDensity(density);
    for (const other of densityPills) {
      other.classList.toggle('active', other === pill);
    }
  });
}

canvas.addEventListener('click', (event) => {
  const { x, y } = clientToWorldCoords(event.clientX, event.clientY);
  if (isPointOnPedestrianButton(x, y)) {
    triggerPedestrianButton();
  }
});

canvas.addEventListener('mousemove', (event) => {
  const { x, y } = clientToWorldCoords(event.clientX, event.clientY);
  canvas.style.cursor = isPointOnPedestrianButton(x, y) ? 'pointer' : 'default';
});

window.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
    return;
  }

  switch (event.code) {
    case 'Space':
      event.preventDefault();
      togglePause();
      break;
    case 'KeyP':
      triggerPedestrianButton();
      break;
    case 'KeyD':
      toggleTheme();
      break;
    case 'KeyN':
      controller.skipPhase();
      syncUI(controller.getSnapshot());
      break;
    case 'KeyR':
      resetSimulation();
      break;
  }
});

function tick(now: number): void {
  const rawDt = Math.max(0, (now - lastFrameTimestamp) / 1000);
  lastFrameTimestamp = now;
  const clampedFrameDt = Math.min(rawDt, MAX_FRAME_DT);

  if (!isPaused) {
    visualTime += clampedFrameDt;
    let remainingSimDt = clampedFrameDt * speedMultiplier;

    while (remainingSimDt > 0) {
      const subDt = Math.min(remainingSimDt, MAX_PHYSICS_SUBSTEP);
      const hasWaitingPedestrians = world.getStats().waitingPedestrians > 0;
      controller.step(subDt, { hasWaitingPedestrians });
      world.step(subDt, controller.getSnapshot());
      remainingSimDt -= subDt;
    }
  }

  const snapshot = controller.getSnapshot();
  renderer.render(world, snapshot, theme, visualTime);
  syncUI(snapshot);

  requestAnimationFrame(tick);
}

updateThemeButtons();
syncUI(controller.getSnapshot());
requestAnimationFrame(tick);
