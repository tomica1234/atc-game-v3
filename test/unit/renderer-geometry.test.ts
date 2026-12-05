/**
 * Geometry checks for the 2D renderer's coordinate handling.
 *
 * The draw calls need a canvas, which Node does not have. What can be verified without one is the
 * mapping they rely on: world metres to screen pixels, and back. A mistake there would put every
 * aircraft in the wrong place while leaving the code looking correct.
 */

import { describe, it, expect } from 'vitest';
import {
  AIRPORT_EXTENT_HEIGHT_M,
  AIRPORT_EXTENT_WIDTH_M,
  CoordinateTransformer,
  DEFAULT_CAMERA,
  panCamera,
  zoomCamera,
} from '../../src/core/math/coordinate-transform';

const VIEWPORT = { width: 1280, height: 720 };

describe('renderer geometry: world to screen', () => {
  it('places the airport reference point at the centre of the viewport', () => {
    const transformer = new CoordinateTransformer(DEFAULT_CAMERA, VIEWPORT);
    const screen = transformer.worldToScreen({ x: 0, y: 0 });

    expect(screen.x).toBeCloseTo(640, 6);
    expect(screen.y).toBeCloseTo(360, 6);
  });

  it('inverts the Y axis so north is up', () => {
    const transformer = new CoordinateTransformer(DEFAULT_CAMERA, VIEWPORT);

    // A point north of the field must appear above the centre, which means a smaller screen Y.
    const north = transformer.worldToScreen({ x: 0, y: 1000 });
    expect(north.y).toBeLessThan(360);
  });

  it('round-trips through screenToWorld', () => {
    const transformer = new CoordinateTransformer(DEFAULT_CAMERA, VIEWPORT);
    const world = { x: 1234, y: -567 };

    const back = transformer.screenToWorld(transformer.worldToScreen(world));

    expect(back.x).toBeCloseTo(world.x, 6);
    expect(back.y).toBeCloseTo(world.y, 6);
  });

  it('scales distance by the zoom level', () => {
    const near = new CoordinateTransformer({ ...DEFAULT_CAMERA, zoomLevel: 1 }, VIEWPORT);
    const far = new CoordinateTransformer({ ...DEFAULT_CAMERA, zoomLevel: 0.5 }, VIEWPORT);

    const origin = near.worldToScreen({ x: 0, y: 0 });
    const oneKmNear = near.worldToScreen({ x: 1000, y: 0 });
    const oneKmFar = far.worldToScreen({ x: 1000, y: 0 });

    // At half the zoom the same 1 km covers half the pixels.
    expect(oneKmNear.x - origin.x).toBeCloseTo(1000, 6);
    expect(oneKmFar.x - origin.x).toBeCloseTo(500, 6);
  });

  it('reports visibility for points inside and outside the viewport', () => {
    const transformer = new CoordinateTransformer(DEFAULT_CAMERA, VIEWPORT);

    // At radar zoom (1 px per metre) the viewport covers about 1280 m across.
    expect(transformer.isVisible({ x: 0, y: 0 })).toBe(true);
    expect(transformer.isVisible({ x: 500, y: 300 })).toBe(true);
    expect(transformer.isVisible({ x: 5000, y: 0 })).toBe(false);
  });

  it('keeps the anchor point fixed while zooming', () => {
    const anchor = { x: 300, y: 200 };

    const before = new CoordinateTransformer(DEFAULT_CAMERA, VIEWPORT).screenToWorld(anchor);
    const after = new CoordinateTransformer(
      zoomCamera(DEFAULT_CAMERA, anchor, VIEWPORT, 1.5),
      VIEWPORT,
    ).screenToWorld(anchor);

    // Wheel zoom about a point must not drift that point.
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it('moves content with the cursor while panning', () => {
    const from = { x: 400, y: 300 };
    const to = { x: 500, y: 350 };

    const camera = panCamera(DEFAULT_CAMERA, from, to);
    const transformer = new CoordinateTransformer(camera, VIEWPORT);

    // Dragging right and down should shift the world content the same way.
    const screen = transformer.worldToScreen({ x: 0, y: 0 });
    expect(screen.x).toBeGreaterThan(640);
    expect(screen.y).toBeGreaterThan(360);
  });

  it('clamps zoom to the documented bounds', () => {
    const zoomedIn = zoomCamera(DEFAULT_CAMERA, { x: 640, y: 360 }, VIEWPORT, 1000);
    const zoomedOut = zoomCamera(
      { ...DEFAULT_CAMERA, zoomLevel: 0.06 },
      { x: 640, y: 360 },
      VIEWPORT,
      0.001,
    );

    expect(zoomedIn.zoomLevel).toBeLessThanOrEqual(20);
    expect(zoomedOut.zoomLevel).toBeGreaterThanOrEqual(0.05);
  });

  it('defaults to a view that fits the whole airport', () => {
    // The default used to be ZOOM_RADAR_VIEW (1 px per metre), which on a typical canvas shows only
    // about 880 m — narrow enough that every gate and both runway ends fell outside the viewport and
    // parked aircraft were invisible. What matters is that the airport fits, not any particular number.
    expect(DEFAULT_CAMERA.centerX).toBe(0);
    expect(DEFAULT_CAMERA.centerY).toBe(0);

    // A 1600x900 viewport at the default zoom must contain the airport's stated extent.
    const viewport = { width: 1600, height: 900 };
    const transformer = new CoordinateTransformer(DEFAULT_CAMERA, viewport);
    const bounds = transformer.visibleWorldBounds();

    expect(bounds.maxX - bounds.minX).toBeGreaterThanOrEqual(AIRPORT_EXTENT_WIDTH_M);
    expect(bounds.maxY - bounds.minY).toBeGreaterThanOrEqual(AIRPORT_EXTENT_HEIGHT_M);
  });
});
