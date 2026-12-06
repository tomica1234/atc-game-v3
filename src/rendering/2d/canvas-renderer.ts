/**
 * The 2D renderer: owns a canvas, holds camera state, and draws one frame per call.
 *
 * This is the boundary between the simulation and the screen. It reads snapshots and never mutates
 * simulation state — every method here is a pure function of what it is given plus the camera. That
 * is what lets the simulation stay headless and deterministic while the view pans and zooms freely.
 */

import type { AirportData } from '../../core/airport/airport-data';
import type { AircraftState } from '../../core/domain/aircraft-types';
import {
  CoordinateTransformer,
  DEFAULT_CAMERA,
  ZOOM_AIRPORT_DETAIL,
  ZOOM_RADAR_VIEW,
  panCamera,
  zoomCamera,
  type CameraState,
  type ScreenPosition,
} from '../../core/math/coordinate-transform';
import { drawAirport } from './draw-airport';
import { drawAircraft, type AircraftHighlight } from './draw-aircraft';
import { COLOR_BACKGROUND } from '../palette';

/** Everything one frame needs. Assembled by the caller so this class stays stateless about gameplay. */
export interface RenderFrame {
  readonly aircraft: readonly AircraftState[];
  readonly highlights?: readonly AircraftHighlight[];
}

export class CanvasRenderer {
  private camera: CameraState = DEFAULT_CAMERA;
  private ctx: CanvasRenderingContext2D | null = null;

  constructor(private readonly airport: AirportData) {}

  /** Attach to a canvas element. Returns false when 2D context is unavailable. */
  attach(canvas: HTMLCanvasElement): boolean {
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    this.ctx = ctx;
    return true;
  }

  /** Detach, releasing the context reference. */
  detach(): void {
    this.ctx = null;
  }

  getCamera(): CameraState {
    return this.camera;
  }

  /**
   * Tower view: close detail centred on the field, the working scale for ground control.
   *
   * The old "airport" preset kept the current centre and only changed zoom, so pressing it while
   * looking at empty grass showed empty grass closer. This centres on the airport reference point
   * as well, which is what a player means by "show me the airport".
   */
  zoomToTower(): void {
    this.camera = {
      ...this.camera,
      centerX: this.airport.referencePoint.x,
      centerY: this.airport.referencePoint.y,
      zoomLevel: ZOOM_AIRPORT_DETAIL,
    };
  }

  /** Airport fit: the whole field visible, centred. The default working view. */
  zoomToAirport(): void {
    this.camera = {
      ...DEFAULT_CAMERA,
      centerX: this.airport.referencePoint.x,
      centerY: this.airport.referencePoint.y,
    };
  }

  /** Radar view: wide enough to see arrivals inbound and departures leaving. */
  zoomToRadar(): void {
    this.camera = {
      ...DEFAULT_CAMERA,
      centerX: this.airport.referencePoint.x,
      centerY: this.airport.referencePoint.y,
      zoomLevel: ZOOM_RADAR_VIEW,
    };
  }

  /** Centre on a world position at the current zoom. Used by follow-selected. */
  focusOn(worldX: number, worldY: number): void {
    this.centerOn(worldX, worldY);
  }

  /** Drag the view. `from` and `to` are canvas pixels. */
  pan(from: ScreenPosition, to: ScreenPosition): void {
    this.camera = panCamera(this.camera, from, to);
  }

  /** Wheel zoom about a fixed anchor, so the point under the cursor stays put. */
  zoomAt(
    anchor: ScreenPosition,
    viewportWidth: number,
    viewportHeight: number,
    factor: number,
  ): void {
    this.camera = zoomCamera(
      this.camera,
      anchor,
      { width: viewportWidth, height: viewportHeight },
      factor,
    );
  }

  /** Centre on a world position, keeping the current zoom. */
  centerOn(worldX: number, worldY: number): void {
    this.camera = { ...this.camera, centerX: worldX, centerY: worldY };
  }

  /** Draw one frame. Does nothing when no canvas is attached. */
  render(frame: RenderFrame): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const width = ctx.canvas.width;
    const height = ctx.canvas.height;

    const transformer = new CoordinateTransformer(this.camera, { width, height });

    ctx.fillStyle = COLOR_BACKGROUND;
    ctx.fillRect(0, 0, width, height);

    drawAirport(ctx, this.airport, transformer);
    drawAircraft(ctx, frame.aircraft, transformer, frame.highlights ?? []);
  }

  /**
   * Hit-test aircraft against canvas pixels, nearest first.
   *
   * Returns null when nothing is within the hit radius. Used for click-to-select; the search is in
   * screen space because that is what the player's cursor is in.
   */
  pickAircraft(
    point: ScreenPosition,
    aircraft: readonly AircraftState[],
    hitRadiusPx = 16,
  ): AircraftState | null {
    const transformer = new CoordinateTransformer(this.camera, {
      width: this.ctx?.canvas.width ?? 0,
      height: this.ctx?.canvas.height ?? 0,
    });

    let best: AircraftState | null = null;
    let bestDistance = hitRadiusPx;

    for (const state of aircraft) {
      const screen = transformer.worldToScreen(state.position);
      const distance = Math.hypot(screen.x - point.x, screen.y - point.y);

      if (distance <= bestDistance) {
        bestDistance = distance;
        best = state;
      }
    }

    return best;
  }
}
