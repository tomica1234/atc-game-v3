/**
 * Phase B: Runway selection panel with wind component computation.
 *
 * When the player issues CLEAR_TAKEOFF or CLEAR_TO_LAND on a multi-runway airport,
 * this panel shows available runways with headwind/crosswind components computed from
 * current wind conditions:
 *   Vhead = Vwind × cos(windDir − rwyHdg)
 *   Vcross = Vwind × sin(windDir − rwyHdg)
 *
 * Positive Vhead = headwind (favorable). Negative = tailwind.
 * Positive Vcross = wind from the right.
 */

import type { AirportData } from '../core/airport/airport-data';
import { el } from './layout';

export interface RunwaySelectionCallbacks {
  onSelect(runwayId: string): void;
  onCancel(): void;
}

export class RunwaySelectionPanel {
  private readonly container: HTMLElement;
  private readonly callbacks: RunwaySelectionCallbacks;
  private visible = false;

  constructor(container: HTMLElement, callbacks: RunwaySelectionCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  /** Show the panel with available runways and wind components. */
  open(
    airport: AirportData,
    activeRunways: readonly string[],
    windDirDeg: number,
    windSpeedKt: number,
  ): void {
    this.visible = true;
    this.render(airport, activeRunways, windDirDeg, windSpeedKt);
  }

  /** Hide the panel. */
  close(): void {
    this.visible = false;
    this.container.innerHTML = '';
  }

  isVisible(): boolean {
    return this.visible;
  }

  private render(
    airport: AirportData,
    activeRunways: readonly string[],
    windDirDeg: number,
    windSpeedKt: number,
  ): void {
    this.container.innerHTML = '';

    const panel = el('div', 'runway-selection-panel');

    // Header.
    const header = el('div', 'rs-header', '滑走路を選択');
    panel.append(header);

    // Wind info.
    const windInfo = el('div', 'rs-wind-info');
    windInfo.textContent = `風: ${String(Math.round(windDirDeg)).padStart(3, '0')}° / ${Math.round(windSpeedKt)} kt`;
    panel.append(windInfo);

    // Runway list.
    const list = el('div', 'rs-list');

    for (const rwyId of activeRunways) {
      const runway = airport.runways.find((r) => r.id === rwyId);
      if (!runway) continue;

      const components = computeWindComponents(windDirDeg, windSpeedKt, runway.physicalHeadingTrue);

      const row = el('div', 'rs-row');

      const label = el('span', 'rs-label', `RWY ${runway.designation} (${rwyId})`);
      row.append(label);

      const headwind = el(
        'span',
        `rs-component ${components.headwind >= 0 ? 'favorable' : 'unfavorable'}`,
      );
      headwind.textContent = `Vhead: ${components.headwind >= 0 ? '+' : ''}${Math.round(components.headwind)} kt`;
      row.append(headwind);

      const crosswind = el('span', 'rs-component');
      crosswind.textContent = `Vcross: ${components.crosswind >= 0 ? '+' : ''}${Math.round(components.crosswind)} kt`;
      row.append(crosswind);

      const selectBtn = el('button', 'btn rs-select', '選択');
      (selectBtn as HTMLButtonElement).type = 'button';
      selectBtn.addEventListener('click', () => {
        this.callbacks.onSelect(rwyId);
        this.close();
      });
      row.append(selectBtn);

      list.append(row);
    }

    panel.append(list);

    // Cancel button.
    const cancelBtn = el('button', 'btn rs-cancel', 'キャンセル');
    (cancelBtn as HTMLButtonElement).type = 'button';
    cancelBtn.addEventListener('click', () => {
      this.callbacks.onCancel();
      this.close();
    });
    panel.append(cancelBtn);

    this.container.append(panel);
  }
}

export interface WindComponents {
  readonly headwind: number;
  readonly crosswind: number;
}

/**
 * Compute headwind and crosswind components for a runway.
 *
 * Vhead = Vwind × cos(windDir − rwyHdg)
 * Vcross = Vwind × sin(windDir − rwyHdg)
 *
 * windDir is the direction the wind comes FROM (meteorological convention).
 * rwyHdg is the runway's physical heading (direction of travel).
 * Positive headwind = into the nose. Positive crosswind = from the right.
 */
export function computeWindComponents(
  windDirDeg: number,
  windSpeedKt: number,
  rwyHdgDeg: number,
): WindComponents {
  const angleDiff = ((windDirDeg - rwyHdgDeg) * Math.PI) / 180;
  return {
    headwind: windSpeedKt * Math.cos(angleDiff),
    crosswind: windSpeedKt * Math.sin(angleDiff),
  };
}
