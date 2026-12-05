import { describe, it, expect } from 'vitest';
import {
  CoordinateTransformer,
  panCamera,
  zoomCamera,
  DEFAULT_CAMERA,
  ZOOM_MIN,
  ZOOM_MAX,
  type CameraState,
  type ViewportSize,
} from '../../src/core/math/coordinate-transform';
import { position } from '../../src/core/math/vector2d';

const VIEWPORT: ViewportSize = { width: 1280, height: 720 };

function makeTransformer(camera: CameraState = DEFAULT_CAMERA): CoordinateTransformer {
  return new CoordinateTransformer(camera, VIEWPORT);
}

describe('coordinate transformation', () => {
  describe('worldToScreen', () => {
    it('places the camera center at the middle of the viewport', () => {
      const screen = makeTransformer().worldToScreen(position(0, 0));
      expect(screen.x).toBeCloseTo(VIEWPORT.width / 2, 9);
      expect(screen.y).toBeCloseTo(VIEWPORT.height / 2, 9);
    });

    it('puts east to the right and north upward', () => {
      const t = makeTransformer({ centerX: 0, centerY: 0, zoomLevel: 2 });

      const east = t.worldToScreen(position(100, 0));
      expect(east.x).toBeGreaterThan(VIEWPORT.width / 2);

      const north = t.worldToScreen(position(0, 100));
      // Y is inverted: north must be *above* center, i.e. a smaller screen Y.
      expect(north.y).toBeLessThan(VIEWPORT.height / 2);
    });

    it('scales offsets by the zoom level', () => {
      const at1x = makeTransformer({ centerX: 0, centerY: 0, zoomLevel: 1 }).worldToScreen(
        position(100, 0),
      );
      const at5x = makeTransformer({ centerX: 0, centerY: 0, zoomLevel: 5 }).worldToScreen(
        position(100, 0),
      );

      expect(at1x.x - VIEWPORT.width / 2).toBeCloseTo(100, 9);
      expect(at5x.x - VIEWPORT.width / 2).toBeCloseTo(500, 9);
    });
  });

  describe('screenToWorld', () => {
    it('round-trips world → screen → world without loss', () => {
      const t = makeTransformer({ centerX: 1234, centerY: -567, zoomLevel: 3.7 });
      const original = position(123.456, 789.012);

      const recovered = t.screenToWorld(t.worldToScreen(original));

      expect(recovered.x).toBeCloseTo(original.x, 6);
      expect(recovered.y).toBeCloseTo(original.y, 6);
    });

    it('round-trips across a range of zoom levels', () => {
      for (const zoom of [0.2, 1, 5, 20]) {
        const t = makeTransformer({ centerX: 0, centerY: 0, zoomLevel: zoom });
        const original = position(-4321, 8765);
        const recovered = t.screenToWorld(t.worldToScreen(original));
        expect(recovered.x).toBeCloseTo(original.x, 6);
        expect(recovered.y).toBeCloseTo(original.y, 6);
      }
    });

    it('maps the top-left corner to the north-west of the view', () => {
      const t = makeTransformer();
      const topLeft = t.screenToWorld({ x: 0, y: 0 });
      expect(topLeft.x).toBeLessThan(0); // west of center
      expect(topLeft.y).toBeGreaterThan(0); // north of center
    });
  });

  describe('visibility', () => {
    it('reports the camera center as visible', () => {
      expect(makeTransformer().isVisible(position(0, 0))).toBe(true);
    });

    it('reports far-away points as not visible', () => {
      // At 1 px/m a point 100 km away is far outside a 1280 px viewport.
      expect(makeTransformer().isVisible(position(100_000, 0))).toBe(false);
    });

    it('describes the visible world bounds', () => {
      const bounds = makeTransformer({ centerX: 0, centerY: 0, zoomLevel: 1 }).visibleWorldBounds();
      expect(bounds.minX).toBeLessThan(0);
      expect(bounds.maxX).toBeGreaterThan(0);
      // Screen Y is inverted, so minY corresponds to the bottom of the view.
      expect(bounds.minY).toBeLessThan(0);
      expect(bounds.maxY).toBeGreaterThan(0);
    });
  });

  describe('panCamera', () => {
    it('moves the camera opposite to the drag direction', () => {
      const dragged = panCamera(DEFAULT_CAMERA, { x: 640, y: 360 }, { x: 740, y: 360 });
      // Dragging right should reveal content further west.
      expect(dragged.centerX).toBeLessThan(DEFAULT_CAMERA.centerX);
    });

    it('keeps the world point under the cursor fixed during a pan', () => {
      const before = makeTransformer().screenToWorld({ x: 300, y: 200 });
      const after = panCamera(DEFAULT_CAMERA, { x: 300, y: 200 }, { x: 420, y: 260 });
      const afterScreen = new CoordinateTransformer(after, VIEWPORT).worldToScreen(before);

      // The point should have moved with the cursor.
      expect(afterScreen.x).toBeCloseTo(420, 6);
      expect(afterScreen.y).toBeCloseTo(260, 6);
    });
  });

  describe('zoomCamera', () => {
    it('anchors zoom on the cursor position', () => {
      const anchor = { x: 900, y: 250 };
      const worldBefore = makeTransformer().screenToWorld(anchor);

      const zoomed = zoomCamera(DEFAULT_CAMERA, anchor, VIEWPORT, 1.5);
      const afterScreen = new CoordinateTransformer(zoomed, VIEWPORT).worldToScreen(worldBefore);

      expect(afterScreen.x).toBeCloseTo(anchor.x, 6);
      expect(afterScreen.y).toBeCloseTo(anchor.y, 6);
    });

    it('clamps zoom to the allowed range', () => {
      const zoomedIn = zoomCamera(
        { ...DEFAULT_CAMERA, zoomLevel: ZOOM_MAX },
        { x: 0, y: 0 },
        VIEWPORT,
        2,
      );
      expect(zoomedIn.zoomLevel).toBe(ZOOM_MAX);

      const zoomedOut = zoomCamera(
        { ...DEFAULT_CAMERA, zoomLevel: ZOOM_MIN },
        { x: 0, y: 0 },
        VIEWPORT,
        0.5,
      );
      expect(zoomedOut.zoomLevel).toBe(ZOOM_MIN);
    });

    it('round-trips a zoom in followed by the inverse zoom', () => {
      const anchor = { x: 640, y: 360 };
      const zoomedIn = zoomCamera(DEFAULT_CAMERA, anchor, VIEWPORT, 2);
      const zoomedOut = zoomCamera(zoomedIn, anchor, VIEWPORT, 0.5);

      expect(zoomedOut.zoomLevel).toBeCloseTo(DEFAULT_CAMERA.zoomLevel, 9);
      expect(zoomedOut.centerX).toBeCloseTo(DEFAULT_CAMERA.centerX, 6);
      expect(zoomedOut.centerY).toBeCloseTo(DEFAULT_CAMERA.centerY, 6);
    });
  });
});
