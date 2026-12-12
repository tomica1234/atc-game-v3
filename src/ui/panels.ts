/**
 * Renders panel contents from simulation state.
 *
 * Each function takes what it needs and writes text into a container. They are deliberately dumb: no
 * caching, no diffing, no event handling. The caller decides when to call them, which keeps the
 * update cadence tied to the frame loop rather than hidden inside a component tree.
 */

import type { AircraftState, ControlSection } from '../core/domain/aircraft-types';
import {
  isPilotTransmission,
  type LoggedMessage,
  type RadioMessage,
} from '../core/radio/radio-message';
import { isPhaseValid } from '../core/commands/command-validator';
import { el } from './layout';

/**
 * Phase names shown to the player, in Japanese. Internal identifiers stay English.
 *
 * Exported so a test can assert every phase has a label: a missing entry falls back to the raw
 * identifier on screen, which is a bug that only shows up when a scenario reaches that phase.
 */
/** Japanese labels for control sections. */
const SECTION_LABELS: Record<string, string> = {
  DELIVERY: 'DEL',
  GROUND: 'GND',
  TOWER: 'TWR',
  DEPARTURE: 'DEP',
  APPROACH: 'APP',
  UNASSIGNED: '未割当',
};

/** Format a seconds-since-midnight value as HH:MM. */
function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Delay text: "+MM" or "-MM" minutes relative to the scheduled time. */
function formatDelay(state: AircraftState, scheduledSeconds: number): string {
  const delayMinutes = estimateDelayMinutes(state, scheduledSeconds);
  if (delayMinutes === null) return '';

  const sign = delayMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(delayMinutes);
  return `${sign}${String(Math.floor(abs)).padStart(2, '0')}`;
}

/**
 * Estimate delay in minutes from the scheduled time.
 *
 * The aircraft state carries the schedule but not the current clock, so this uses the phase as a
 * coarse proxy: an aircraft past the point where it should have moved is late by the phase's
 * typical offset. Returns null when there is not enough information to say.
 */
function estimateDelayMinutes(state: AircraftState, _scheduledSeconds: number): number | null {
  if (state.operation === 'DEPARTURE') {
    if (state.phase === 'AT_GATE' || state.phase === 'PUSHBACK') return 0;
    return PHASE_DELAY_ESTIMATE[state.phase] ?? 0;
  }

  return PHASE_DELAY_ESTIMATE_ARRIVAL[state.phase] ?? null;
}

/** Coarse delay estimates by phase for departures, in minutes. */
const PHASE_DELAY_ESTIMATE: Record<string, number> = {
  TAXI_OUT: 1,
  WAITING_BEFORE_RUNWAY: 2,
  TAKEOFF_ROLL: 2,
  INITIAL_CLIMB: 3,
  EN_ROUTE_DEPARTURE: 3,
  EXITED_AIRSPACE: 3,
};

/** Coarse delay estimates by phase for arrivals, in minutes. */
const PHASE_DELAY_ESTIMATE_ARRIVAL: Record<string, number> = {
  EN_ROUTE_ARRIVAL: 0,
  DESCENT: 1,
  APPROACH: 2,
  FINAL_APPROACH: 2,
  TOUCHDOWN: 3,
  LANDING_ROLL: 3,
  TAXI_IN: 4,
  AT_GATE_COMPLETED: 4,
};

export const PHASE_LABELS: Record<string, string> = {
  AT_GATE: '搭乗口',
  PUSHBACK: 'プッシュバック',
  TAXI_OUT: '離陸前の地上走行',
  WAITING_BEFORE_RUNWAY: '滑走路手前で待機',
  ENTERING_RUNWAY: '滑走路に進入中',
  LINING_UP: '滑走路上で整列中',
  LINED_UP: '滑走路上で待機',
  TAKEOFF_ROLL: '離陸滑走',
  INITIAL_CLIMB: '上昇',
  EN_ROUTE_DEPARTURE: '出発空域',
  EXITED_AIRSPACE: '管制圏外',
  EN_ROUTE_ARRIVAL: '到着空域',
  DESCENT: '降下',
  APPROACH: 'アプローチ',
  FINAL_APPROACH: '最終進入',
  TOUCHDOWN: '接地',
  LANDING_ROLL: '着陸滑走',
  TAXI_IN: '到着後の地上走行',
  AT_GATE_COMPLETED: '完了',
  GO_AROUND: 'ゴーアラウンド',
  HOLDING: 'ホールド',
  CRASHED: '事故',
};

/** Update the top bar's clock and score readouts. */
export interface TopBarContext {
  /** Scenario name shown next to the clock. */
  readonly stageName: string;
  /** Aircraft completed so far and the scenario's requirement. */
  readonly completedCount: number;
  readonly requiredCount: number;
  /** Weather summary, e.g. "CAVOK 240/06". */
  readonly weatherText: string;
  /** Active runway designation, e.g. "27". */
  readonly runwayDesignation: string;
  /** Safety score 0-100. */
  readonly safetyScore: number;
}

export function updateTopBar(
  topBar: HTMLElement,
  atSeconds: number,
  scoreText: string,
  timeScale: number,
  paused: boolean,
  context?: TopBarContext,
): void {
  const minutes = Math.floor(atSeconds / 60);
  const seconds = Math.floor(atSeconds % 60);

  const clock = topBar.querySelector('.clock');
  if (clock) {
    clock.textContent = `T+${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  const score = topBar.querySelector('.score');
  if (score) score.textContent = scoreText;

  if (context !== undefined) {
    const stageName = topBar.querySelector('.stage-name');
    if (stageName) stageName.textContent = context.stageName;

    const progress = topBar.querySelector('.progress');
    if (progress) progress.textContent = `完了 ${context.completedCount}/${context.requiredCount}`;

    const weather = topBar.querySelector('.weather');
    if (weather) weather.textContent = context.weatherText;

    const runwayInfo = topBar.querySelector('.runway-info');
    if (runwayInfo) runwayInfo.textContent = `R/W ${context.runwayDesignation}`;

    const safety = topBar.querySelector<HTMLElement>('.safety');
    if (safety) {
      safety.textContent = `安全 ${Math.round(context.safetyScore)}`;
      // Colour the safety indicator: green when clean, amber when degraded, red when critical.
      safety.dataset.level =
        context.safetyScore >= 90 ? 'good' : context.safetyScore >= 60 ? 'warn' : 'bad';
    }
  }

  const timescaleButton = topBar.querySelector<HTMLButtonElement>('[data-action="timescale"]');
  if (timescaleButton) timescaleButton.textContent = `速度 x${timeScale}`;

  const pauseButton = topBar.querySelector<HTMLButtonElement>('[data-action="pause"]');
  if (pauseButton) pauseButton.textContent = paused ? '再開' : '一時停止';
}

/** Rebuild the flight strip list. Selected aircraft come first. */
/** Strip list section filter state, shared across updates. */
let stripSectionFilter: ControlSection | 'ALL' = 'ALL';

/** Set the strip list section filter. Exported for tests and UI wiring. */
export function setStripSectionFilter(section: ControlSection | 'ALL'): void {
  stripSectionFilter = section;
}

const STRIP_SECTION_TABS: readonly { id: ControlSection | 'ALL'; label: string }[] = [
  { id: 'ALL', label: '全体' },
  { id: 'DELIVERY', label: 'DEL' },
  { id: 'GROUND', label: 'GND' },
  { id: 'TOWER', label: 'TWR' },
  { id: 'DEPARTURE', label: 'DEP' },
  { id: 'APPROACH', label: 'APP' },
];

export function updateStrips(
  container: HTMLElement,
  aircraft: readonly AircraftState[],
  selectedId: string | null,
): void {
  // Keep each strip mounted while its altitude and speed change.
  let tabBar = container.querySelector('.strip-section-tabs');
  if (!tabBar) {
    tabBar = el('div', 'strip-section-tabs');
    for (const tab of STRIP_SECTION_TABS) {
      const button = el('button', 'btn btn-radio-tab', tab.label) as HTMLButtonElement;
      button.type = 'button';
      button.dataset.stripSection = tab.id;
      tabBar.append(button);
    }
    container.prepend(tabBar);
  }
  for (const button of tabBar.querySelectorAll<HTMLButtonElement>('[data-strip-section]')) {
    button.classList.toggle('btn-selected', button.dataset.stripSection === stripSectionFilter);
    button.onclick = () => {
      const tab = STRIP_SECTION_TABS.find((item) => item.id === button.dataset.stripSection);
      if (tab) setStripSectionFilter(tab.id);
      updateStrips(container, aircraft, selectedId);
    };
  }

  const visible =
    stripSectionFilter === 'ALL'
      ? aircraft
      : aircraft.filter((state) => state.controlSection === stripSectionFilter);
  const scheduledAt = (state: AircraftState): number =>
    state.operation === 'DEPARTURE' ? state.scheduledDeparture : state.scheduledArrival;
  const ordered = [...visible].sort((a, b) => {
    if (a.id === selectedId) return -1;
    if (b.id === selectedId) return 1;
    return (
      Number(b.hasPendingRequest) - Number(a.hasPendingRequest) || scheduledAt(a) - scheduledAt(b)
    );
  });

  const existing = new Map(
    [...container.querySelectorAll<HTMLElement>('.strip[data-aircraft-id]')].map(
      (strip) => [strip.dataset.aircraftId, strip] as const,
    ),
  );
  let empty = container.querySelector('.strip-empty');
  if (!empty && !ordered.length) {
    empty = el('p', 'hint strip-empty', '航空機なし');
    container.append(empty);
  }
  if (empty && ordered.length) empty.remove();

  let next = tabBar.nextElementSibling;
  for (const state of ordered) {
    const strip = existing.get(state.id) ?? buildStrip(state);
    existing.delete(state.id);
    if (strip !== next) container.insertBefore(strip, next);
    next = strip.nextElementSibling;

    strip.classList.toggle('strip-selected', state.id === selectedId);
    strip.setAttribute('aria-pressed', String(state.id === selectedId));
    strip.querySelector<HTMLElement>('.strip-alert')!.hidden = !state.hasPendingRequest;
    const scheduledSeconds = scheduledAt(state);
    const section = SECTION_LABELS[state.controlSection] ?? state.controlSection;
    const parts: Record<string, string> = {
      '.strip-line2': `${Math.round(state.altitude)}ft  ${Math.round(state.speed)}kt`,
      '.strip-line3': `${formatClock(scheduledSeconds)}  ${formatDelay(state, scheduledSeconds)}`,
      '.strip-line4': `${section} · ${PHASE_LABELS[state.phase] ?? state.phase}${state.hasPendingRequest ? ' · 要応答' : ''}`,
    };
    for (const [selector, value] of Object.entries(parts)) {
      const node = strip.querySelector(selector)!;
      if (node.textContent !== value) node.textContent = value;
    }
  }
  for (const strip of existing.values()) strip.remove();
}

function buildStrip(state: AircraftState): HTMLButtonElement {
  const strip = el('button', 'strip') as HTMLButtonElement;
  strip.type = 'button';
  strip.dataset.aircraftId = state.id;
  const body = el('span', 'strip-body');
  const line1 = el('span', 'strip-line1');
  line1.append(
    el('span', `callsign ${state.operation === 'DEPARTURE' ? 'dep' : 'arr'}`, state.callsign),
    el('span', 'strip-type', state.type),
  );
  body.append(
    line1,
    el('span', 'strip-line2'),
    el('span', 'strip-line3'),
    el('span', 'strip-line4'),
  );
  strip.append(el('span', 'strip-alert', '●'), body);
  return strip;
}

/** Rebuild the radio log, newest last. */
/** Control sections offered as radio filter tabs, in display order. */
const RADIO_SECTION_TABS: readonly { id: string; label: string }[] = [
  { id: 'ALL', label: '全体' },
  { id: 'DELIVERY', label: 'DEL' },
  { id: 'GROUND', label: 'GND' },
  { id: 'TOWER', label: 'TWR' },
  { id: 'DEPARTURE', label: 'DEP' },
  { id: 'APPROACH', label: 'APP' },
];

/** The section tab currently selected, kept across updates so filtering is stable. */
let radioSectionFilter = 'ALL';

/** Set the active radio section filter. Exported for tests and the UI wiring. */
export function setRadioSectionFilter(section: string): void {
  radioSectionFilter = section;
}

interface RadioLogActions {
  readonly selectAircraft?: (id: string) => void;
  readonly replay?: (message: RadioMessage) => void;
  readonly sayAgain?: (aircraftId: string, messageId: string) => void;
}

export function updateRadioLog(
  container: HTMLElement,
  log: readonly LoggedMessage[],
  actions: RadioLogActions = {},
  jumpToLatest = false,
): void {
  const previousTop = container.scrollTop;
  const atBottom = container.scrollHeight - previousTop - container.clientHeight < 80;
  container.replaceChildren();

  // Filter by the selected section. Messages without a section (system broadcasts)
  // only show under ALL, so a filtered view never hides traffic it cannot attribute.
  const filtered =
    radioSectionFilter === 'ALL'
      ? log
      : log.filter((entry) => entry.message.section === radioSectionFilter);

  // Section tabs: clicking one refilters the log. Rendered fresh each update so the
  // selected tab is always highlighted correctly.
  const tabBar = el('div', 'radio-section-tabs');
  for (const tab of RADIO_SECTION_TABS) {
    const button = el(
      'button',
      `btn btn-radio-tab${tab.id === radioSectionFilter ? ' btn-selected' : ''}`,
      tab.label,
    ) as HTMLButtonElement;
    button.type = 'button';
    button.dataset.radioSection = tab.id;
    button.addEventListener('click', () => {
      setRadioSectionFilter(tab.id);
      updateRadioLog(container, log, actions, true);
    });
    tabBar.append(button);
  }
  container.append(tabBar);

  if (filtered.length === 0) {
    container.append(el('p', 'hint', '交信なし'));
    return;
  }

  // Only the tail is rendered. A long shift would otherwise grow the DOM without bound, and the
  // player reads recent traffic, not the whole hour.
  const tail = filtered.slice(-60);
  const latestPilotMessage = new Map<string, string>();
  for (const { message } of log) {
    if (message.aircraftId && isPilotTransmission(message)) {
      latestPilotMessage.set(message.aircraftId, message.id);
    }
  }

  for (const entry of tail) {
    const message = entry.message;

    const row = el('div', `radio-row radio-${message.priority.toLowerCase()}`);
    if (!entry.acknowledged) row.classList.add('radio-unacked');

    const total = Math.floor(message.atSeconds);
    const minutes = String(Math.floor(total / 60)).padStart(2, '0');
    const seconds = String(total % 60).padStart(2, '0');
    row.append(el('span', 'radio-time', `${minutes}:${seconds}`));

    const body = el('div', 'radio-body');
    body.append(el('div', 'radio-from', `${message.from} → ${message.to}`));
    const transcript = el('div', 'radio-text', message.text);
    transcript.lang = 'en';
    body.append(transcript);

    // The Japanese gloss is shown when the simulator provides one, as a help rather than a
    // replacement: the phraseology is what the aircraft actually heard.
    if (message.textJa) body.append(el('div', 'radio-ja', message.textJa));

    const controls = el('div', 'radio-actions');
    const select = actions.selectAircraft;
    const id = message.aircraftId;
    if (select && id) {
      const button = el('button', 'btn radio-action', '機体へ') as HTMLButtonElement;
      button.type = 'button';
      button.addEventListener('click', () => select(id));
      controls.append(button);
    }
    const sayAgain = actions.sayAgain;
    if (sayAgain && id && latestPilotMessage.get(id) === message.id) {
      const button = el('button', 'btn radio-action', '再送を求める') as HTMLButtonElement;
      button.type = 'button';
      button.dataset.radioAction = 'say-again';
      button.title = 'Say again';
      button.addEventListener('click', () => sayAgain(id, message.id));
      controls.append(button);
    }
    const replay = actions.replay;
    if (replay) {
      const button = el('button', 'btn radio-action', '聞き直す') as HTMLButtonElement;
      button.type = 'button';
      button.addEventListener('click', () => replay(message));
      controls.append(button);
    }
    if (controls.childElementCount) body.append(controls);
    row.append(body);
    container.append(row);
  }

  container.scrollTop = atBottom || jumpToLatest ? container.scrollHeight : previousTop;
}

/** Rebuild the selected-aircraft detail panel. */
export function updateDetailPanel(container: HTMLElement, selected: AircraftState | null): void {
  container.innerHTML = '';

  if (!selected) {
    container.append(el('p', 'hint', '航空機を選択してください'));
    return;
  }

  const grid = el('div', 'detail-grid');

  const rows: readonly (readonly [string, string])[] = [
    ['コールサイン', selected.callsign],
    ['機種', selected.type],
    ['運航', selected.operation === 'DEPARTURE' ? '出港' : '着港'],
    ['状態', PHASE_LABELS[selected.phase] ?? selected.phase],
    ['高度', `${Math.round(selected.altitude)} ft`],
    ['速度', `${Math.round(selected.speed)} kt`],
    ['針路', `${Math.round(selected.heading)}°`],
    ['垂直速度', `${Math.round(selected.verticalSpeed)} fpm`],
    [
      '目標高度',
      selected.targetAltitude === null ? '—' : `${Math.round(selected.targetAltitude)} ft`,
    ],
    ['滑走路', selected.assignedRunway ?? '—'],
    ['搭乗口', selected.assignedGate ?? '—'],
    ['目的地', selected.destinationAirport],
  ];

  for (const [label, value] of rows) {
    grid.append(el('div', 'detail-label', label));
    grid.append(el('div', 'detail-value', value));
  }

  container.append(grid);
}

/** Rebuild the command panel with buttons appropriate to the selection. */
export function updateCommandPanel(container: HTMLElement, selected: AircraftState | null): void {
  // Keep the heading and any taxi-choice group the controller rendered, replace the rest.
  // The choice group lives outside the command list so it survives rebuilds triggered by phase or
  // speed changes; without this it was deleted every time the panel refreshed.
  const preserved = new Set<HTMLElement>();
  for (const child of [...container.children]) {
    if (
      child instanceof HTMLElement &&
      (child.matches('.instruction-container, .runway-selection-container') ||
        child.querySelector('[data-taxi-route]'))
    ) {
      preserved.add(child);
    }
  }

  // Remove every non-heading, non-preserved child. Children are collected first because removing
  // while iterating a live HTMLCollection shifts indices.
  for (const child of [...container.children]) {
    if (child === container.firstElementChild) continue;
    if (preserved.has(child as HTMLElement)) continue;
    container.removeChild(child);
  }

  if (!selected) {
    container.append(
      el('p', 'hint', '機体またはフライトストリップを選択すると、出せる指示が表示されます。'),
    );
    return;
  }

  const header = el(
    'div',
    'command-flight',
    `${selected.callsign} · ${selected.awaitingLandingClearance ? '進入継続中・着陸許可待ち' : (PHASE_LABELS[selected.phase] ?? selected.phase)}`,
  );
  container.append(header);
  const group = el('div', 'command-group');

  // Which commands are offered depends on phase, because most are invalid otherwise. Rather than
  // grey out everything, only the plausible ones are shown — the validator still has the final word.
  const commands: readonly { label: string; command: string }[] = availableCommands(selected);

  if (commands.length === 0) {
    group.append(el('p', 'hint', 'この状態では指令できません'));
  }

  for (const [index, entry] of commands.entries()) {
    const pending = index === 0 && selected.hasPendingRequest;
    const button = el(
      'button',
      `btn btn-command${pending ? ' btn-pending-request' : ''}`,
      entry.label,
    );
    if (pending) button.title = 'この機体から無線が入っています';
    button.dataset.command = entry.command;
    button.dataset.aircraftId = selected.id;
    group.append(button);
  }

  container.append(group);
}

/** Commands that make sense for an aircraft in its current phase. Exported for testing. */
export function availableCommands(
  state: AircraftState,
): readonly { label: string; command: string }[] {
  const commands: { label: string; command: string }[] = [];

  switch (state.phase) {
    case 'AT_GATE':
      commands.push({ label: 'プッシュバック承認', command: 'PUSHBACK_APPROVED' });
      break;

    case 'PUSHBACK':
      if (state.clearance === null)
        commands.push({ label: '地上走行を許可（待機点へ）', command: 'TAXI_CLEARANCE' });
      break;

    case 'TAXI_OUT': {
      // The taxi route is derived from the graph, so the player issues it rather than drawing one.
      commands.push({ label: 'タクシー許可（待機点へ）', command: 'TAXI_CLEARANCE' });

      // Stop and resume let the player break a conflict without cancelling the route; the
      // aircraft holds position and continues from exactly there on resume.
      if (state.taxiStopped) {
        commands.push({ label: 'タクシー再開', command: 'RESUME_TAXI' });
      } else {
        commands.push({ label: '位置保持（停止）', command: 'STOP_TAXI' });
      }

      // Spec §4: hold short and speed control exist in the engine and must be reachable. A taxiing
      // aircraft can be told to slow down or stop before the runway without cancelling its route.
      commands.push({ label: '速度 15 kt', command: 'SET_SPEED_15' });
      commands.push({ label: '速度 30 kt', command: 'SET_SPEED_30' });
      commands.push({ label: '速度設定...', command: 'SET_SPEED_PROMPT' });

      // Crossing clearance is separate from taxi clearance per P0-2.3. An aircraft that needs
      // to cross an active runway while taxiing requires explicit authorization.
      commands.push({ label: '滑走路横断', command: 'CROSS_RUNWAY' });
      break;
    }

    case 'TAXI_IN': {
      // An arrival taxiing to its stand can also be stopped and resumed.
      if (state.taxiStopped) {
        commands.push({ label: 'タクシー再開', command: 'RESUME_TAXI' });
      } else {
        commands.push({ label: '位置保持（停止）', command: 'STOP_TAXI' });
      }
      break;
    }

    case 'WAITING_BEFORE_RUNWAY': {
      if (state.clearance?.type === 'HOLD_SHORT') {
        commands.push({ label: '手前待機を解除', command: 'CANCEL_HOLD_SHORT' });
      } else {
        commands.push({ label: '離陸許可', command: 'CLEAR_TAKEOFF' });
        commands.push({ label: '滑走路進入・待機', command: 'LINE_UP_AND_WAIT' });
        commands.push({ label: '滑走路の手前で待機', command: 'HOLD_SHORT' });
      }
      break;
    }

    case 'LINED_UP':
      if (state.clearance?.type !== 'TAKEOFF')
        commands.push({ label: '離陸許可', command: 'CLEAR_TAKEOFF' });
      break;

    // An arrival in EN_ROUTE_ARRIVAL cannot be cleared to land yet: the validator accepts that
    // clearance only from DESCENT onward, and EN_ROUTE_ARRIVAL -> DESCENT happens when an altitude is
    // assigned. Offering both buttons together left the player to discover that ordering by hitting a
    // rejection, so each phase offers only what it actually permits.
    case 'EN_ROUTE_ARRIVAL': {
      commands.push({ label: '降下開始 3000 ft', command: 'CHANGE_ALTITUDE_3000' });
      commands.push({ label: '高度設定...', command: 'CHANGE_ALTITUDE_PROMPT' });

      // Heading and speed control for arrivals: spec §4 asks for these, and the engine has them.
      commands.push({ label: '速度 250 kt', command: 'SET_SPEED_250' });
      commands.push({ label: '速度 280 kt', command: 'SET_SPEED_280' });
      commands.push({ label: '速度設定...', command: 'SET_SPEED_PROMPT' });
      commands.push({ label: '針路変更...', command: 'CHANGE_HEADING' });

      // Approach clearance is a separate instruction from landing clearance per spec §3.
      commands.push({ label: 'アプローチ許可', command: 'CLEAR_APPROACH' });
      break;
    }

    case 'DESCENT': {
      if (!state.approachCleared) {
        commands.push({ label: '進入許可', command: 'CLEAR_APPROACH' });
      } else if (state.clearance?.type !== 'LANDING') {
        commands.push({ label: '着陸許可', command: 'CLEAR_TO_LAND' });
      }
      commands.push({ label: '高度設定...', command: 'CHANGE_ALTITUDE_PROMPT' });
      commands.push({ label: '速度 180 kt', command: 'SET_SPEED_180' });
      commands.push({ label: '速度設定...', command: 'SET_SPEED_PROMPT' });
      commands.push({ label: '針路変更...', command: 'CHANGE_HEADING' });
      break;
    }

    case 'APPROACH':
    case 'FINAL_APPROACH':
      if (state.clearance?.type !== 'LANDING') {
        commands.push({ label: '着陸許可', command: 'CLEAR_TO_LAND' });
        if (state.approachCleared && !state.awaitingLandingClearance) {
          commands.push({ label: '進入継続', command: 'CONTINUE_APPROACH' });
        }
      }
      commands.push({ label: 'ゴーアラウンド', command: 'GO_AROUND' });
      commands.push({ label: '高度設定...', command: 'CHANGE_ALTITUDE_PROMPT' });
      commands.push({ label: '速度設定...', command: 'SET_SPEED_PROMPT' });
      commands.push({ label: '針路変更...', command: 'CHANGE_HEADING' });
      break;

    default:
      break;
  }

  if (state.hasPendingRequest && isPhaseValid('STAND_BY', state.phase)) {
    commands.push({ label: '応答を保留', command: 'STAND_BY' });
  }
  return commands;
}

export interface SafetyFindingView {
  readonly type: string;
  readonly text: string;
}

/**
 * Convert a safety finding into a display view. Pure so it can be tested without a DOM.
 * `callsignOf` resolves an aircraft id to its callsign; the caller supplies it because
 * only the engine knows the fleet.
 */
export function findingToView(
  f: {
    readonly type: string;
    readonly aircraft1?: string;
    readonly aircraft2?: string;
    readonly distanceMeters?: number;
    readonly lateralDistanceNM?: number;
    readonly verticalDistanceFT?: number;
    readonly spacingSeconds?: number;
    readonly runway?: string;
  },
  callsignOf: (id: string) => string,
): SafetyFindingView {
  const pair = (a?: string, b?: string): string =>
    a !== undefined && b !== undefined
      ? `${callsignOf(a)} と ${callsignOf(b)}`
      : a !== undefined
        ? callsignOf(a)
        : '?';

  switch (f.type) {
    case 'GROUND_CONFLICT':
      return {
        type: f.type,
        text: `地上接近: ${pair(f.aircraft1, f.aircraft2)} (${Math.round(f.distanceMeters ?? 0)}m)`,
      };
    case 'SEPARATION_VIOLATION':
      return {
        type: f.type,
        text: `間隔違反: ${pair(f.aircraft1, f.aircraft2)} (横 ${(f.lateralDistanceNM ?? 0).toFixed(1)}NM / 縦 ${Math.round(f.verticalDistanceFT ?? 0)}ft)`,
      };
    case 'SEPARATION_WARNING':
      return { type: f.type, text: `間接近近: ${pair(f.aircraft1, f.aircraft2)}` };
    case 'LANDING_SPACING_VIOLATION':
      return {
        type: f.type,
        text: `着陸間隔不足: ${pair(f.aircraft1, f.aircraft2)} (${f.spacingSeconds?.toFixed(0) ?? '?'}秒)`,
      };
    case 'MIXED_OPERATION_CONFLICT':
      return {
        type: f.type,
        text: `離着陸混在: ${pair(f.aircraft1, f.aircraft2)} (${f.runway ?? '?'})`,
      };
    case 'UNAUTHORIZED_RUNWAY_ENTRY':
      return { type: f.type, text: `進入権限なし: ${pair(f.aircraft1)} (${f.runway ?? '?'})` };
    default:
      return { type: 'UNKNOWN', text: '不明な警告' };
  }
}

/** Render active safety findings into the warnings panel. Exported for testing. */
export function updateWarningsPanel(
  container: HTMLElement,
  findings: readonly SafetyFindingView[],
): void {
  container.innerHTML = '';

  if (findings.length === 0) {
    container.append(el('p', 'hint', '警告なし'));
    return;
  }

  for (const finding of findings) {
    const row = el('div', `warning-row warning-${finding.type.toLowerCase()}`);
    row.textContent = finding.text;
    container.append(row);
  }
}

/** Write a one-line status message, used for command rejections. */
export function setStatus(container: HTMLElement, text: string): void {
  container.textContent = text;
}
