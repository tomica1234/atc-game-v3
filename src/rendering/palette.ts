/**
 * Colours used by the 2D renderer.
 *
 * Kept in one place so the radar aesthetic stays consistent and so a light theme can be added
 * later without hunting through draw calls. The design doc asks for a dark background with high
 * contrast on critical information, and for shape coding alongside colour so that no meaning is
 * carried by hue alone — the constants here are paired accordingly.
 */

/** Canvas backdrop: near-black with a blue cast, easier on the eyes than pure black. */
export const COLOR_BACKGROUND = '#0a0e14';

/** Grass and terrain around the airport. Slightly lighter so runways read as distinct. */
export const COLOR_TERRAIN = '#121820';

/** Runway surface. Bright enough to be the brightest thing on screen at radar zoom. */
export const COLOR_RUNWAY = '#3a4450';
export const COLOR_RUNWAY_CENTERLINE = '#c8d4e0';
export const COLOR_RUNWAY_EDGE = '#6b7885';

/** Taxiway surface, dimmer than the runway so the active strip stands out. */
export const COLOR_TAXIWAY = '#232c36';
export const COLOR_TAXIWAY_CENTERLINE = '#4a5a6b';

/** Gate stands. */
export const COLOR_GATE = '#2d3a48';
export const COLOR_GATE_LABEL = '#7f8fa0';

/** Apron pavement: lighter than taxiway so stands read as paved areas. */
export const COLOR_APRON = '#2a3340';

/** Terminal and hangar buildings. */
export const COLOR_BUILDING = '#39424e';
export const COLOR_BUILDING_EDGE = '#556070';

/** Control tower: distinct so it is findable at a glance. */
export const COLOR_TOWER = '#4a5568';

/** Issued taxi route overlay: a cyan dashed line the player can trace. */
export const COLOR_ROUTE_OVERLAY = '#22d3ee';

/** Future-position ghost: a faint hollow circle ahead of the aircraft. */
export const COLOR_FUTURE_GHOST = '#64748b';

/** Controlled airspace boundary. Dashed so it reads as a limit rather than a feature. */
export const COLOR_AIRSPACE_BOUNDARY = '#2f4a5e';

/** Aircraft by operation. Departures and arrivals must be distinguishable at a glance. */
export const COLOR_AIRCRAFT_DEPARTURE = '#4ade80';
export const COLOR_AIRCRAFT_ARRIVAL = '#60a5fa';

/** Selection ring and hover highlight. */
export const COLOR_SELECTED = '#fbbf24';
export const COLOR_HOVER = '#94a3b8';

/** Conflict and warning overlays. */
export const COLOR_WARNING = '#f59e0b';
export const COLOR_VIOLATION = '#ef4444';

/** Data tag text. Bright on dark for legibility at small sizes. */
export const COLOR_TEXT_PRIMARY = '#e2e8f0';
export const COLOR_TEXT_SECONDARY = '#94a3b8';
export const COLOR_TEXT_DIM = '#64748b';

/** Backing plate behind data tags, so text stays readable over terrain and runways. */
export const COLOR_TAG_BACKDROP = 'rgba(10, 14, 20, 0.78)';
export const COLOR_TAG_BORDER = 'rgba(148, 163, 184, 0.28)';

/** Fonts: monospace for data, sans-serif for labels, per the design doc. */
export const FONT_DATA = '11px ui-monospace, "SFMono-Regular", Menlo, monospace';
export const FONT_LABEL = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
export const FONT_SMALL = '10px ui-monospace, "SFMono-Regular", Menlo, monospace';
