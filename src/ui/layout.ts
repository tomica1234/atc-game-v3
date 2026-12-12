/**
 * Builds the DOM shell: canvas, panels, and their arrangement.
 *
 * Plain DOM rather than a framework. React is not installed, the component count is small, and the
 * simulation already pushes state through a subscription — a framework would add a build dependency
 * and a reconciliation layer without removing much. The panels are rebuilt from text on each update,
 * which at this scale (a handful of aircraft, a scrolling log) costs less than the frame budget.
 */

import { getAirport } from '../core/airport/airport-registry';

/** Identifiers for the elements the UI code needs to reach. */
export interface UiElements {
  readonly canvas: HTMLCanvasElement;
  readonly mapViewport: HTMLElement;
  readonly mapLabels: HTMLElement;
  readonly mapMode: HTMLElement;
  readonly runwayStatus: HTMLElement;
  readonly topBar: HTMLElement;
  readonly stripList: HTMLElement;
  readonly radioLog: HTMLElement;
  readonly commandPanel: HTMLElement;
  readonly detailPanel: HTMLElement;
  readonly warningsPanel: HTMLElement;
  readonly statusLine: HTMLElement;
}

/** Create the whole shell inside `root` and return the elements to drive. */
export function buildUi(
  root: HTMLElement,
  airport = getAirport('FAKE'),
  duty?: string,
): UiElements {
  root.innerHTML = '';

  const shell = el('div', 'shell');

  // --- Top bar -------------------------------------------------------------
  const topBar = el('div', 'top-bar');
  topBar.append(
    el('span', 'brand', `${airport.nameJa ?? airport.name}  ${airport.icaoCode}`),
    // Stage name and progress are filled by updateTopBar once the scenario is known.
    el('span', 'stage-name', ''),
    el('span', 'duty', duty ?? ''),
    el('span', 'clock', 'T+00:00'),
    el('span', 'progress', ''),
    el('span', 'weather', ''),
    el('span', 'runway-info', ''),
    el('span', 'safety', ''),
    el('span', 'score', '---'),
    el('span', 'spacer'),
    el('button', 'btn', '速度 x1', { dataset: { action: 'timescale' } }),
    el('button', 'btn', '一時停止', { dataset: { action: 'pause' } }),
    el('button', 'btn', '空港 3D', { dataset: { action: 'zoom-airport' } }),
    el('button', 'btn', '広域レーダー', { dataset: { action: 'zoom-radar' } }),
    el('button', 'btn', '音声: 入', { dataset: { action: 'toggle-voice' } }),
    el('button', 'btn', '追尾: 切', { dataset: { action: 'toggle-follow' } }),
  );

  // --- Main area: strips | canvas | radio ----------------------------------
  const main = el('div', 'main');

  const leftPanel = el('div', 'panel panel-left');
  leftPanel.append(el('h2', 'panel-title', 'フライトストリップ'));
  const stripList = el('div', 'strip-list');
  leftPanel.append(stripList);

  // Selected-aircraft detail sits below the strips in the same column. It has to be appended here:
  // building it and returning it without attaching leaves updateDetailPanel writing into a node that
  // is not in the document, so nothing appears on screen no matter what is passed to it.
  const detailPanel = el('div', 'panel-detail');
  detailPanel.append(el('p', 'hint', '航空機を選択してください'));
  leftPanel.append(detailPanel);

  const warningsPanel = el('div', 'panel-warnings');
  warningsPanel.append(el('p', 'hint', '警告なし'));
  leftPanel.append(warningsPanel);

  const center = el('div', 'center');
  const canvas = document.createElement('canvas');
  canvas.className = 'map';
  const mapViewport = el('div', 'map-viewport');
  mapViewport.setAttribute('aria-label', '航空機の位置と空港の地図');
  const mapLabels = el('div', 'map-labels');
  mapLabels.setAttribute('aria-hidden', 'true');
  const mapMode = el('div', 'map-mode');
  const runwayStatus = el('div', 'map-runways');
  runwayStatus.setAttribute('aria-label', '滑走路の占有状況');
  mapViewport.append(canvas, mapLabels, mapMode, runwayStatus);
  center.append(mapViewport);

  const statusLine = el('div', 'status-line', '');

  const rightPanel = el('div', 'panel panel-right');
  rightPanel.append(el('h2', 'panel-title', '無線ログ'));
  const radioLog = el('div', 'radio-log');
  rightPanel.append(radioLog);

  main.append(leftPanel, center, rightPanel);

  // --- Command panel -------------------------------------------------------
  const commandPanel = el('div', 'panel-command');
  commandPanel.append(el('h2', 'panel-title', '指令'));

  const shellParts: HTMLElement[] = [topBar, main, commandPanel];
  for (const part of shellParts) shell.append(part);

  center.append(statusLine);
  root.append(shell);

  return {
    canvas,
    mapViewport,
    mapLabels,
    mapMode,
    runwayStatus,
    topBar,
    stripList,
    radioLog,
    commandPanel,
    detailPanel,
    warningsPanel,
    statusLine,
  };
}

/** Create an element with a class list and optional text or dataset. */
function el(
  tag: string,
  className: string,
  text?: string,
  options: { dataset?: Record<string, string> } = {},
): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;

  if (text !== undefined) node.textContent = text;
  if (options.dataset) {
    for (const [key, value] of Object.entries(options.dataset)) {
      node.dataset[key] = value;
    }
  }

  return node;
}

export { el };
