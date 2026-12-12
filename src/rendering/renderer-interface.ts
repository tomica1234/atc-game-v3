/**
 * Common renderer interface for 2D and 3D backends.
 *
 * Both CanvasRenderer (2D) and a future ThreeSceneRenderer (3D) implement this contract.
 * The game controller builds a RenderFrame each tick and passes it to whichever renderer
 * is active, so swapping between them requires no engine changes.
 *
 * See docs/3D-READINESS-AUDIT.md for the full analysis of what must and must not change.
 */

import type { AircraftState } from '../core/domain/aircraft-types';
import type { WorldPosition } from '../core/math/vector2d';
import type { AircraftHighlight } from './2d/draw-aircraft';

/**
 * The data packet a renderer receives each frame.
 *
 * Re-exported here so both renderers and the game controller can import from a single
 * location without depending on the 2D implementation details.
 */
export interface RenderFrame {
  readonly aircraft: readonly AircraftState[];
  readonly activeRunway?: string;
  readonly highlights?: readonly AircraftHighlight[];

  /** Issued taxi routes as world-space polylines, keyed by aircraft id. */
  readonly taxiRoutes?: ReadonlyMap<string, readonly WorldPosition[]>;

  /** Candidate taxi routes being offered for selection. */
  readonly candidateRoutes?: ReadonlyMap<string, readonly WorldPosition[]>;

  /** Short-term future position predictions for conflict anticipation. */
  readonly futurePositions?: ReadonlyMap<string, readonly WorldPosition[]>;
}

/**
 * Contract every renderer backend must fulfil.
 *
 * Implementations own their own camera state, viewport management, and drawing primitives.
 * The caller is responsible for calling `resize()` when the container dimensions change and
 * `render(frame)` once per simulation tick.
 */
export interface RendererBackend {
  /** Attach to a DOM canvas element and initialise internal state. */
  attach(canvas: HTMLCanvasElement): void;

  /** Update the viewport size (e.g. on window resize). */
  resize(width: number, height: number): void;

  /** Draw one frame from the given simulation data. */
  render(frame: RenderFrame): void;

  /** Release all resources held by the renderer. */
  dispose(): void;

  /** Set the camera target to follow a specific aircraft, or null to free-camera. */
  setFollowTarget(aircraftId: string | null): void;

  /** Zoom presets: 'airport' fits the field, 'radar' shows wide airspace, 'tower' is close-up. */
  setViewPreset(preset: 'airport' | 'radar' | 'tower'): void;
}
