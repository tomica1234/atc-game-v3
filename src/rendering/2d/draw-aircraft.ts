/**
 * Draws aircraft: symbol, heading vector, and the data tag beside it.
 *
 * The design doc is explicit that colour alone must never carry meaning, so departures and arrivals
 * differ in shape as well as hue — a triangle pointing along track for departures, a filled circle
 * with a ring for arrivals. At radar zoom the symbol is small; the tag is what actually gets read.
 */

import type { AircraftState } from '../../core/domain/aircraft-types';
import type { CoordinateTransformer } from '../../core/math/coordinate-transform';
import { degreesToRadians } from '../../core/units/angle';
import { meters, metersToNM } from '../../core/units/distance';
import {
  COLOR_AIRCRAFT_ARRIVAL,
  COLOR_AIRCRAFT_DEPARTURE,
  COLOR_HOVER,
  COLOR_SELECTED,
  COLOR_TAG_BACKDROP,
  COLOR_TAG_BORDER,
  COLOR_TEXT_PRIMARY,
  COLOR_TEXT_SECONDARY,
  COLOR_VIOLATION,
  COLOR_WARNING,
  FONT_DATA,
  FONT_SMALL,
} from '../palette';

/** Width of the leader line from symbol to tag, in pixels. */
const LEADER_PX = 8;

/**
 * Airline accent colours, keyed by the two-letter IATA code prefix of the callsign.
 *
 * The callsign is the only identity the renderer has: AircraftState carries no airline field, and
 * adding one would mean touching the scenario schema for a purely visual concern. Deriving it from
 * the prefix keeps the change inside the rendering layer. Unknown prefixes fall back to the
 * operation colour, so an unfamiliar airline still reads correctly.
 */
const AIRLINE_ACCENTS: Readonly<Record<string, string>> = {
  JL: '#f472b6', // Japan Airlines: crimson pink.
  NH: '#60a5fa', // ANA: blue.
  MM: '#fb923c', // Peach: orange.
  IJ: '#f87171', // Spring Japan: red.
  GA: '#facc15', // Garuda: yellow.
  JAL: '#f472b6',
  ANA: '#60a5fa',
};

/**
 * Symbol size by aircraft category, in pixels at full zoom.
 *
 * Spec §2 asks for silhouettes that differ by type. A narrow-body, a regional jet and a wide-body
 * are told apart by size here; the shape stays a triangle/circle pair because the design doc's
 * rule is that operation (departure vs arrival) is encoded in shape, not airframe.
 */
const SIZE_BY_TYPE: Readonly<Record<string, number>> = {
  A320: 7,
  B737: 7,
  B738: 7,
  E190: 5.5,
  E170: 5,
  AT7: 4.5,
  B77W: 9,
  B78X: 9,
  A350: 9,
  A330: 8.5,
};

/** Default symbol size when the type is unknown. */
const DEFAULT_SIZE = 6;

/** A conflict to draw attention to, supplied by the caller rather than derived here. */
export interface AircraftHighlight {
  readonly aircraftId: string;
  readonly kind: 'SELECTED' | 'HOVER' | 'WARNING' | 'VIOLATION';
}

/** Draw every aircraft, selected ones last so their tags sit on top. */
export function drawAircraft(
  ctx: CanvasRenderingContext2D,
  aircraft: readonly AircraftState[],
  transformer: CoordinateTransformer,
  highlights: readonly AircraftHighlight[] = [],
): void {
  const highlightFor = new Map(highlights.map((h) => [h.aircraftId, h.kind]));

  // Selected aircraft are drawn last so their data tag is never buried under another aircraft's.
  const ordered = [...aircraft].sort(
    (a, b) => rankOf(highlightFor.get(a.id)) - rankOf(highlightFor.get(b.id)),
  );

  for (const state of ordered) {
    drawOneAircraft(ctx, state, transformer, highlightFor.get(state.id));
  }
}

/** Lower ranks are drawn first. */
function rankOf(kind: AircraftHighlight['kind'] | undefined): number {
  switch (kind) {
    case 'VIOLATION':
      return 0;
    case 'WARNING':
      return 1;
    case 'HOVER':
      return 2;
    case 'SELECTED':
      return 3;
    default:
      return 4;
  }
}

function drawOneAircraft(
  ctx: CanvasRenderingContext2D,
  state: AircraftState,
  transformer: CoordinateTransformer,
  highlight: AircraftHighlight['kind'] | undefined,
): void {
  const screen = transformer.worldToScreen(state.position);

  // Cull anything well outside the viewport. Tags extend past the symbol, so the margin is generous.
  const margin = 200;
  if (
    screen.x < -margin ||
    screen.x > transformer.viewport.width + margin ||
    screen.y < -margin ||
    screen.y > transformer.viewport.height + margin
  ) {
    return;
  }

  drawHighlight(ctx, screen, highlight);
  drawSymbol(ctx, state, screen);
  drawDataTag(ctx, state, screen);
}

/** Selection ring, hover ring, or conflict marker. */
function drawHighlight(
  ctx: CanvasRenderingContext2D,
  screen: { x: number; y: number },
  highlight: AircraftHighlight['kind'] | undefined,
): void {
  if (!highlight) return;

  const color =
    highlight === 'SELECTED'
      ? COLOR_SELECTED
      : highlight === 'HOVER'
        ? COLOR_HOVER
        : highlight === 'VIOLATION'
          ? COLOR_VIOLATION
          : COLOR_WARNING;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = highlight === 'SELECTED' ? 2 : 1.5;
  ctx.beginPath();
  ctx.arc(screen.x, screen.y, 13, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** The aircraft symbol itself: shape encodes operation, orientation encodes heading. */
function drawSymbol(
  ctx: CanvasRenderingContext2D,
  state: AircraftState,
  screen: { x: number; y: number },
): void {
  // Operation colour stays the base so departures and arrivals remain distinguishable at a glance;
  // the airline accent tints the fill when one is known for this callsign's prefix.
  const baseColor =
    state.operation === 'DEPARTURE' ? COLOR_AIRCRAFT_DEPARTURE : COLOR_AIRCRAFT_ARRIVAL;
  const color = airlineAccent(state.callsign) ?? baseColor;

  // Ground aircraft are drawn smaller: they are not the priority while taxiing, and a full-size
  // symbol on a hold pad would swamp the runway. Size also varies by airframe category.
  const airborne = state.phase !== 'AT_GATE' && !state.stoppedOnRunway;
  const typeSize = SIZE_BY_TYPE[state.type] ?? DEFAULT_SIZE;
  const size = airborne ? typeSize : Math.max(4, typeSize * 0.7);

  ctx.save();
  ctx.translate(screen.x, screen.y);

  if (state.operation === 'DEPARTURE') {
    // Triangle pointing along track. Canvas Y is inverted, so the heading angle negates.
    ctx.rotate(degreesToRadians(state.heading) * -1);

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size * 0.7, size * 0.6);
    ctx.lineTo(-size * 0.7, -size * 0.6);
    ctx.closePath();
    ctx.fill();

    // A thin outline keeps the symbol readable over bright pavement.
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    // Circle with a ring: distinct from the triangle even in greyscale.
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.75, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = baseColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, Math.PI * 2);
    ctx.stroke();

    // Heading tick, so an arrival still shows which way it points.
    ctx.rotate(degreesToRadians(state.heading) * -1);
    ctx.beginPath();
    ctx.moveTo(size * 0.75, 0);
    ctx.lineTo(size * 1.4, 0);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Airline accent colour for a callsign, or null when the prefix is unknown.
 *
 * Matches the longest known prefix first so "JAL123" resolves through JAL rather than JL by
 * accident of ordering; both map to the same colour today, but a future airline whose code is a
 * prefix of another's would otherwise resolve wrongly. Exported for tests.
 */
export function airlineAccent(callsign: string): string | null {
  for (const prefix of Object.keys(AIRLINE_ACCENTS).sort((a, b) => b.length - a.length)) {
    if (callsign.startsWith(prefix)) return AIRLINE_ACCENTS[prefix]!;
  }
  return null;
}

/** The data tag: callsign over altitude/speed, to the upper right of the symbol. */
function drawDataTag(
  ctx: CanvasRenderingContext2D,
  state: AircraftState,
  screen: { x: number; y: number },
): void {
  const callsign = state.callsign;
  const altitudeFt = Math.round(state.altitude);
  const speedKt = Math.round(state.speed);
  const vertical = Math.round(state.verticalSpeed);

  // Vertical speed reads as +1800 / -1200 / level, which is how a controller scans it.
  const verticalText =
    vertical === 0 ? '' : `${vertical > 0 ? '+' : ''}${(vertical / 100).toFixed(1)}`;

  const line1 = callsign;
  const line2 = `${altitudeFt} ${speedKt}${verticalText === '' ? '' : ` ${verticalText}`}`;

  ctx.save();
  ctx.font = FONT_DATA;

  const lineHeight = 12;
  const paddingX = 4;
  const width = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width) + paddingX * 2;
  const height = lineHeight * 2 + paddingX;

  // Place the tag up and to the right, with a short leader so the association is unambiguous.
  const tagX = screen.x + LEADER_PX;
  const tagY = screen.y - LEADER_PX - height;

  ctx.strokeStyle = COLOR_TAG_BORDER;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(screen.x, screen.y);
  ctx.lineTo(tagX, tagY + height);
  ctx.stroke();

  ctx.fillStyle = COLOR_TAG_BACKDROP;
  ctx.fillRect(tagX, tagY, width, height);
  ctx.strokeStyle = COLOR_TAG_BORDER;
  ctx.strokeRect(tagX, tagY, width, height);

  // A pending request is flagged on the tag itself, not only in the strip list: the player is looking
  // at the map when the radio calls.
  if (state.hasPendingRequest) {
    ctx.fillStyle = COLOR_WARNING;
    ctx.beginPath();
    ctx.arc(tagX + width - 5, tagY + 5, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.fillStyle = COLOR_TEXT_PRIMARY;
  ctx.fillText(line1, tagX + paddingX, tagY + paddingX - 1);

  ctx.fillStyle = COLOR_TEXT_SECONDARY;
  ctx.font = FONT_SMALL;
  ctx.fillText(line2, tagX + paddingX, tagY + paddingX + lineHeight - 1);

  ctx.restore();
}

/**
 * Distance between two aircraft in nautical miles, for the conflict overlay.
 *
 * Lives here rather than in the safety layer because the renderer needs it for drawing and the
 * safety checker already owns the authoritative version — this is a display convenience only.
 */
export function displayDistanceNM(a: AircraftState, b: AircraftState): number {
  return metersToNM(meters(Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y)));
}
