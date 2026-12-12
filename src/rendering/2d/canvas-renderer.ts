/**
 * The 2D renderer: owns a canvas, holds camera state, and draws one frame per call.
 *
 * This is the boundary between the simulation and the screen. It reads snapshots and never mutates
 * simulation state — every method here is a pure function of what it is given plus the camera. That
 * is what lets the simulation stay headless and deterministic while the view pans and zooms freely.
 */

import type { AirportData } from '../../core/airport/airport-data';
import type { AircraftState } from '../../core/domain/aircraft-types';
import type { WorldPosition } from '../../core/math/vector2d';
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
import { COLOR_BACKGROUND, COLOR_FUTURE_GHOST, COLOR_ROUTE_OVERLAY } from '../palette';

/** Everything one frame needs. Assembled by the caller so this class stays stateless about gameplay. */
export interface RenderFrame {
  readonly aircraft: readonly AircraftState[];
  readonly highlights?: readonly AircraftHighlight[];

  /**
   * Issued taxi routes to draw as a polyline under each aircraft, keyed by aircraft id.
   *
   * The player needs to see the route they issued, not just infer it from the aircraft's movement.
   * Each entry is the world-space polyline of node positions for that aircraft's clearance.
   */
  readonly taxiRoutes?: ReadonlyMap<string, readonly WorldPosition[]>;

  /**
   * Candidate taxi routes being offered for selection, as polylines with a label index.
   *
   * While the player is choosing between routes, each candidate is drawn so the choice can be
   * made by looking at the map rather than reading node counts. Keyed by a synthetic id of the
   * form "CANDIDATE:<index>" so it never collides with an aircraft id.
   */
  readonly candidateRoutes?: ReadonlyMap<string, readonly WorldPosition[]>;

  /**
   * Future positions to draw as ghost markers, keyed by aircraft id.
   *
   * A short-term prediction of where each aircraft will be, so the player can anticipate conflicts
   * instead of reacting to them. Each entry is a list of world positions at increasing time offsets.
   */
  readonly futurePositions?: ReadonlyMap<string, readonly WorldPosition[]>;
}

import type { RendererBackend } from '../renderer-interface';

export class CanvasRenderer implements RendererBackend {
  private camera: CameraState = DEFAULT_CAMERA;
  private _followTarget: string | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private viewport = { width: 1, height: 1 };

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

    const { width, height } = this.viewport;

    const transformer = new CoordinateTransformer(this.camera, { width, height });

    ctx.fillStyle = COLOR_BACKGROUND;
    ctx.fillRect(0, 0, width, height);

    drawAirport(ctx, this.airport, transformer);
    drawTaxiRoutes(ctx, frame.taxiRoutes, transformer);
    drawTaxiRoutes(ctx, frame.candidateRoutes, transformer);
    drawFuturePositions(ctx, frame.futurePositions, transformer);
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
    const transformer = new CoordinateTransformer(this.camera, this.viewport);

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

  setFollowTarget(aircraftId: string | null): void {
    this._followTarget = aircraftId;
  }

  getFollowTarget(): string | null {
    return this._followTarget;
  }

  resize(width: number, height: number): void {
    if (!this.ctx || width < 1 || height < 1) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const canvas = this.ctx.canvas;
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    this.viewport = { width, height };
    this.ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
  }

  setViewPreset(preset: 'airport' | 'radar' | 'tower'): void {
    switch (preset) {
      case 'airport':
        this.camera = { ...DEFAULT_CAMERA, zoomLevel: 5.0 };
        break;
      case 'radar':
        this.camera = { ...DEFAULT_CAMERA, zoomLevel: 0.2 };
        break;
      case 'tower':
        this.camera = { ...DEFAULT_CAMERA, zoomLevel: 10.0 };
        break;
    }
  }

  dispose(): void {
    this.ctx = null;
  }
}

/** Draw issued taxi routes as dashed polylines under the aircraft. */
function drawTaxiRoutes(
  ctx: CanvasRenderingContext2D,
  routes: ReadonlyMap<string, readonly WorldPosition[]> | undefined,
  transformer: CoordinateTransformer,
): void {
  if (routes === undefined || routes.size === 0) return;

  ctx.save();
  ctx.strokeStyle = COLOR_ROUTE_OVERLAY;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);

  for (const positions of routes.values()) {
    if (positions.length < 2) continue;

    ctx.beginPath();
    const first = transformer.worldToScreen(positions[0]!);
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < positions.length; i++) {
      const point = transformer.worldToScreen(positions[i]!);
      ctx.lineTo(point.x, point.y);
    }
    ctx.stroke();
  }

  ctx.restore();
}

/** Draw future-position ghosts as small hollow circles along the predicted path. */
function drawFuturePositions(
  ctx: CanvasRenderingContext2D,
  futures: ReadonlyMap<string, readonly WorldPosition[]> | undefined,
  transformer: CoordinateTransformer,
): void {
  if (futures === undefined || futures.size === 0) return;

  ctx.save();
  ctx.strokeStyle = COLOR_FUTURE_GHOST;
  ctx.lineWidth = 1;

  for (const positions of futures.values()) {
    for (const position of positions) {
      const point = transformer.worldToScreen(position);
      ctx.beginPath();
      ctx.arc(point.x, point.y, 3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.restore();
}
