/**
 * Phase B: Permanent operation instruction panel.
 *
 * Replaces window.prompt() for heading, altitude, and speed commands with a persistent
 * panel that separates editing from execution. The controller adjusts values using ± buttons,
 * sees a wording preview, and confirms before the command is sent to the engine.
 *
 * Features:
 * - Compass controls: ±5° and ±10° for heading
 * - Magnetic vs true heading display (toggle)
 * - Altitude controls: ±500ft and ±1000ft + ETA estimate
 * - Speed presets with type restrictions
 * - Wording preview before execution
 * - Instruction status lifecycle indication
 */

import type { AircraftState } from '../core/domain/aircraft-types';
import type { AirportData } from '../core/airport/airport-data';
import { trueToMagnetic, normalizeHeading } from '../core/units/angle';
import { el } from './layout';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type InstructionKind = 'HEADING' | 'ALTITUDE' | 'SPEED';

export interface InstructionState {
  readonly kind: InstructionKind;
  /** Current draft value in the unit appropriate for this kind. */
  value: number;
  /** Whether to display magnetic (true) or true heading. Only for HEADING. */
  magneticMode: boolean;
}

export interface InstructionPanelCallbacks {
  onExecute(kind: InstructionKind, value: number, aircraftId: string): void;
  onCancel(): void;
}

// ---------------------------------------------------------------------------
// Speed presets by aircraft type
// ---------------------------------------------------------------------------

const SPEED_PRESETS: Record<string, readonly number[]> = {
  A320: [150, 180, 210, 250, 280, 300],
  E190: [150, 180, 210, 250],
  B777: [200, 240, 280, 300, 320, 340],
};

const DEFAULT_SPEED_PRESETS = [150, 180, 210, 250, 280, 300];

function speedPresetsFor(type: string): readonly number[] {
  return SPEED_PRESETS[type] ?? DEFAULT_SPEED_PRESETS;
}

// ---------------------------------------------------------------------------
// ETA estimation (simple: distance / groundspeed)
// ---------------------------------------------------------------------------

/**
 * Estimate time to reach target altitude at current vertical speed or standard rate.
 * Returns null if not applicable or already at target.
 */
function estimateEtaFt(
  currentAltitude: number,
  targetAltitude: number,
  currentVerticalSpeedFpm: number,
): string | null {
  const diff = targetAltitude - currentAltitude;
  if (Math.abs(diff) < 100) return '到達';

  // Use current VS if heading toward target, otherwise assume standard rate.
  const rate =
    Math.sign(currentVerticalSpeedFpm) === Math.sign(diff) && Math.abs(currentVerticalSpeedFpm) > 0
      ? Math.abs(currentVerticalSpeedFpm)
      : diff > 0
        ? 1800 // standard climb rate fpm
        : 1500; // standard descent rate fpm

  const minutes = Math.abs(diff) / rate;
  if (minutes < 1) return `${Math.round(minutes * 60)}秒`;
  return `約${Math.round(minutes)}分`;
}

// ---------------------------------------------------------------------------
// Wording preview generation
// ---------------------------------------------------------------------------

function generateWording(
  kind: InstructionKind,
  value: number,
  aircraft: AircraftState | null,
): string {
  const cs = aircraft?.callsign ?? '???';
  switch (kind) {
    case 'HEADING':
      return `${cs} 針路 ${String(Math.round(value)).padStart(3, '0')}°`;
    case 'ALTITUDE':
      return `${cs} 高度 ${Math.round(value)} ft`;
    case 'SPEED':
      return `${cs} 速度 ${Math.round(value)} kt`;
  }
}

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------

export class InstructionPanel {
  private readonly container: HTMLElement;
  private readonly callbacks: InstructionPanelCallbacks;

  private kind: InstructionKind = 'HEADING';
  private headingValue = 0;
  private altitudeValue = 0;
  private speedValue = 0;
  private magneticMode = true; // Default to magnetic for ATC communication.

  private aircraftRef: AircraftState | null = null;
  private airportRef: AirportData | null = null;

  constructor(container: HTMLElement, callbacks: InstructionPanelCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.container.hidden = true;
  }

  /** Update the panel with current aircraft state. Called on selection change or frame update. */
  update(aircraft: AircraftState | null, airport: AirportData | null): void {
    this.aircraftRef = aircraft;
    this.airportRef = airport;

    if (aircraft) {
      // Initialize values from current state when switching aircraft or opening panel.
      if (this.headingValue === 0 && this.altitudeValue === 0 && this.speedValue === 0) {
        this.headingValue = Math.round(aircraft.heading);
        this.altitudeValue = Math.round(aircraft.altitude);
        this.speedValue = Math.round(aircraft.speed);
      }
    }

    this.render();
  }

  /** Show the panel for a specific instruction kind. */
  open(kind: InstructionKind, aircraft: AircraftState | null, airport: AirportData | null): void {
    if (!aircraft) return;
    this.container.hidden = false;
    this.kind = kind;
    this.aircraftRef = aircraft;
    this.airportRef = airport;

    if (aircraft) {
      switch (kind) {
        case 'HEADING':
          this.headingValue = Math.round(aircraft.heading);
          break;
        case 'ALTITUDE':
          this.altitudeValue = Math.round(aircraft.altitude);
          break;
        case 'SPEED':
          this.speedValue = Math.round(aircraft.speed);
          break;
      }
    }

    this.render();
  }

  /** Close/hide the panel. */
  close(): void {
    this.container.hidden = true;
    this.callbacks.onCancel();
  }

  // -------------------------------------------------------------------------
  // Internal rendering
  // -------------------------------------------------------------------------

  private currentValue(): number {
    switch (this.kind) {
      case 'HEADING':
        return this.headingValue;
      case 'ALTITUDE':
        return this.altitudeValue;
      case 'SPEED':
        return this.speedValue;
    }
  }

  private setCurrentValue(v: number): void {
    switch (this.kind) {
      case 'HEADING':
        this.headingValue = normalizeHeading(((v % 360) + 360) % 360);
        break;
      case 'ALTITUDE':
        this.altitudeValue = Math.max(0, Math.min(45000, v));
        break;
      case 'SPEED':
        this.speedValue = Math.max(0, Math.min(500, v));
        break;
    }
  }

  private adjust(delta: number): void {
    this.setCurrentValue(this.currentValue() + delta);
    this.render();
  }

  private setTo(value: number): void {
    this.setCurrentValue(value);
    this.render();
  }

  private execute(): void {
    let value = this.currentValue();

    // Quantise per spec.
    switch (this.kind) {
      case 'HEADING':
        value = Math.round(value / 5) * 5;
        if (value === 360) value = 0;
        break;
      case 'ALTITUDE':
        value = Math.round(value / 500) * 500;
        break;
      case 'SPEED':
        value = Math.round(value / 5) * 5;
        break;
    }

    if (!this.aircraftRef) return;
    const id = this.aircraftRef.id;
    this.container.hidden = true;
    this.callbacks.onExecute(this.kind, value, id);
  }

  private displayHeading(): string {
    if (!this.magneticMode || !this.airportRef) {
      return `${String(Math.round(this.headingValue)).padStart(3, '0')}° T`;
    }
    const mag = trueToMagnetic(this.headingValue as never, this.airportRef.magneticVariation);
    return `${String(Math.round(mag)).padStart(3, '0')}° M`;
  }

  private render(): void {
    this.container.innerHTML = '';

    const panel = el('div', 'instruction-panel');

    // Header with kind selector tabs.
    const header = el('div', 'instruction-header');
    for (const kind of ['HEADING', 'ALTITUDE', 'SPEED'] as const) {
      const tab = el(
        'button' as const,
        `instruction-tab${kind === this.kind ? ' active' : ''}`,
        labelFor(kind),
      );
      (tab as HTMLButtonElement).type = 'button';
      tab.addEventListener('click', () => {
        this.kind = kind;
        if (this.aircraftRef) {
          switch (kind) {
            case 'HEADING':
              this.headingValue = Math.round(this.aircraftRef.heading);
              break;
            case 'ALTITUDE':
              this.altitudeValue = Math.round(this.aircraftRef.altitude);
              break;
            case 'SPEED':
              this.speedValue = Math.round(this.aircraftRef.speed);
              break;
          }
        }
        this.render();
      });
      header.append(tab);
    }
    panel.append(header);

    // Value display with adjustment controls.
    const valueRow = el('div', 'instruction-value-row');

    if (this.kind === 'HEADING') {
      // Magnetic/True toggle.
      const toggle = el('button' as const, 'instruction-toggle', this.magneticMode ? 'M' : 'T');
      (toggle as HTMLButtonElement).type = 'button';
      toggle.title = '磁気針路/真針路切替';
      toggle.addEventListener('click', () => {
        this.magneticMode = !this.magneticMode;
        this.render();
      });
      valueRow.append(toggle);

      const display = el('span', 'instruction-display', this.displayHeading());
      valueRow.append(display);
    } else if (this.kind === 'ALTITUDE') {
      const display = el('span', 'instruction-display', `${Math.round(this.altitudeValue)} ft`);
      valueRow.append(display);

      // ETA estimate.
      if (this.aircraftRef) {
        const eta = estimateEtaFt(
          Math.round(this.aircraftRef.altitude),
          this.altitudeValue,
          this.aircraftRef.verticalSpeed,
        );
        if (eta) {
          valueRow.append(el('span', 'instruction-eta', eta));
        }
      }
    } else {
      const display = el('span', 'instruction-display', `${Math.round(this.speedValue)} kt`);
      valueRow.append(display);
    }

    panel.append(valueRow);

    // Adjustment buttons.
    const adjustRow = el('div', 'instruction-adjust-row');

    if (this.kind === 'HEADING') {
      for (const delta of [-10, -5, 5, 10]) {
        const btn = el(
          'button' as const,
          'btn instruction-adjust',
          `${delta > 0 ? '+' : ''}${delta}°`,
        );
        (btn as HTMLButtonElement).type = 'button';
        btn.addEventListener('click', () => this.adjust(delta));
        adjustRow.append(btn);
      }
    } else if (this.kind === 'ALTITUDE') {
      for (const delta of [-1000, -500, 500, 1000]) {
        const btn = el(
          'button' as const,
          'btn instruction-adjust',
          `${delta > 0 ? '+' : ''}${delta}`,
        );
        (btn as HTMLButtonElement).type = 'button';
        btn.addEventListener('click', () => this.adjust(delta));
        adjustRow.append(btn);
      }
    } else {
      // Speed presets.
      const type = this.aircraftRef?.type ?? 'A320';
      const presets = speedPresetsFor(type);
      for (const preset of presets) {
        const btn = el('button' as const, 'btn instruction-preset', `${preset}`);
        (btn as HTMLButtonElement).type = 'button';
        btn.addEventListener('click', () => this.setTo(preset));
        adjustRow.append(btn);
      }
    }

    panel.append(adjustRow);

    // Wording preview.
    const preview = el('div', 'instruction-preview');
    preview.textContent = generateWording(this.kind, this.currentValue(), this.aircraftRef);
    panel.append(preview);

    // Execute and cancel buttons.
    const actionRow = el('div', 'instruction-action-row');

    const execBtn = el('button' as const, 'btn btn-primary instruction-execute', '送信');
    (execBtn as HTMLButtonElement).type = 'button';
    execBtn.addEventListener('click', () => this.execute());
    actionRow.append(execBtn);

    const cancelBtn = el('button' as const, 'btn instruction-cancel', 'キャンセル');
    (cancelBtn as HTMLButtonElement).type = 'button';
    cancelBtn.addEventListener('click', () => this.close());
    actionRow.append(cancelBtn);

    panel.append(actionRow);

    this.container.append(panel);
  }
}

function labelFor(kind: InstructionKind): string {
  switch (kind) {
    case 'HEADING':
      return '針路';
    case 'ALTITUDE':
      return '高度';
    case 'SPEED':
      return '速度';
  }
}
