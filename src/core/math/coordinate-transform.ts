/**
 * World ↔ screen coordinate transformation.
 *
 * This is the single place where meters become pixels. It lives in `core` (not
 * in the renderer) so it can be unit-tested headlessly, and because the math is
 * pure — no Canvas, no DOM. The renderer owns the canvas size; this class only
 * needs those two numbers plus the camera state.
 */

import type { WorldPosition } from './vector2d';
import { clamp } from './epsilon';

/** A point in canvas pixel space: origin top-left, Y increasing downward. */
export interface ScreenPosition {
  readonly x: number;
  readonly y: number;
}

/** Camera state: what the player is looking at, and how closely. */
export interface CameraState {
  /** World X (meters) at the center of the viewport. */
  readonly centerX: number;
  /** World Y (meters) at the center of the viewport. */
  readonly centerY: number;
  /** Pixels per meter. */
  readonly zoomLevel: number;
}

/** Viewport dimensions in pixels. */
export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

/** Zoom presets used by the UI (pixels per meter). */
export const ZOOM_AIRPORT_DETAIL = 5.0;

/**
 * Radar scale: wide enough to see an inbound arrival and a departing climb together.
 *
 * The old value of 1.0 was one pixel per metre, which on a typical viewport showed under 900 m —
 * less than a third of the runway. A radar view that cannot contain the field is not a radar view.
 */
export const ZOOM_RADAR_VIEW = 0.15;
export const ZOOM_EN_ROUTE = 0.05;

/** Hard bounds on zoom, so the player cannot lose the airport or pixelate out. */
export const ZOOM_MIN = 0.05;
export const ZOOM_MAX = 20;

/** Default camera: airport reference point centered at radar scale. */
/**
 * The airport's own extent, used to pick a default view that actually shows it.
 *
 * Hard-coded rather than derived from AirportData because this module sits below the airport layer and
 * must not import it — `core/math` cannot depend on `core/airport`. The values cover runway 27 (3000 m
 * along X) plus the stands north of it, with margin.
 */
export const AIRPORT_EXTENT_WIDTH_M = 4000;
export const AIRPORT_EXTENT_HEIGHT_M = 1200;

/**
 * The zoom at which the whole airport fits a typical viewport with margin to spare.
 *
 * The previous default was ZOOM_RADAR_VIEW (1.0), which is one pixel per metre: on an 880 px-wide
 * canvas that shows 880 m, so every gate and both runway ends fell outside the view and parked
 * aircraft were invisible. This value fits the airport in roughly a 1600 px viewport, leaving room to
 * pan without losing it entirely.
 */
export const ZOOM_AIRPORT_FIT = 0.35;

export const DEFAULT_CAMERA: CameraState = { centerX: 0, centerY: 0, zoomLevel: ZOOM_AIRPORT_FIT };

export class CoordinateTransformer {
  /**
   * The camera and viewport this transformer was built from.
   *
   * Read-only accessors rather than public fields: the renderer needs the zoom level to size marks
   * that are not polylines (aircraft symbols, label plates), and computing those from screen deltas
   * would be both awkward and lossy. Exposing the values keeps a single source of truth for scale.
   */
  get camera(): CameraState {
    return this.cameraState;
  }

  get viewport(): ViewportSize {
    return this.viewportSize;
  }

  constructor(
    private readonly cameraState: CameraState,
    private readonly viewportSize: ViewportSize,
  ) {}

  /** World meters → screen pixels. Note the Y-axis inversion. */
  worldToScreen(worldPos: WorldPosition): ScreenPosition {
    const { centerX, centerY, zoomLevel } = this.camera;
    const offsetX = (worldPos.x - centerX) * zoomLevel;
    const offsetY = (worldPos.y - centerY) * zoomLevel;

    return {
      x: this.viewport.width / 2 + offsetX,
      // Screen Y grows downward while world Y grows north, so invert.
      y: this.viewport.height / 2 - offsetY,
    };
  }

  /** Screen pixels → world meters. Inverse of `worldToScreen`, for hit-testing. */
  screenToWorld(screenPos: ScreenPosition): WorldPosition {
    const { centerX, centerY, zoomLevel } = this.camera;
    const offsetX = (screenPos.x - this.viewport.width / 2) / zoomLevel;
    const offsetY = -(screenPos.y - this.viewport.height / 2) / zoomLevel;

    return { x: centerX + offsetX, y: centerY + offsetY };
  }

  /** Visible world rectangle, useful for culling and bounds checks. */
  visibleWorldBounds(): { minX: number; maxX: number; minY: number; maxY: number } {
    const topLeft = this.screenToWorld({ x: 0, y: 0 });
    const bottomRight = this.screenToWorld({
      x: this.viewport.width,
      y: this.viewport.height,
    });

    return {
      minX: Math.min(topLeft.x, bottomRight.x),
      maxX: Math.max(topLeft.x, bottomRight.x),
      minY: Math.min(topLeft.y, bottomRight.y),
      maxY: Math.max(topLeft.y, bottomRight.y),
    };
  }

  /** True when a world position falls inside the current viewport. */
  isVisible(worldPos: WorldPosition): boolean {
    const screen = this.worldToScreen(worldPos);
    return (
      screen.x >= 0 &&
      screen.x <= this.viewport.width &&
      screen.y >= 0 &&
      screen.y <= this.viewport.height
    );
  }
}

/** Pan the camera so that dragging from `from` to `to` moves content with the cursor. */
export function panCamera(
  camera: CameraState,
  from: ScreenPosition,
  to: ScreenPosition,
): CameraState {
  const transformer = new CoordinateTransformer(camera, { width: 1, height: 1 });
  // The viewport size cancels out in the delta, so a dummy size is safe here.
  const startWorld = transformer.screenToWorld(from);
  const endWorld = transformer.screenToWorld(to);

  return {
    ...camera,
    centerX: camera.centerX - (endWorld.x - startWorld.x),
    centerY: camera.centerY - (endWorld.y - startWorld.y),
  };
}

/**
 * Zoom the camera about a fixed screen anchor.
 * The world point under `anchor` stays under `anchor` after the zoom, which is
 * what makes wheel-zoom feel natural instead of drifting.
 */
export function zoomCamera(
  camera: CameraState,
  anchor: ScreenPosition,
  viewport: ViewportSize,
  factor: number,
): CameraState {
  const before = new CoordinateTransformer(camera, viewport).screenToWorld(anchor);

  const nextZoom = clamp(camera.zoomLevel * factor, ZOOM_MIN, ZOOM_MAX);
  const nextCamera: CameraState = { ...camera, zoomLevel: nextZoom };

  const after = new CoordinateTransformer(nextCamera, viewport).screenToWorld(anchor);

  return {
    ...nextCamera,
    centerX: nextCamera.centerX + (before.x - after.x),
    centerY: nextCamera.centerY + (before.y - after.y),
  };
}
