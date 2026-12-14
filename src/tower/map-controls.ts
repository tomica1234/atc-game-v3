import type { XY } from './itami';

/** Pan with one pointer and keep the point below the fingers stable during a pinch. */
export function mapControls(
  canvas: HTMLCanvasElement,
  actions: {
    enabled: () => boolean;
    zoom: (factor: number, x: number, y: number) => void;
    pan: (x: number, y: number) => void;
    tap: (x: number, y: number) => void;
  },
): void {
  const points = new Map<number, XY>();
  let moved = false;
  let origin: XY = [0, 0];
  function measure(): [number, number, number] {
    const a = Array.from(points.values());
    const [x, y] = a[0]!,
      [x2, y2] = a[1] ?? a[0]!;
    return [(x + x2) / 2, (y + y2) / 2, Math.hypot(x - x2, y - y2)];
  }
  canvas.onwheel = (e) => {
    if (!actions.enabled()) return;
    e.preventDefault();
    actions.zoom(Math.exp(-0.0015 * e.deltaY), e.offsetX, e.offsetY);
  };
  canvas.onpointerdown = (e) => {
    if (!actions.enabled()) return;
    canvas.setPointerCapture(e.pointerId);
    origin = [e.offsetX, e.offsetY];
    moved = points.size > 0;
    points.set(e.pointerId, origin);
  };
  canvas.onpointermove = (e) => {
    if (!points.has(e.pointerId) || !actions.enabled()) return;
    const [x, y, d] = measure();
    points.set(e.pointerId, [e.offsetX, e.offsetY]);
    const [a, b, span] = measure();
    if (!moved && Math.hypot(a - origin[0], b - origin[1]) > 5) moved = true;
    if (moved) {
      if (d > 5 && span > 5) actions.zoom(span / d, x, y);
      actions.pan(a - x, b - y);
    }
  };
  canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
    points.delete(e.pointerId);
  };
  canvas.onpointerup = (e) => {
    if (points.delete(e.pointerId) && !moved && actions.enabled())
      actions.tap(e.offsetX, e.offsetY);
  };
}
