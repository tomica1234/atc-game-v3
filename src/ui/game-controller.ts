/**
 * Ties the simulation engine, the 2D renderer and the DOM panels together.
 *
 * Owns the frame loop and all input handling. The direction of data flow is one-way and matches the
 * architecture: UI produces commands, the engine advances, the renderer draws a snapshot. Nothing in
 * here mutates simulation state directly — every player action goes through `issueCommand`, so the
 * validator sees everything and rejections surface rather than being silently dropped.
 */

import { SimulationEngine } from '../core/engine/simulation-engine';
import { createRadioSpeech } from '../rendering/audio/browser-speech';
import type { RecordedRadioSpeech } from '../rendering/audio/browser-speech';
import { getActiveRunway } from '../core/airport/airport-data';
import { getAirport } from '../core/airport/airport-registry';
import {
  holdingPointNodeId,
  resolveTaxiOrigin,
  type TaxiRoute,
} from '../core/airport/taxiway-graph';
import { altitudeMSL } from '../core/units/altitude';
import type { HeadingDegrees } from '../core/units/angle';
import type { WorldPosition } from '../core/math/vector2d';
import { knots } from '../core/units/speed';
import {
  isGroundPhase,
  isTerminalPhase,
  type AircraftState,
  type ControlSection,
} from '../core/domain/aircraft-types';
import type { ScenarioScore } from '../core/scoring/scenario-score';
import { parseScenario, type ScenarioDefinition } from '../core/scenario/scenario-schema';

/** Short Japanese labels for control sections, shown in the top bar. */
const DUTY_LABELS_JA: Record<string, string> = {
  DELIVERY: 'DEL',
  GROUND: 'GND',
  TOWER: 'TWR',
  DEPARTURE: 'DEP',
  APPROACH: 'APP',
  UNASSIGNED: '未割当',
};
import tutorialRaw from '../core/scenario/definitions/tutorial-01.json';
import { CanvasRenderer } from '../rendering/2d/canvas-renderer';
import type { AirportRenderer } from '../rendering/3d/airport-renderer';
import type { AirportData } from '../core/airport/airport-data';
import {
  createDefaultProgressStorage,
  recordResult,
  type ProgressStorage,
} from '../core/progress/progress-store';
import type { AircraftHighlight } from '../rendering/2d/draw-aircraft';
import { buildUi, type UiElements } from './layout';
import { InstructionPanel, type InstructionKind } from './instruction-panel';
import { RunwaySelectionPanel } from './runway-selection-panel';
import {
  updateCommandPanel,
  updateDetailPanel,
  updateRadioLog,
  updateStrips,
  setRadioSectionFilter,
  setStripSectionFilter,
  updateTopBar,
  type TopBarContext,
  updateWarningsPanel,
  findingToView,
} from './panels';
import { UI_STYLES } from './styles';

/** Time scales the player can cycle through. */
// Mirrors ALLOWED_TIME_SCALES in core/clock. Spec §6: default sits at 2x so the first minute of a
// shift is not spent watching an empty airport at real time; 3x is included for waiting out lulls.
const TIME_SCALES = [1, 2, 3, 5, 10] as const;

/** Index into TIME_SCALES the game starts at: 2x. */
const DEFAULT_TIME_SCALE_INDEX = 1;

export class GameController {
  private readonly engine: SimulationEngine;
  private readonly progressStorage: ProgressStorage;
  private currentStageId: string | null = null;
  private readonly radar: CanvasRenderer;
  private airportView: AirportRenderer | null = null;
  private loadingAirportView = true;
  private disposed = false;
  private readonly airportCanvas = document.createElement('canvas');
  private readonly resizeObserver: ResizeObserver;
  private viewMode: 'airport' | 'radar' = 'airport';
  private get renderer(): CanvasRenderer | AirportRenderer {
    return this.viewMode === 'airport' && this.airportView ? this.airportView : this.radar;
  }
  private readonly ui: UiElements;
  private instructionPanel: InstructionPanel | null = null;
  private runwaySelectionPanel: RunwaySelectionPanel | null = null;
  /** Aircraft awaiting runway selection from the panel. */
  private pendingRunwayAircraftId: string | null = null;

  private selectedId: string | null = null;
  private paused = false;
  private timeScaleIndex = DEFAULT_TIME_SCALE_INDEX;

  /** Browser radio voice. Null when the browser offers no speech synthesis. */
  private readonly radioSpeech: RecordedRadioSpeech | null = createRadioSpeech();

  /** Whether radio audio is currently enabled. */
  private voiceEnabled = true;

  /** Whether the camera follows the selected aircraft. */
  private followSelected = false;
  private shot = 'overview';
  private readonly cameraBar = document.createElement('div');
  private readonly nextRequest = document.createElement('button');

  private chooseShot(shot: string): void {
    this.shot = shot;
    this.airportView?.setShot(shot);
    this.followSelected = false;
    const follow = this.ui.topBar.querySelector('[data-action="toggle-follow"]');
    if (follow) follow.textContent = '追尾: 切';
    this.updateMapButtons();
  }

  private setupShots(): void {
    this.cameraBar.className = 'camera-bar';
    const active = this.scenarioForRetry.activeRunways;
    const runways = this.engine
      .getAirport()
      .runways.filter((r) =>
        active.length
          ? active.includes(r.id)
          : r.id === this.engine.getRunwayController().activeRunway.id,
      );
    for (const [id, title] of [
      ['overview', '全景'],
      ...runways.map((r) => [r.designation, '滑走路 ' + r.designation]),
      ['chase', '機体カメラ'],
    ] as [string, string][]) {
      const button = document.createElement('button');
      button.className = 'btn';
      button.dataset.shot = id;
      button.textContent = title;
      button.onclick = () => this.chooseShot(id);
      this.cameraBar.append(button);
    }
    this.cameraBar.onpointerdown = (e) => e.stopPropagation();
    this.cameraBar.onclick = (e) => e.stopPropagation();
    this.ui.mapViewport.append(this.cameraBar);
    this.nextRequest.className = 'btn next-request';
    this.nextRequest.onclick = () => {
      const waiting = this.engine
        .getAircraftManager()
        .getAll()
        .filter(
          (a) =>
            a.hasPendingRequest &&
            !isTerminalPhase(a.phase) &&
            (!this.duty || a.controlSection === this.duty),
        );
      const next =
        waiting[(waiting.findIndex((a) => a.id === this.selectedId) + 1) % waiting.length];
      if (next) {
        if (this.shot !== 'overview' && this.shot !== 'chase') this.chooseShot('overview');
        this.selectAircraft(next.id);
        if (!this.ui.stripList.querySelector('.strip-selected'))
          this.ui.stripList.querySelector<HTMLButtonElement>('[data-strip-section="ALL"]')?.click();
        this.ui.stripList.scrollTop = 0;
      }
    };
    this.ui.stripList.before(this.nextRequest);
  }

  /** Whether the result overlay has already been shown this shift. */
  private resultShown = false;
  private lastFrameTime = 0;
  private frameHandle = 0;

  /** Drag state, null when the mouse is not down on the map. */
  private dragFrom: { x: number; y: number } | null = null;
  private dragged = false;

  /**
   * Last rendered content of each panel, so a frame that changes nothing leaves the DOM alone.
   * Empty strings mean "nothing rendered yet", which forces the first update.
   */
  private lastStripSignature = '';
  private lastDetailSignature = '';
  private lastCommandSignature = '';
  private lastRunwaySignature = '';
  private lastLogSignature = '';
  private lastWarningSignature = '';

  /** The control section the player chose to work; informational for now. */
  readonly duty: ControlSection | null;

  private readonly root: HTMLElement;
  private readonly scenarioForRetry: ScenarioDefinition;

  constructor(root: HTMLElement, scenario?: ScenarioDefinition, duty?: ControlSection) {
    injectStyles();

    this.root = root;
    this.duty = duty ?? null;

    const resolvedScenario = scenario ?? parseScenario(tutorialRaw);
    this.scenarioForRetry = resolvedScenario;
    // The airport follows the scenario through the registry; the engine re-resolves
    // it on load, and the renderer is constructed with the same definition so both
    // sides agree on geometry.
    const airport = getAirport(resolvedScenario.airportId);

    this.engine = new SimulationEngine({
      seed: 42,
      ...(this.radioSpeech !== null ? { speech: this.radioSpeech } : {}),
    });
    this.radar = new CanvasRenderer(airport);
    const dutyLabel =
      duty === null || duty === undefined ? '' : `担当: ${DUTY_LABELS_JA[duty] ?? duty}`;
    this.ui = buildUi(root, airport, dutyLabel);
    this.airportCanvas.className = 'map';
    this.resizeObserver = new ResizeObserver(() => this.resizeMap());
    setRadioSectionFilter('ALL');
    setStripSectionFilter('ALL');
    const voiceButton = this.ui.topBar.querySelector<HTMLButtonElement>(
      '[data-action="toggle-voice"]',
    );
    if (voiceButton && this.radioSpeech === null) {
      voiceButton.disabled = true;
      voiceButton.textContent = '音声なし';
    }

    // Phase B: Create the instruction panel container inside the command panel area.
    const instructionContainer = document.createElement('div');
    instructionContainer.className = 'instruction-container';
    this.ui.commandPanel.append(instructionContainer);

    this.instructionPanel = new InstructionPanel(instructionContainer, {
      onExecute: (kind, value, id) => this.executeInstruction(kind, value, id),
      onCancel: () => {},
    });

    // Phase B: Runway selection panel container.
    const runwayContainer = document.createElement('div');
    runwayContainer.className = 'runway-selection-container';
    this.ui.commandPanel.append(runwayContainer);

    this.runwaySelectionPanel = new RunwaySelectionPanel(runwayContainer, {
      onSelect: (runwayId) => this.confirmRunwaySelection(runwayId),
      onCancel: () => {
        this.pendingRunwayAircraftId = null;
      },
    });

    this.progressStorage = createDefaultProgressStorage();
    this.currentStageId = resolvedScenario.id;

    this.engine.loadScenario(resolvedScenario);

    // The duty the player chose on the title screen decides which sector they work;
    // every other sector is driven by the engine's auto-controller.
    if (duty !== null && duty !== undefined) {
      this.engine.setPlayerDuty(duty);
    }

    this.engine.setTimeScale(TIME_SCALES[this.timeScaleIndex]!);

    this.attachCanvas();
    this.attachControls();
    void this.loadAirportView(airport);

    // Seed the frame clock from the first callback's own timestamp rather than performance.now().
    // requestAnimationFrame passes a time measured from navigation start, while performance.now() is
    // read at a different origin in practice; mixing them made the first delta negative, which the
    // fixed-timestep loop rejects outright. The loop then died on frame one and nothing ever spawned.
    this.frameHandle = requestAnimationFrame((time) => {
      this.lastFrameTime = time;
      this.frame(time);
    });
  }

  /** Stop the loop. Called when the shell is torn down. */
  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.resizeObserver.disconnect();
    this.radioSpeech?.cancel();
    this.radar.dispose();
    const airportView = this.airportView;
    this.airportView = null;
    airportView?.dispose();
  }

  // --- Frame loop ----------------------------------------------------------

  /** Assemble the extra top-bar fields from engine and scenario state. */
  private buildTopBarContext(score: ScenarioScore): TopBarContext {
    const manager = this.engine.getScenarioManager();
    const definition = manager?.scenario;

    const stageName = definition?.nameJa ?? definition?.name ?? '';

    // Progress counts aircraft in a terminal phase (finished or crashed). The scenario's
    // requirement is the success-criteria minimum.
    const completedCount = this.engine
      .getAircraftManager()
      .getAll()
      .filter((a) => isTerminalPhase(a.phase)).length;
    const requiredCount = definition?.successCriteria.minimumAircraftCompleted ?? 0;

    const weather = definition?.weather;
    const weatherText =
      weather === undefined
        ? ''
        : formatWeather(weather.visibility, weather.windDirection, weather.windSpeed);

    const runwayDesignation = this.engine.getRunwayController().activeRunway.designation;

    return {
      stageName,
      completedCount,
      requiredCount,
      weatherText,
      runwayDesignation,
      safetyScore: score.components.safety?.rawScore ?? 0,
    };
  }

  /** Centre the camera on the selected aircraft when follow is on. */
  private applyFollow(): void {
    if (!this.followSelected || this.selectedId === null) return;

    const aircraft = this.engine.getAircraftManager().get(this.selectedId);
    if (aircraft === undefined) return;

    this.focusAircraft(aircraft);
  }

  private focusAircraft(aircraft: AircraftState): void {
    if (this.viewMode === 'airport' && this.airportView) {
      const altitude = isGroundPhase(aircraft.phase) ? undefined : aircraft.altitude;
      this.airportView.focusOn(aircraft.position.x, aircraft.position.y, altitude);
    } else {
      this.radar.focusOn(aircraft.position.x, aircraft.position.y);
    }
  }

  private frame(now: number): void {
    // Clamp both ends. A backgrounded tab can return a delta of many seconds, which the loop clamps
    // internally but which would still fast-forward the sim visibly; a negative delta means the two
    // timestamps came from different origins and must not be fed to the engine at all.
    const elapsed = Math.max(0, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    if (!this.paused) {
      // advanceRealTime consumes the accumulated wall-clock time and runs the fixed number of ticks
      // it implies, so simulation speed is independent of frame rate.
      this.engine.advanceRealTime(elapsed);
    }

    this.applyFollow();
    this.draw();
    this.updatePanels();
    this.checkScenarioEnd();

    this.frameHandle = requestAnimationFrame((time) => this.frame(time));
  }

  /**
   * Show the result overlay once the scenario reports completion.
   *
   * The engine already evaluates success criteria every tick; nothing consumed the result, so a
   * finished shift kept running with no indication that it was over. The overlay is shown once and
   * the loop keeps running underneath so the player can still look around.
   */
  private checkScenarioEnd(): void {
    if (this.resultShown) return;

    const status = this.engine.getCompletionStatus();
    if (status === null || !status.complete) return;

    this.resultShown = true;
    this.showResultOverlay(status);
  }

  /** Build and show the post-shift result overlay. */
  private showResultOverlay(status: { kind: 'SUCCESS' | 'FAILURE' | 'TIME_EXPIRED' | null }): void {
    const score = this.engine.getScore();

    // Persist the outcome so the title screen can show best scores later.
    if (this.currentStageId !== null) {
      recordResult(
        this.progressStorage,
        this.currentStageId,
        score.overall,
        score.grade,
        status.kind === 'SUCCESS',
      );
    }

    const overlay = document.createElement('div');
    overlay.className = 'atc-result';

    const panel = document.createElement('div');
    panel.className = 'atc-result-panel';

    const heading = document.createElement('h2');
    heading.textContent =
      status.kind === 'SUCCESS'
        ? '業務完了'
        : status.kind === 'TIME_EXPIRED'
          ? '時間切れ'
          : '業務終了';
    panel.append(heading);

    const grade = document.createElement('div');
    grade.className = 'atc-result-grade';
    grade.textContent = `評価 ${score.grade}（${score.overall} 点）`;
    panel.append(grade);

    const breakdown = document.createElement('div');
    breakdown.className = 'atc-result-breakdown';
    for (const [name, component] of Object.entries(score.components)) {
      const row = document.createElement('div');
      row.textContent = `${componentLabel(name)}: ${Math.round(component.rawScore)} / 100`;
      breakdown.append(row);
    }
    panel.append(breakdown);

    const events = document.createElement('div');
    events.className = 'atc-result-events';
    for (const event of score.events.slice(0, 8)) {
      const row = document.createElement('div');
      row.textContent = `${event.description}（${event.points > 0 ? '+' : ''}${event.points}）`;
      events.append(row);
    }
    if (score.events.length === 0) {
      const row = document.createElement('div');
      row.textContent = '特記事項なし';
      events.append(row);
    }
    panel.append(events);

    // Retry: tear this controller down and start the same stage again. The duty the
    // player chose is kept so a retry replays the same sector assignment.
    const retry = document.createElement('button');
    retry.className = 'btn';
    retry.type = 'button';
    retry.textContent = 'もう一度';
    retry.addEventListener('click', () => {
      overlay.remove();
      this.dispose();
      startGame(this.root, this.scenarioForRetry, this.duty ?? undefined);
    });
    panel.append(retry);

    const close = document.createElement('button');
    close.className = 'btn';
    close.type = 'button';
    close.textContent = '閉じる';
    close.addEventListener('click', () => overlay.remove());
    panel.append(close);

    overlay.append(panel);
    this.ui.topBar.parentElement?.append(overlay);
  }

  private draw(): void {
    const aircraft = this.engine.getAircraftManager().getAll();

    const highlights: AircraftHighlight[] = aircraft
      .filter((state) => state.id === this.selectedId)
      .map((state) => ({ aircraftId: state.id, kind: 'SELECTED' as const }));

    // Issued taxi routes: the clearance holds the full route as issued, while taxiRouteNodeIds is
    // consumed node by node as the aircraft moves. Reading the clearance means the overlay shows
    // the whole path the player cleared, not just what is left.
    const graph = this.engine.getTaxiwayGraph();
    const taxiRoutes = new Map<string, readonly WorldPosition[]>();
    for (const state of aircraft) {
      const clearance = state.clearance;
      if (clearance === null || clearance.type !== 'TAXI') continue;

      const positions: WorldPosition[] = [];
      for (const nodeId of clearance.routeNodeIds) {
        const node = graph.getNode(nodeId);
        if (node !== null) positions.push(node.position);
      }
      if (positions.length >= 2) taxiRoutes.set(state.id, positions);
    }

    // Future positions: a short extrapolation along the current heading and speed, enough to hint
    // at where the aircraft will be in a few seconds without pretending to be a full trajectory.
    const futurePositions = new Map<string, readonly WorldPosition[]>();
    for (const state of aircraft) {
      const future = predictFuturePositions(state, 3);
      if (future.length > 0) futurePositions.set(state.id, future);
    }

    // Candidate routes for the pending taxi choice, drawn so the player can compare
    // paths on the map instead of reading node counts.
    const candidateRoutes = new Map<string, readonly WorldPosition[]>();
    if (this.taxiChoiceAircraftId !== null && this.pendingCandidates !== null) {
      this.pendingCandidates.forEach((route, index) => {
        const positions: WorldPosition[] = [];
        for (const nodeId of route.nodeIds) {
          const node = graph.getNode(nodeId);
          if (node !== null) positions.push(node.position);
        }
        if (positions.length >= 2) candidateRoutes.set(`CANDIDATE:${index}`, positions);
      });
    }

    this.renderer.render({
      aircraft,
      highlights,
      taxiRoutes,
      candidateRoutes,
      futurePositions,
      activeRunway: this.engine.getRunwayController().activeRunway.designation,
    });
  }

  /**
   * Rebuild the panels, but only when something they show has actually changed.
   *
   * Called every frame, these panels used to wipe and re-create their contents unconditionally. That
   * detached every element under the cursor between frames, so a click could land on a node that no
   * longer existed in the document and be silently dropped — selecting an aircraft became a matter of
   * luck. Comparing a cheap signature first means the DOM is only touched when its content differs.
   */
  private updatePanels(): void {
    const aircraft = this.engine.getAircraftManager().getAll();
    this.updateRunwayStatus(aircraft);
    const waiting = aircraft.filter(
      (a) =>
        a.hasPendingRequest &&
        !isTerminalPhase(a.phase) &&
        (!this.duty || a.controlSection === this.duty),
    ).length;
    const caption = waiting ? '次の要応答へ  ' + waiting + ' 件' : '応答待ちなし';
    if (this.nextRequest.textContent !== caption) {
      this.nextRequest.textContent = caption;
      this.nextRequest.disabled = !waiting;
    }
    const selected =
      this.selectedId === null ? null : (aircraft.find((a) => a.id === this.selectedId) ?? null);

    // A selection that has left the fleet clears itself rather than pointing at nothing.
    if (this.selectedId !== null && selected === null) this.selectedId = null;

    const chase = this.cameraBar.querySelector<HTMLButtonElement>('[data-shot="chase"]');
    if (chase) {
      const available = selected && !isTerminalPhase(selected.phase);
      if (chase.disabled === !!available) chase.disabled = !available;
      if (this.shot === 'chase') {
        if (!available) this.chooseShot('overview');
        else {
          const info =
            selected.callsign +
            ' · ' +
            Math.round(selected.speed) +
            ' kt · ' +
            Math.round(selected.altitude) +
            ' ft · ドラッグで回転';
          if (this.ui.mapMode.textContent !== info) this.ui.mapMode.textContent = info;
        }
      }
    }
    const score = this.engine.getScoreTracker().score();
    const atSeconds = Number(this.engine.getCurrentTime());
    const scoreText = `${score.grade} ${score.overall.toFixed(0)}`;

    updateTopBar(
      this.ui.topBar,
      atSeconds,
      scoreText,
      this.engine.getTimeScale(),
      this.paused,
      this.buildTopBarContext(score),
    );

    // Signatures are strings rather than object identity because the engine produces fresh state
    // objects every tick; comparing those would report a change constantly.
    // Altitude and speed are quantised rather than exact. An aircraft on descent changes altitude
    // every tick, so an exact value made the signature differ constantly and rebuilt the strip list
    // every frame — detaching the element under the cursor and dropping clicks again. Rounding to the
    // nearest 100 ft and 5 kt still shows a moving readout while changing far less often.
    const stripSignature = `${this.selectedId}|${aircraft
      .map(
        (a) =>
          `${a.id}:${a.phase}:${a.controlSection}:${Math.round(a.altitude / 100)}:${Math.round(a.speed / 5)}:${a.hasPendingRequest ? 1 : 0}`,
      )
      .join(',')}`;

    if (stripSignature !== this.lastStripSignature) {
      this.lastStripSignature = stripSignature;
      updateStrips(this.ui.stripList, aircraft, this.selectedId);
    }

    // Quantised for the same reason as the strip signature: this drives the command panel, and an
    // exact altitude on a descending aircraft rebuilt it every frame.
    const detailSignature =
      selected === null
        ? 'null'
        : `${selected.id}:${selected.phase}:${Math.round(selected.altitude / 100)}:${Math.round(
            selected.speed / 5,
          )}`;

    if (detailSignature !== this.lastDetailSignature) {
      this.lastDetailSignature = detailSignature;
      updateDetailPanel(this.ui.detailPanel, selected);
    }

    const commandSignature = selected
      ? `${selected.id}:${selected.phase}:${selected.taxiStopped}:${selected.hasPendingRequest}:${selected.clearance?.type}:${selected.approachCleared}:${selected.awaitingLandingClearance}`
      : 'none';
    if (commandSignature !== this.lastCommandSignature) {
      this.lastCommandSignature = commandSignature;
      updateCommandPanel(this.ui.commandPanel, selected);
    }

    // Surface all active safety findings in the warnings panel. The status line keeps the
    // most urgent one so it is visible even when the player is not looking at the panel.
    const findings = this.engine.getSafetyChecker().findings;
    const callsignOf = (id: string): string => aircraft.find((a) => a.id === id)?.callsign ?? '?';

    const views = findings.map((f) => findingToView(f, callsignOf));

    const warningSignature = views.map((v) => v.text).join('|');
    if (warningSignature !== this.lastWarningSignature) {
      this.lastWarningSignature = warningSignature;
      updateWarningsPanel(this.ui.warningsPanel, views);
    }

    // Keep the most urgent finding on the status line as well.
    const urgent = views.find(
      (v) => v.type === 'GROUND_CONFLICT' || v.type === 'SEPARATION_VIOLATION',
    );
    if (urgent !== undefined) {
      setStatusText(this.ui.statusLine, `警告: ${urgent.text}`);
    }

    // The log only grows, so its length plus the newest id is enough to detect a change.
    const log = this.engine.getRadioSystem().messageLog;
    const logSignature = `${log.length}:${log[log.length - 1]?.message.id ?? ''}`;

    if (logSignature !== this.lastLogSignature) {
      this.lastLogSignature = logSignature;
      updateRadioLog(this.ui.radioLog, log, {
        selectAircraft: (id) => this.selectAircraft(id),
        sayAgain: (id, messageId) => {
          if (!this.engine.requestRadioRepeat(id, messageId)) {
            setStatusText(this.ui.statusLine, 'この交信は現在再送を求められません。');
          }
        },
        ...(this.radioSpeech && this.voiceEnabled
          ? { replay: (message) => this.radioSpeech?.replay(message) }
          : {}),
      });
    }
  }

  private updateRunwayStatus(aircraft: readonly AircraftState[]): void {
    const controller = this.engine.getRunwayController();
    const active = this.scenarioForRetry.activeRunways;
    const runways = this.engine
      .getAirport()
      .runways.filter((runway) =>
        active.length ? active.includes(runway.id) : runway.id === controller.activeRunway.id,
      )
      .map((runway) => {
        const occupiedBy = controller.occupant(runway.id);
        const callsign = aircraft.find((state) => state.id === occupiedBy)?.callsign;
        return { designation: runway.designation, callsign };
      });
    const signature = JSON.stringify(runways);
    if (signature === this.lastRunwaySignature) return;
    this.lastRunwaySignature = signature;
    const rows = runways.map(({ designation, callsign }) => {
      const item = document.createElement('span');
      item.className = callsign ? 'runway-occupied' : 'runway-clear';
      item.textContent = `RWY ${designation} · ${callsign ? `使用中 ${callsign}` : '占有なし'}`;
      return item;
    });
    this.ui.runwayStatus.replaceChildren(...rows);
  }

  // --- Canvas sizing and input ---------------------------------------------

  private resizeMap(): void {
    const rect = this.ui.mapViewport.getBoundingClientRect();
    this.radar.resize(rect.width, rect.height);
    this.airportView?.resize(rect.width, rect.height);
  }

  private async loadAirportView(airport: AirportData): Promise<void> {
    try {
      const { AirportRenderer } = await import('../rendering/3d/airport-renderer');
      if (this.disposed) return;
      this.airportView = AirportRenderer.create(airport, this.airportCanvas, this.ui.mapLabels);
    } catch (error) {
      console.warn('3D airport view could not load', error);
    } finally {
      this.loadingAirportView = false;
      if (!this.disposed) {
        if (this.viewMode === 'airport') this.showMap('airport');
        else this.updateMapButtons();
      }
    }
  }

  private showMap(mode: 'airport' | 'radar'): void {
    if (this.shot !== 'overview') this.chooseShot('overview');
    this.viewMode = mode;
    const airport3d = mode === 'airport' && this.airportView !== null;
    const canvas = airport3d ? this.airportCanvas : this.ui.canvas;
    if (this.ui.mapViewport.firstElementChild !== canvas) {
      this.ui.mapViewport.firstElementChild?.replaceWith(canvas);
    }
    this.ui.mapLabels.hidden = !airport3d;
    this.resizeMap();
    if (mode === 'airport') this.renderer.zoomToAirport();
    else this.radar.zoomToRadar();

    this.updateMapButtons();
  }

  private updateMapButtons(): void {
    const mode = this.viewMode;
    this.cameraBar.hidden = mode !== 'airport' || !this.airportView;
    for (const btn of this.cameraBar.querySelectorAll('button'))
      btn.setAttribute('aria-pressed', String(btn.dataset.shot === this.shot));
    this.ui.mapMode.textContent =
      mode === 'radar'
        ? '広域レーダー'
        : this.airportView
          ? this.shot === 'overview'
            ? '空港 3D · ドラッグで移動 / スクロールで拡大'
            : this.shot === 'chase'
              ? '機体カメラ · ドラッグで回転'
              : 'RWY ' + this.shot + ' · 着陸帯から進入方向'
          : this.loadingAirportView
            ? '空港 3D を読み込み中'
            : '空港 2D · 3D表示は利用できません';
    for (const option of ['airport', 'radar']) {
      const button = this.ui.topBar.querySelector(`[data-action="zoom-${option}"]`);
      button?.setAttribute('aria-pressed', String(option === mode));
      if (option === 'airport' && button) {
        button.textContent = this.airportView || this.loadingAirportView ? '空港 3D' : '空港 2D';
      }
    }
  }

  private attachCanvas(): void {
    const viewport = this.ui.mapViewport;
    this.setupShots();
    this.radar.attach(this.ui.canvas);
    this.showMap('airport');
    this.resizeObserver.observe(viewport);

    viewport.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      this.dragFrom = this.canvasPoint(event);
      this.dragged = false;
      viewport.setPointerCapture(event.pointerId);
    });
    viewport.addEventListener('pointermove', (event) => {
      if (!this.dragFrom) return;
      const point = this.canvasPoint(event);
      if (!this.dragged && Math.hypot(point.x - this.dragFrom.x, point.y - this.dragFrom.y) < 4)
        return;
      this.dragged = true;
      this.renderer.pan(this.dragFrom, point);
      this.dragFrom = point;
    });
    viewport.addEventListener('pointerup', () => {
      this.dragFrom = null;
    });
    viewport.addEventListener('pointercancel', () => {
      this.dragFrom = null;
    });
    viewport.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const rect = viewport.getBoundingClientRect();
        const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
        this.renderer.zoomAt(this.canvasPoint(event), rect.width, rect.height, factor);
      },
      { passive: false },
    );
    viewport.addEventListener('click', (event) => {
      if (this.dragged) return;
      const hit = this.renderer.pickAircraft(
        this.canvasPoint(event),
        this.engine.getAircraftManager().getAll(),
      );
      this.selectedId = hit?.id ?? null;
      this.updatePanels();
    });
    this.airportCanvas.addEventListener('webglcontextlost', () => {
      if (!this.airportView) return;
      const airportView = this.airportView;
      this.airportView = null;
      airportView.dispose();
      this.showMap(this.viewMode);
    });
  }

  private canvasPoint(event: MouseEvent): { x: number; y: number } {
    const rect = this.ui.mapViewport.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private selectAircraft(id: string): void {
    const aircraft = this.engine.getAircraftManager().get(id);
    if (!aircraft || isTerminalPhase(aircraft.phase)) return;
    this.selectedId = id;
    this.focusAircraft(aircraft);
    this.updatePanels();
  }

  // --- Controls -------------------------------------------------------------

  private attachControls(): void {
    this.ui.topBar.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
      if (!button) return;

      switch (button.dataset.action) {
        case 'timescale':
          this.cycleTimeScale();
          break;

        case 'pause':
          this.paused = !this.paused;
          break;

        case 'zoom-airport':
          this.showMap('airport');
          break;

        case 'zoom-radar':
          this.showMap('radar');
          break;

        case 'toggle-voice':
          this.toggleVoice(button);
          break;

        case 'toggle-follow':
          if (this.shot !== 'overview') this.chooseShot('overview');
          this.followSelected = !this.followSelected;
          button.textContent = this.followSelected ? '追尾: 入' : '追尾: 切';
          if (this.followSelected && this.selectedId !== null) this.applyFollow();
          break;
      }
    });

    // Strip clicks select, same as clicking the symbol on the map.
    this.ui.stripList.addEventListener('click', (event) => {
      const strip = (event.target as HTMLElement).closest<HTMLElement>('[data-aircraft-id]');
      if (!strip) return;

      const id = strip.dataset.aircraftId;
      if (id) this.selectAircraft(id);
    });

    // Command buttons go through the engine so every action is validated.
    this.ui.commandPanel.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-command]');
      if (!button) return;

      const aircraftId = button.dataset.aircraftId;
      if (!aircraftId) return;

      this.runCommand(button.dataset.command ?? '', aircraftId);
    });
  }

  /** Toggle radio audio and update the button label to match. */
  private toggleVoice(button: HTMLButtonElement): void {
    this.voiceEnabled = !this.voiceEnabled;

    if (this.radioSpeech !== null) {
      this.radioSpeech.setOptions({ muted: !this.voiceEnabled });
    }

    button.textContent = this.voiceEnabled ? '音声: 入' : '音声: 切';
    this.lastLogSignature = '';
  }

  private cycleTimeScale(): void {
    this.timeScaleIndex = (this.timeScaleIndex + 1) % TIME_SCALES.length;
    this.engine.setTimeScale(TIME_SCALES[this.timeScaleIndex]!);
  }

  /** Translate a panel button into an engine command and report the outcome. */
  private runCommand(command: string, aircraftId: string): void {
    const result = this.dispatch(command, aircraftId);

    if (!result.accepted) {
      // Rejections are shown rather than swallowed: a command that did nothing with no explanation
      // is indistinguishable from a bug.
      setStatusText(this.ui.statusLine, `拒否: ${result.rejection?.detail ?? '不明な理由'}`);
      return;
    }

    setStatusText(this.ui.statusLine, result.phraseology ?? `${command} 送信`);
  }

  private dispatch(
    command: string,
    aircraftId: string,
  ): { accepted: boolean; rejection?: { detail?: string }; phraseology?: string } {
    switch (command) {
      case 'PUSHBACK_APPROVED':
        return this.unwrap(
          this.engine.issueCommand({
            type: 'PUSHBACK_APPROVED',
            aircraftId,
            direction: this.resolvePushbackDirection(aircraftId),
          }),
        );

      case 'TAXI_CLEARANCE':
        return this.issueTaxi(aircraftId);

      case 'CLEAR_TAKEOFF': {
        // Phase B: When multiple runways are active, let the player choose which one.
        const airport = this.engine.getAirport();
        const scenario = this.engine.getScenarioManager()?.scenario;
        const activeRunways = scenario?.activeRunways ?? [];
        if (activeRunways.length > 1) {
          this.pendingRunwayAircraftId = aircraftId;
          const wind = this.engine.getRadioSystem().wind;
          this.runwaySelectionPanel?.open(
            airport,
            activeRunways,
            wind.headingDegrees,
            wind.speedKnots,
          );
          return { accepted: true, phraseology: '滑走路選択パネルを開きました' };
        }
        return this.unwrap(
          this.engine.issueCommand({
            type: 'CLEAR_TAKEOFF',
            aircraftId,
            runway: this.resolveRunwayFor(aircraftId),
          }),
        );
      }

      case 'CLEAR_TO_LAND': {
        // Phase B: Same runway selection for arrivals.
        const airport = this.engine.getAirport();
        const scenario = this.engine.getScenarioManager()?.scenario;
        const activeRunways = scenario?.activeRunways ?? [];
        if (activeRunways.length > 1) {
          this.pendingRunwayAircraftId = aircraftId;
          const wind = this.engine.getRadioSystem().wind;
          this.runwaySelectionPanel?.open(
            airport,
            activeRunways,
            wind.headingDegrees,
            wind.speedKnots,
          );
          return { accepted: true, phraseology: '滑走路選択パネルを開きました' };
        }
        return this.unwrap(
          this.engine.issueCommand({
            type: 'CLEAR_TO_LAND',
            aircraftId,
            runway: this.resolveRunwayFor(aircraftId),
          }),
        );
      }

      case 'CHANGE_ALTITUDE_3000':
        return this.unwrap(
          this.engine.issueCommand({
            type: 'CHANGE_ALTITUDE',
            aircraftId,
            altitude: altitudeMSL(3000),
          }),
        );

      case 'CHANGE_ALTITUDE_PROMPT': {
        // Phase B: Open the instruction panel for altitude instead of window.prompt().
        const aircraft = this.engine.getAircraftManager().get(aircraftId);
        const airport = this.engine.getAirport();
        this.instructionPanel?.open('ALTITUDE', aircraft ?? null, airport);
        return { accepted: true, phraseology: '高度設定パネルを開きました' };
      }

      case 'CONTINUE_APPROACH':
      case 'STAND_BY':
      case 'GO_AROUND':
        return this.unwrap(this.engine.issueCommand({ type: command, aircraftId }));

      case 'SET_SPEED_15':
        return this.unwrap(
          this.engine.issueCommand({ type: 'CHANGE_SPEED', aircraftId, speed: knots(15) }),
        );

      case 'SET_SPEED_30':
        return this.unwrap(
          this.engine.issueCommand({ type: 'CHANGE_SPEED', aircraftId, speed: knots(30) }),
        );

      case 'SET_SPEED_250':
        return this.unwrap(
          this.engine.issueCommand({ type: 'CHANGE_SPEED', aircraftId, speed: knots(250) }),
        );

      case 'SET_SPEED_280':
        return this.unwrap(
          this.engine.issueCommand({ type: 'CHANGE_SPEED', aircraftId, speed: knots(280) }),
        );

      case 'SET_SPEED_180':
        return this.unwrap(
          this.engine.issueCommand({ type: 'CHANGE_SPEED', aircraftId, speed: knots(180) }),
        );

      case 'SET_SPEED_PROMPT': {
        // Phase B: Open the instruction panel for speed instead of window.prompt().
        const aircraft = this.engine.getAircraftManager().get(aircraftId);
        const airport = this.engine.getAirport();
        this.instructionPanel?.open('SPEED', aircraft ?? null, airport);
        return { accepted: true, phraseology: '速度設定パネルを開きました' };
      }

      case 'HOLD_SHORT':
        return this.unwrap(
          this.engine.issueCommand({
            type: 'HOLD_SHORT',
            aircraftId,
            runway: this.resolveRunwayFor(aircraftId),
          }),
        );

      case 'CANCEL_HOLD_SHORT':
        return this.unwrap(this.engine.issueCommand({ type: 'CANCEL_HOLD_SHORT', aircraftId }));

      case 'STOP_TAXI':
        return this.unwrap(this.engine.issueCommand({ type: 'STOP_TAXI', aircraftId }));

      case 'RESUME_TAXI':
        return this.unwrap(this.engine.issueCommand({ type: 'RESUME_TAXI', aircraftId }));

      case 'CLEAR_APPROACH':
        return this.unwrap(this.engine.issueCommand({ type: 'CLEAR_APPROACH', aircraftId }));

      case 'LINE_UP_AND_WAIT':
        return this.unwrap(
          this.engine.issueCommand({
            type: 'LINE_UP_AND_WAIT',
            aircraftId,
            runway: this.resolveRunwayFor(aircraftId),
          }),
        );

      case 'CROSS_RUNWAY':
        return this.unwrap(
          this.engine.issueCommand({
            type: 'CROSS_RUNWAY',
            aircraftId,
            runway: this.resolveRunwayFor(aircraftId),
          }),
        );

      case 'CHANGE_HEADING': {
        // Phase B: Open the instruction panel for heading instead of window.prompt().
        const aircraft = this.engine.getAircraftManager().get(aircraftId);
        const airport = this.engine.getAirport();
        this.instructionPanel?.open('HEADING', aircraft ?? null, airport);
        return { accepted: true, phraseology: '針路設定パネルを開きました' };
      }

      default:
        return { accepted: false, rejection: { detail: `未対応の指令: ${command}` } };
    }
  }

  /** Phase B: Execute an instruction from the panel. */
  private executeInstruction(kind: InstructionKind, value: number, aircraftId: string): void {
    let result: { accepted: boolean; rejection?: { detail?: string }; phraseology?: string };

    switch (kind) {
      case 'HEADING':
        result = this.unwrap(
          this.engine.issueCommand({
            type: 'CHANGE_HEADING',
            aircraftId,
            heading: value as HeadingDegrees,
          }),
        );
        break;
      case 'ALTITUDE':
        result = this.unwrap(
          this.engine.issueCommand({
            type: 'CHANGE_ALTITUDE',
            aircraftId,
            altitude: altitudeMSL(value),
          }),
        );
        break;
      case 'SPEED':
        result = this.unwrap(
          this.engine.issueCommand({
            type: 'CHANGE_SPEED',
            aircraftId,
            speed: knots(value),
          }),
        );
        break;
    }

    if (!result.accepted) {
      setStatusText(this.ui.statusLine, `拒否: ${result.rejection?.detail ?? '不明な理由'}`);
      return;
    }
    setStatusText(this.ui.statusLine, result.phraseology ?? `${kind} 送信`);
  }

  /** Phase B: Confirm the runway chosen in the selection panel and issue the pending clearance. */
  private confirmRunwaySelection(runwayId: string): void {
    const aircraftId = this.pendingRunwayAircraftId;
    if (aircraftId === null) return;
    this.pendingRunwayAircraftId = null;

    const aircraft = this.engine.getAircraftManager().get(aircraftId);
    if (!aircraft) return;
    const isArrival = aircraft.operation === 'ARRIVAL';

    const result = isArrival
      ? this.unwrap(
          this.engine.issueCommand({ type: 'CLEAR_TO_LAND', aircraftId, runway: runwayId }),
        )
      : this.unwrap(
          this.engine.issueCommand({ type: 'CLEAR_TAKEOFF', aircraftId, runway: runwayId }),
        );

    if (!result.accepted) {
      setStatusText(this.ui.statusLine, `拒否: ${result.rejection?.detail ?? '不明な理由'}`);
      return;
    }
    setStatusText(this.ui.statusLine, result.phraseology ?? `${runwayId} 許可送信`);
  }

  /**
   * Issue a taxi clearance to the active runway's holding point.
   *
   * Spec §5 asks for route choice. The first press computes candidate routes and shows them in the
   * status line; pressing again issues the currently selected one, and the route-choice buttons that
   * appear let the player switch. With a single candidate there is nothing to choose, so it issues
   * immediately as before.
   */
  /**
   * Resolve the pushback direction from the aircraft's assigned gate.
   *
   * The gate data carries a pushbackDirection per stand; hard-coding RIGHT meant every
   * aircraft pushed back the same way regardless of where it was parked. Falls back to
   * RIGHT when the gate is unknown, matching the previous behaviour.
   */
  private resolvePushbackDirection(aircraftId: string): 'LEFT' | 'RIGHT' {
    const aircraft = this.engine.getAircraftManager().get(aircraftId);
    if (!aircraft?.assignedGate) return 'RIGHT';

    const gate = this.engine
      .getAirport()
      .gates.find((g) => g.id === aircraft.assignedGate || g.number === aircraft.assignedGate);

    return gate?.pushbackDirection ?? 'RIGHT';
  }

  /**
   * Resolve which runway a command should name for an aircraft.
   *
   * The order of preference is: the runway already assigned to the aircraft (which a previous
   * clearance set), then the scenario's active runways, then the airport's first runway. This
   * replaces hard-coded ids that only worked at one airport.
   */
  private resolveRunwayFor(aircraftId: string): string {
    const aircraft = this.engine.getAircraftManager().get(aircraftId);
    if (aircraft?.assignedRunway) return aircraft.assignedRunway;

    const scenario = this.engine.getScenarioManager()?.scenario;
    const activeRunways = scenario?.activeRunways;
    if (activeRunways && activeRunways.length > 0) {
      const airport = this.engine.getAirport();
      const match = airport.runways.find((r) => activeRunways.includes(r.id));
      if (match) return match.id;
    }

    return getActiveRunway(this.engine.getAirport()).id;
  }

  private issueTaxi(aircraftId: string): {
    accepted: boolean;
    rejection?: { detail?: string };
    phraseology?: string;
  } {
    const aircraft = this.engine.getAircraftManager().get(aircraftId);
    if (!aircraft) return { accepted: false, rejection: { detail: '航空機が見つかりません' } };

    const graph = this.engine.getTaxiwayGraph();
    const runwayId = this.resolveRunwayFor(aircraftId);
    const runway =
      this.engine.getAirport().runways.find((r) => r.id === runwayId) ??
      getActiveRunway(this.engine.getAirport());
    const holdPoint = holdingPointNodeId(runway, 'RIGHT');

    // The origin is the node nearest the aircraft's actual position, not a stand name assembled from
    // its assignment. Building the id from `assignedGate` worked only while every schedule entry named
    // a gate, and fell back to GATE_1 otherwise — which would route an aircraft from the wrong stand
    // with no error. Deriving it from position is correct for any aircraft wherever it happens to be,
    // including one that has been pushed clear of its stand.
    const origin = resolveTaxiOrigin(graph, aircraft.position);

    if (origin === null) {
      return { accepted: false, rejection: { detail: '航空機が taxi network 外にいます' } };
    }

    const candidates = graph.findCandidateRoutes(origin, holdPoint, 3);
    if (candidates.length === 0) {
      return { accepted: false, rejection: { detail: `経路が見つかりません (${origin})` } };
    }

    // One candidate: nothing to choose, issue it directly.
    if (candidates.length === 1 || this.taxiChoiceAircraftId !== aircraftId) {
      this.taxiChoiceAircraftId = aircraftId;
      this.taxiChoiceIndex = 0;
      this.renderTaxiChoices(aircraftId, candidates);

      // With several candidates the first press only presents them; the player confirms.
      if (candidates.length > 1) {
        return {
          accepted: true,
          phraseology: `経路を${candidates.length}件提示しました。確認して再送信してください。`,
        };
      }
    }

    const route = candidates[this.taxiChoiceIndex] ?? candidates[0]!;

    // The choice is resolved: drop the pending state so the candidate overlay clears.
    this.taxiChoiceAircraftId = null;
    this.pendingCandidates = null;
    this.ui.commandPanel.querySelector('.taxi-choice-group')?.remove();

    return this.unwrap(
      this.engine.issueCommand({
        type: 'TAXI_CLEARANCE',
        aircraftId,
        routeNodeIds: route.nodeIds,
        destination: holdPoint,
      }),
    );
  }

  /** Which aircraft the pending taxi choice belongs to, and which candidate is selected. */
  private taxiChoiceAircraftId: string | null = null;
  private taxiChoiceIndex = 0;

  /** The candidates currently on offer, kept for map overlay while the choice is pending. */
  private pendingCandidates: readonly TaxiRoute[] | null = null;

  /** Render route-choice buttons under the command panel for the pending taxi. */
  private renderTaxiChoices(aircraftId: string, candidates: readonly TaxiRoute[]): void {
    const host = this.ui.commandPanel;
    host.querySelector('.taxi-choice-group')?.remove();

    this.pendingCandidates = candidates.length >= 2 ? candidates : null;

    if (candidates.length < 2) return;

    const group = document.createElement('div');
    group.className = 'taxi-choice-group';

    const label = document.createElement('div');
    label.className = 'taxi-choice-label';
    label.textContent = 'タクシー経路を選択:';
    group.append(label);

    candidates.forEach((route, index) => {
      const button = document.createElement('button');
      button.className = 'btn btn-command';
      button.type = 'button';
      button.dataset.taxiRoute = String(index);

      // Show what the player is actually choosing between: length and rough taxi time
      // at a standard 20 kt, so the decision is informed rather than a node count.
      const metres = Math.round(route.totalDistanceMeters);
      const minutes = Math.max(1, Math.round(route.estimatedTimeSeconds(20) / 60));
      button.textContent = `経路 ${index + 1}（${metres} m / 約${minutes}分）`;

      if (index === this.taxiChoiceIndex) button.classList.add('btn-selected');

      button.addEventListener('click', () => {
        this.taxiChoiceIndex = index;
        this.renderTaxiChoices(aircraftId, candidates);
      });

      group.append(button);
    });

    host.append(group);
  }

  /** Normalise a CommandResult into the shape the status line expects. */
  private unwrap(result: {
    accepted: boolean;
    rejection?: { detail?: string };
    phraseology?: string;
  }): { accepted: boolean; rejection?: { detail?: string }; phraseology?: string } {
    return result;
  }
}

/** Write status text. Kept local so the panels module stays free of engine knowledge. */
function setStatusText(container: HTMLElement, text: string): void {
  container.textContent = text;
}

/** Inject the stylesheet once per document. */
function injectStyles(): void {
  if (document.getElementById('atc-ui-styles')) return;

  const style = document.createElement('style');
  style.id = 'atc-ui-styles';
  style.textContent = UI_STYLES;
  document.head.append(style);
}

/**
 * Predict a few future positions by extrapolating heading and speed.
 *
 * This is deliberately simple: constant-velocity dead reckoning at one-second intervals. A full
 * trajectory would need the flight model, which lives in the engine; the strip's purpose is to hint
 * at direction of travel so the player can anticipate a conflict, not to predict it exactly.
 */
function predictFuturePositions(state: AircraftState, steps: number): WorldPosition[] {
  const positions: WorldPosition[] = [];

  // Ground aircraft are excluded: their future is along the taxi route, already drawn as an overlay.
  if (state.phase === 'AT_GATE' || state.phase === 'PUSHBACK' || state.phase === 'TAXI_OUT') {
    return positions;
  }

  const headingRad = (state.heading * Math.PI) / 180;
  // Speed is in knots; convert to metres per second for a per-second step.
  const metresPerSecond = (state.speed * 1852) / 3600;

  let x = state.position.x;
  let y = state.position.y;

  for (let i = 0; i < steps; i++) {
    x += Math.sin(headingRad) * metresPerSecond;
    y -= Math.cos(headingRad) * metresPerSecond;
    positions.push({ x, y });
  }

  return positions;
}

/** Short weather summary for the top bar: visibility class plus wind. */
function formatWeather(visibility: number, windDirection: number, windSpeed: number): string {
  const visibilityText = visibility >= 10_000 ? 'CAVOK' : `${(visibility / 1000).toFixed(0)}km`;
  const wind = `${String(Math.round(windDirection / 10) * 10).padStart(3, '0')}/${String(Math.round(windSpeed)).padStart(2, '0')}kt`;
  return `${visibilityText} ${wind}`;
}

/** Japanese labels for score components. */
function componentLabel(name: string): string {
  switch (name) {
    case 'safety':
      return '安全';
    case 'punctuality':
      return '定時性';
    case 'efficiency':
      return '効率';
    case 'procedure':
      return '手順';
    default:
      return name;
  }
}

/** Convenience entry point used by main.ts and the stage-select screen. */
export function startGame(
  root: HTMLElement,
  scenario?: ScenarioDefinition,
  duty?: ControlSection,
): GameController {
  return new GameController(root, scenario, duty);
}

/** Re-exported so callers can type a selection without importing the domain layer. */
export type { AircraftState };
