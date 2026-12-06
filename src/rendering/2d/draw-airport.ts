/**
 * Draws the fixed airport furniture: terrain, taxiways, runways, gates and the airspace boundary.
 *
 * This is the static layer — it depends only on AirportData and the camera, never on aircraft state.
 * Splitting it from the dynamic layer keeps the two concerns apart and means a change to how aircraft
 * are drawn cannot accidentally disturb the geometry underneath them.
 */

import type { AirportData } from '../../core/airport/airport-data';
import type { CoordinateTransformer } from '../../core/math/coordinate-transform';
import type { WorldPosition } from '../../core/math/vector2d';
import {
  COLOR_AIRSPACE_BOUNDARY,
  COLOR_APRON,
  COLOR_BUILDING,
  COLOR_BUILDING_EDGE,
  COLOR_GATE,
  COLOR_GATE_LABEL,
  COLOR_RUNWAY,
  COLOR_RUNWAY_CENTERLINE,
  COLOR_RUNWAY_EDGE,
  COLOR_TAXIWAY,
  COLOR_TAXIWAY_CENTERLINE,
  COLOR_TERRAIN,
  COLOR_TOWER,
  FONT_SMALL,
} from '../palette';
import type { StaticFurniture } from '../../core/airport/airport-data';

/** Radius of controlled airspace around the field, metres. Matches the simulation's boundary. */
const CONTROLLED_AIRSPACE_RADIUS_M = 55560;

/** Draw terrain, then taxiways, then runways, then gates — back to front. */
export function drawAirport(
  ctx: CanvasRenderingContext2D,
  airport: AirportData,
  transformer: CoordinateTransformer,
): void {
  drawTerrain(ctx, transformer);
  drawAirspaceBoundary(ctx, airport, transformer);

  if (airport.staticFurniture !== undefined) {
    for (const furniture of airport.staticFurniture) {
      drawStaticFurniture(ctx, furniture, transformer);
    }
  }

  for (const taxiway of airport.taxiways) {
    drawTaxiway(ctx, taxiway.path, taxiway.widthMeters, transformer);
  }

  for (const runway of airport.runways) {
    drawRunway(ctx, runway.centerlinePath, runway.lengthMeters, runway.widthMeters, transformer);
    drawRunwayDesignation(ctx, runway.designation, runway, transformer);
    drawHoldingPositions(ctx, runway, transformer);
  }

  for (const gate of airport.gates) {
    drawGate(ctx, gate.position, gate.id, transformer);
  }
}

/** Fill the whole canvas with the terrain colour. */
function drawTerrain(ctx: CanvasRenderingContext2D, transformer: CoordinateTransformer): void {
  const bounds = transformer.visibleWorldBounds();

  // Only paint when the viewport actually reaches terrain; at very high zoom the airport fills the
  // screen and this is wasted work. Cheap either way, so kept simple.
  if (bounds.maxX < -10000 || bounds.minX > 10000) return;

  const topLeft = transformer.worldToScreen({ x: bounds.minX, y: bounds.maxY });
  const bottomRight = transformer.worldToScreen({ x: bounds.maxX, y: bounds.minY });

  ctx.fillStyle = COLOR_TERRAIN;
  ctx.fillRect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y);
}

/** Dashed circle marking the edge of controlled airspace. */
function drawAirspaceBoundary(
  ctx: CanvasRenderingContext2D,
  airport: AirportData,
  transformer: CoordinateTransformer,
): void {
  const center = transformer.worldToScreen(airport.referencePoint);
  const radiusPx = CONTROLLED_AIRSPACE_RADIUS_M * transformer.camera.zoomLevel;

  // At radar zoom the circle is smaller than the viewport and reads as a frame. En route it is far
  // larger than the screen, so drawing it would put four dashed edges across the view for no benefit.
  if (radiusPx > Math.max(transformer.viewport.width, transformer.viewport.height)) return;

  ctx.save();
  ctx.strokeStyle = COLOR_AIRSPACE_BOUNDARY;
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** A taxiway: dark surface with a dashed centreline, narrower than a runway. */
function drawTaxiway(
  ctx: CanvasRenderingContext2D,
  path: readonly WorldPosition[],
  widthMeters: number,
  transformer: CoordinateTransformer,
): void {
  if (path.length < 2) return;

  const zoom = transformer.camera.zoomLevel;
  const widthPx = Math.max(1, widthMeters * zoom);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Surface.
  ctx.strokeStyle = COLOR_TAXIWAY;
  ctx.lineWidth = widthPx;
  strokePolyline(ctx, path, transformer);

  // Centreline, only once there is room for it to be legible rather than a smear.
  if (widthPx > 3) {
    ctx.strokeStyle = COLOR_TAXIWAY_CENTERLINE;
    ctx.lineWidth = Math.min(1, widthPx / 4);
    ctx.setLineDash([8, 6]);
    strokePolyline(ctx, path, transformer);
  }

  // Taxiway name at the midpoint, only when there is room to read it.
  if (name !== undefined && path.length >= 2) {
    const midIndex = Math.floor(path.length / 2);
    const mid = transformer.worldToScreen(path[midIndex]!);
    const lengthPx = pathLengthPx(path, transformer);

    if (lengthPx > 80) {
      ctx.save();
      ctx.fillStyle = COLOR_GATE_LABEL;
      ctx.font = FONT_SMALL;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, mid.x, mid.y - Math.max(6, widthMeters * zoom * 0.4));
      ctx.restore();
    }
  }

  ctx.restore();
}

/** Approximate on-screen length of a polyline in pixels. */
function pathLengthPx(path: readonly WorldPosition[], transformer: CoordinateTransformer): number {
  let total = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = transformer.worldToScreen(path[i]!);
    const b = transformer.worldToScreen(path[i + 1]!);
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/** A runway: bright surface, edge lines, and a dashed centreline. */
function drawRunway(
  ctx: CanvasRenderingContext2D,
  centerline: readonly WorldPosition[],
  lengthMeters: number,
  widthMeters: number,
  transformer: CoordinateTransformer,
): void {
  if (centerline.length < 2) return;

  const zoom = transformer.camera.zoomLevel;
  const widthPx = Math.max(2, widthMeters * zoom);

  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';

  // Surface.
  ctx.strokeStyle = COLOR_RUNWAY;
  ctx.lineWidth = widthPx;
  strokePolyline(ctx, centerline, transformer);

  if (widthPx > 4) {
    // Edge lines. Drawn as a slightly wider dark stroke underneath would need geometry this layer
    // does not have, so the centreline carries the runway's legibility instead.
    ctx.strokeStyle = COLOR_RUNWAY_CENTERLINE;
    ctx.lineWidth = Math.max(1, widthPx / 12);
    ctx.setLineDash([lengthMeters * zoom * 0.02, lengthMeters * zoom * 0.02]);
    strokePolyline(ctx, centerline, transformer);

    // Solid edge lines at the runway boundary, offset perpendicular to the centreline.
    ctx.setLineDash([]);
    ctx.strokeStyle = COLOR_RUNWAY_EDGE;
    ctx.lineWidth = Math.max(1, widthPx / 20);
    strokeOffsetPolyline(ctx, centerline, widthMeters / 2, transformer);
    strokeOffsetPolyline(ctx, centerline, -widthMeters / 2, transformer);
  }

  ctx.restore();
}

/** The runway number, drawn at the approach end so it reads like a chart. */
function drawRunwayDesignation(
  ctx: CanvasRenderingContext2D,
  designation: string,
  runway: AirportData['runways'][number],
  transformer: CoordinateTransformer,
): void {
  const zoom = transformer.camera.zoomLevel;

  // Below this scale the number would be a few pixels tall and just noise. The previous gate of
  // 120 px let numbers appear at scales where they were unreadable smears; 600 px is roughly the
  // point where two digits are legible without colliding with other labels.
  if (runway.lengthMeters * zoom < 600) return;

  // Real runways are numbered at both ends: the approach end carries the runway number read in the
  // direction of landing, and the departure end carries the reciprocal. Paint both so the field
  // reads correctly from either side.
  const reciprocal = reciprocalDesignation(designation);

  paintDesignation(ctx, designation, runway.thresholdPosition, runway, transformer, 1);
  paintDesignation(ctx, reciprocal, runway.departureEndPosition, runway, transformer, -1);
}

/** The opposite runway number: 27 <-> 09, 14 <-> 32. */
function reciprocalDesignation(designation: string): string {
  const value = Number.parseInt(designation, 10);
  if (Number.isNaN(value)) return designation;

  const reciprocal = (value + 18) % 36;
  return String(reciprocal).padStart(2, '0');
}

/** Paint one runway number at an end, rotated to read along the runway direction. */
function paintDesignation(
  ctx: CanvasRenderingContext2D,
  designation: string,
  position: WorldPosition,
  runway: AirportData['runways'][number],
  transformer: CoordinateTransformer,
  direction: 1 | -1,
): void {
  const zoom = transformer.camera.zoomLevel;
  const point = transformer.worldToScreen(position);

  // Paint the number on the pavement just inside the threshold, not beyond it: real runways carry
  // the number a short distance before the touchdown point so it is visible to the approaching
  // pilot. Pushing outward placed it off the runway and often off screen.
  const offsetPx = Math.max(8, 30 * zoom) * direction;

  // Inward means toward the runway centre: for the east threshold that is negative x, for the west
  // end positive x. The `direction` parameter already encodes which end this is, so negating it
  // flips outward to inward.
  ctx.save();
  ctx.translate(point.x - offsetPx, point.y);

  // Rotate so the number reads along the runway direction. Canvas y grows downward, so a heading
  // of 90 degrees (east) maps to a canvas rotation of 0 — text already reads left-to-right. The
  // general formula is heading minus 90 degrees; for an east-west runway that yields 0 or 180,
  // which is correct: the number reads along the runway in the direction of travel.
  const rotation = ((runway.magneticHeading - 90) * Math.PI) / 180;
  ctx.rotate(rotation);

  // Flip 180 degrees when painting the departure end so the number is not upside down there.
  if (direction === -1) ctx.rotate(Math.PI);

  ctx.fillStyle = COLOR_RUNWAY_CENTERLINE;
  // Scale the number with zoom so it stays proportional to the runway: about 3 m of glyph per
  // metre of runway width, clamped to a readable range. The minimum is raised so the number does
  // not become an unreadable speck at radar scale.
  const glyphPx = Math.min(48, Math.max(16, runway.widthMeters * zoom * 0.7));
  ctx.font = `bold ${glyphPx}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(designation, 0, 0);

  ctx.restore();
}

/** Hold-short bars and their labels at each holding position. */
function drawHoldingPositions(
  ctx: CanvasRenderingContext2D,
  runway: AirportData['runways'][number],
  transformer: CoordinateTransformer,
): void {
  const zoom = transformer.camera.zoomLevel;
  if (runway.lengthMeters * zoom < 200) return;

  ctx.save();
  ctx.strokeStyle = COLOR_RUNWAY_CENTERLINE;
  ctx.lineWidth = Math.max(1, 2 * runway.widthMeters * zoom * 0.1);
  ctx.fillStyle = COLOR_GATE_LABEL;
  ctx.font = FONT_SMALL;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const hold of runway.holdingPositions) {
    const point = transformer.worldToScreen(hold.position);

    // A short bar across the taxiway, perpendicular to the runway.
    const barLengthPx = Math.max(4, runway.widthMeters * zoom * 0.35);
    ctx.beginPath();
    ctx.moveTo(point.x, point.y - barLengthPx);
    ctx.lineTo(point.x, point.y + barLengthPx);
    ctx.stroke();

    ctx.fillText(hold.name, point.x, point.y - barLengthPx - 6);
  }

  ctx.restore();
}

/**
 * Draw one piece of static furniture: apron pavement, terminal, hangar or tower.
 *
 * Level of detail follows zoom: at radar scale only the apron and terminals are worth drawing;
 * hangars and the tower appear once there is room for their labels. Everything is a filled
 * rectangle because the layout is orthogonal — rotated buildings would need geometry this layer
 * does not have, and none of the current airports use them.
 */
function drawStaticFurniture(
  ctx: CanvasRenderingContext2D,
  furniture: StaticFurniture,
  transformer: CoordinateTransformer,
): void {
  const zoom = transformer.camera.zoomLevel;

  // Cull anything smaller than a few pixels; at radar zoom the whole field is small anyway.
  const widthPx = furniture.widthMeters * zoom;
  const heightPx = furniture.heightMeters * zoom;
  if (widthPx < 2 || heightPx < 2) return;

  // The tower and hangars are detail-level features: skip them until the view is close enough
  // for their labels to be readable rather than smudges. The tower draws from a lower threshold
  // because it is a landmark players look for when orienting themselves.
  if (furniture.kind === 'TOWER' && zoom < 0.25) return;
  if (furniture.kind === 'HANGAR' && zoom < 0.5) return;

  const center = transformer.worldToScreen(furniture.position);
  const x = center.x - widthPx / 2;
  const y = center.y - heightPx / 2;

  ctx.save();

  switch (furniture.kind) {
    case 'APRON':
      ctx.fillStyle = COLOR_APRON;
      ctx.fillRect(x, y, widthPx, heightPx);
      break;

    case 'TERMINAL':
    case 'HANGAR':
      ctx.fillStyle = furniture.kind === 'HANGAR' ? COLOR_BUILDING : COLOR_BUILDING;
      ctx.fillRect(x, y, widthPx, heightPx);
      ctx.strokeStyle = COLOR_BUILDING_EDGE;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, widthPx, heightPx);
      break;

    case 'TOWER': {
      // A small square with a darker core reads as a tower from above.
      ctx.fillStyle = COLOR_TOWER;
      ctx.fillRect(x, y, widthPx, heightPx);
      ctx.fillStyle = COLOR_BUILDING_EDGE;
      const core = Math.max(2, widthPx * 0.4);
      ctx.fillRect(center.x - core / 2, center.y - core / 2, core, core);
      break;
    }
  }

  // Labels only when the rectangle is large enough to hold them legibly.
  if (furniture.label !== undefined && widthPx > 30 && heightPx > 14) {
    ctx.fillStyle = COLOR_GATE_LABEL;
    ctx.font = FONT_SMALL;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(furniture.label, center.x, center.y);
  }

  ctx.restore();
}

/** A gate stand: a small pad with its identifier. */
function drawGate(
  ctx: CanvasRenderingContext2D,
  position: WorldPosition,
  gateId: string,
  transformer: CoordinateTransformer,
): void {
  const zoom = transformer.camera.zoomLevel;
  if (zoom < 0.3) return;

  const point = transformer.worldToScreen(position);
  const sizePx = Math.max(4, 25 * zoom);

  ctx.save();
  ctx.fillStyle = COLOR_GATE;
  ctx.fillRect(point.x - sizePx / 2, point.y - sizePx / 2, sizePx, sizePx);

  if (sizePx > 10) {
    ctx.fillStyle = COLOR_GATE_LABEL;
    ctx.font = FONT_SMALL;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gateId, point.x, point.y);
  }

  ctx.restore();
}

/** Stroke a world-space polyline through the transformer. */
function strokePolyline(
  ctx: CanvasRenderingContext2D,
  path: readonly WorldPosition[],
  transformer: CoordinateTransformer,
): void {
  ctx.beginPath();

  const first = transformer.worldToScreen(path[0]!);
  ctx.moveTo(first.x, first.y);

  for (let i = 1; i < path.length; i++) {
    const point = transformer.worldToScreen(path[i]!);
    ctx.lineTo(point.x, point.y);
  }

  ctx.stroke();
}

/**
 * Stroke a polyline offset perpendicular to itself by `offsetMeters`.
 *
 * Used for runway edge lines. The offset is computed per-vertex from the local direction, which is
 * exact enough for the straight segments runways actually have.
 */
function strokeOffsetPolyline(
  ctx: CanvasRenderingContext2D,
  path: readonly WorldPosition[],
  offsetMeters: number,
  transformer: CoordinateTransformer,
): void {
  if (path.length < 2) return;

  ctx.beginPath();

  for (let i = 0; i < path.length; i++) {
    const current = path[i]!;
    const next = path[i + 1] ?? path[i]!;
    const prev = path[i - 1] ?? current;

    // Average of the incoming and outgoing directions, so corners do not kink.
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const length = Math.hypot(dx, dy);

    if (length < 1e-9) continue;

    // Perpendicular: rotate the direction by 90 degrees.
    const nx = -dy / length;
    const ny = dx / length;

    const point = transformer.worldToScreen({
      x: current.x + nx * offsetMeters,
      y: current.y + ny * offsetMeters,
    });

    if (i === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  }

  ctx.stroke();
}
