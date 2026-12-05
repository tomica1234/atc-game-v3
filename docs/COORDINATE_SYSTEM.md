# Coordinate System Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Coordinate System Hierarchy](#1-coordinate-system-hierarchy)
2. [World Coordinate System](#2-world-coordinate-system)
3. [Screen Coordinate System](#3-screen-coordinate-system)
4. [Physical Unit Types](#4-physical-unit-types)
5. [Coordinate Transformations](#5-coordinate-transformations)
6. [Heading and Bearing Conventions](#6-heading-and-bearing-conventions)
7. [Altitude Reference Systems](#7-altitude-reference-systems)
8. [Common Pitfalls & Prevention](#8-common-pitfalls--prevention)

---

## 1. Coordinate System Hierarchy

The system uses **four distinct coordinate spaces**, each with clear boundaries and transformation rules:

```
┌─────────────────────────────────────────────────────────┐
│              WORLD COORDINATE SYSTEM                     │
│         (Meters, East-North, Physical Reality)           │
│                                                          │
│  • Origin: Airport reference point                       │
│  • Units: Meters                                         │
│  • Axes: X = East, Y = North                            │
│  • Used by: Simulation engine, physics, AI              │
└───────────────────────┬─────────────────────────────────┘
                        │ World-to-Screen Transform
                        ↓
┌─────────────────────────────────────────────────────────┐
│              SCREEN COORDINATE SYSTEM                    │
│         (Pixels, Canvas Space, Display)                  │
│                                                          │
│  • Origin: Top-left corner of canvas                     │
│  • Units: Pixels                                         │
│  • Axes: X = Right, Y = Down (inverted from math conv.) │
│  • Used by: Renderer only                               │
└───────────────────────┬─────────────────────────────────┘
                        │ Camera Transform (pan/zoom)
                        ↓
┌─────────────────────────────────────────────────────────┐
│              CAMERA COORDINATE SYSTEM                    │
│         (View-space, User's Current View)                │
│                                                          │
│  • Controlled by: Player pan/zoom actions               │
│  • Parameters: centerX, centerY, zoomLevel              │
│  • Used by: Renderer for viewport calculation           │
└───────────────────────┬─────────────────────────────────┘
                        │ Projection (orthographic)
                        ↓
┌─────────────────────────────────────────────────────────┐
│              RENDER OUTPUT                               │
│         (Final pixel positions on screen)                │
└─────────────────────────────────────────────────────────┘
```

**Critical Rule:** These coordinate systems **never mix**. Each layer has explicit conversion functions.

---

## 2. World Coordinate System

### 2.1 Definition

The world coordinate system represents **physical reality** in metric units:

| Property | Value |
|----------|-------|
| **Origin** | Airport reference point (ARPT) - typically runway threshold or geometric center |
| **X-axis** | East direction (positive = east) |
| **Y-axis** | North direction (positive = north) |
| **Z-axis** | Altitude (upward positive, handled separately as scalar) |
| **Units** | Meters for horizontal position |
| **Precision** | Float64 (sub-meter precision sufficient) |

### 2.2 Position Representation

```typescript
interface WorldPosition {
  x: number; // Meters East of origin
  y: number; // Meters North of origin
}

// Example: Aircraft at 500m east, 1200m north of airport reference
const aircraftPos: WorldPosition = {
  x: 500,
  y: 1200,
};
```

### 2.3 Distance Calculations

All distances in world space use Euclidean distance in meters:

```typescript
function calculateDistance(a: WorldPosition, b: WorldPosition): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy); // Result in meters
}

// Convert to nautical miles for separation checks
function metersToNauticalMiles(meters: number): number {
  return meters / 1852; // 1 NM = 1852 meters exactly
}

// Separation check example
const lateralSeparationNM = metersToNauticalMiles(calculateDistance(ac1.position, ac2.position));
if (lateralSeparationNM < 3.0) {
  // Violation: less than 3 NM lateral separation
}
```

### 2.4 Velocity Representation

Velocity is stored as speed + heading (not vx/vy components):

```typescript
interface AircraftState {
  speed: SpeedKnots;     // Scalar speed in knots
  heading: HeadingDegrees; // Direction of travel (0-360°, true north reference)
}

// Convert to velocity vector when needed for physics integration
function speedHeadingToVelocity(speed: SpeedKnots, heading: HeadingDegrees): WorldVelocity {
  const speedMPS = knotsToMetersPerSecond(speed);
  const headingRad = degreesToRadians(heading);
  
  return {
    vx: speedMPS * Math.sin(headingRad), // East component
    vy: speedMPS * Math.cos(headingRad), // North component
  };
}

// Integrate position over time step
function integratePosition(current: WorldPosition, velocity: WorldVelocity, dt: number): WorldPosition {
  return {
    x: current.x + velocity.vx * dt,
    y: current.y + velocity.vy * dt,
  };
}
```

---

## 3. Screen Coordinate System

### 3.1 Definition

The screen coordinate system is the **canvas rendering space**:

| Property | Value |
|----------|-------|
| **Origin** | Top-left corner of canvas (0, 0) |
| **X-axis** | Right direction (positive = right) |
| **Y-axis** | Down direction (positive = down, inverted from math convention) |
| **Units** | Pixels |
| **Range** | [0, canvas.width] × [0, canvas.height] |

### 3.2 Y-Axis Inversion

**Critical difference:** Screen Y increases downward, but world Y increases upward (north).

```typescript
// World coordinate: North is positive Y
const worldNorth = 1000; // 1000m north of airport

// Screen coordinate: Down is positive Y
// To display "north" at top of screen, we invert:
const screenY = canvas.height - (worldY * pixelsPerMeter);
```

### 3.3 Pixel Scale Factor

Define a consistent scale factor for world-to-screen conversion:

```typescript
interface CameraState {
  centerX: number;      // World X at center of screen (meters)
  centerY: number;      // World Y at center of screen (meters)
  zoomLevel: number;    // Pixels per meter (e.g., 2.0 = 2 pixels per meter)
}

// Default zoom levels:
const ZOOM_AIRPORT_DETAIL = 5.0;   // 5 px/m - close-up view for ground control
const ZOOM_RADAR_VIEW = 1.0;       // 1 px/m - wide area for approach control
const ZOOM_EN_ROUTE = 0.2;         // 0.2 px/m - regional view
```

---

## 4. Physical Unit Types

### 4.1 Branded Type Pattern

Use TypeScript's branded types to prevent unit confusion at compile time:

```typescript
// src/core/units/distance.ts

/** Base numeric type */
type Meters = number;
type NauticalMiles = number;
type Feet = number;

/** Branded types with phantom fields */
export type DistanceMeters = Meters & { readonly __brand: 'DistanceMeters' };
export type DistanceNauticalMiles = NauticalMiles & { readonly __brand: 'DistanceNauticalMiles' };
export type DistanceFeet = Feet & { readonly __brand: 'DistanceFeet' };

/** Constructor functions (only way to create branded values) */
export function meters(value: number): DistanceMeters {
  return value as DistanceMeters;
}

export function nauticalMiles(value: number): DistanceNauticalMiles {
  return value as DistanceNauticalMiles;
}

export function feet(value: number): DistanceFeet {
  return value as DistanceFeet;
}

/** Conversion functions (explicit, tested) */
export function metersToNM(m: DistanceMeters): DistanceNauticalMiles {
  return nauticalMiles(m / 1852);
}

export function nmToMeters(nm: DistanceNauticalMiles): DistanceMeters {
  return meters(nm * 1852);
}

export function feetToMeters(ft: DistanceFeet): DistanceMeters {
  return meters(ft * 0.3048);
}

export function metersToFeet(m: DistanceMeters): DistanceFeet {
  return feet(m / 0.3048);
}
```

### 4.2 Speed Units

```typescript
// src/core/units/speed.ts

type Knots = number;
type MetersPerSecond = number;

export type SpeedKnots = Knots & { readonly __brand: 'SpeedKnots' };
export type SpeedMPS = MetersPerSecond & { readonly __brand: 'SpeedMPS' };

export function knots(value: number): SpeedKnots {
  return value as SpeedKnots;
}

export function metersPerSecond(value: number): SpeedMPS {
  return value as SpeedMPS;
}

/** Conversion factors */
const KNOTS_TO_MPS = 0.514444; // 1 knot = 0.514444 m/s exactly

export function knotsToMPS(k: SpeedKnots): SpeedMPS {
  return metersPerSecond(k * KNOTS_TO_MPS);
}

export function mpsToKnots(mps: SpeedMPS): SpeedKnots {
  return knots(mps / KNOTS_TO_MPS);
}
```

### 4.3 Angle Units

```typescript
// src/core/units/angle.ts

type Degrees = number;
type Radians = number;

export type HeadingDegrees = Degrees & { readonly __brand: 'HeadingDegrees' };
export type AngleRadians = Radians & { readonly __brand: 'AngleRadians' };

export function degrees(value: number): HeadingDegrees {
  // Normalize to [0, 360)
  const normalized = ((value % 360) + 360) % 360;
  return normalized as HeadingDegrees;
}

export function radians(value: number): AngleRadians {
  return value as AngleRadians;
}

export function degreesToRadians(d: HeadingDegrees): AngleRadians {
  return radians(d * Math.PI / 180);
}

export function radiansToDegrees(r: AngleRadians): HeadingDegrees {
  return degrees(r * 180 / Math.PI);
}
```

### 4.4 Altitude Units

```typescript
// src/core/units/altitude.ts

type FeetMSL = number; // Mean Sea Level
type FeetAGL = number; // Above Ground Level

export type AltitudeFeetMSL = FeetMSL & { readonly __brand: 'AltitudeFeetMSL' };
export type AltitudeFeetAGL = FeetAGL & { readonly __brand: 'AltitudeFeetAGL' };

export function altitudeMSL(value: number): AltitudeFeetMSL {
  return value as AltitudeFeetMSL;
}

export function altitudeAGL(value: number): AltitudeFeetAGL {
  return value as AltitudeFeetAGL;
}

/** Convert between MSL and AGL (requires airport elevation) */
export function mslToAgl(msl: AltitudeFeetMSL, airportElevationFT: number): AltitudeFeetAGL {
  return altitudeAGL(msl - airportElevationFT);
}

export function aglToMsl(agl: AltitudeFeetAGL, airportElevationFT: number): AltitudeFeetMSL {
  return altitudeMSL(agl + airportElevationFT);
}
```

### 4.5 Why Branded Types?

**Without branding (dangerous):**
```typescript
function calculateSeparation(ac1: Aircraft, ac2: Aircraft) {
  const dist = Math.sqrt(/* ... */); // Is this meters? NM? Feet? Who knows!
  return dist;
}

// Caller doesn't know what unit they're getting
if (calculateSeparation(ac1, ac2) < 3) { // 3 what?!
  alert('Too close!');
}
```

**With branding (safe):**
```typescript
function calculateSeparation(ac1: Aircraft, ac2: Aircraft): DistanceNauticalMiles {
  const metersDist = /* ... */;
  return metersToNM(meters(metersDist)); // Explicit conversion
}

// Compiler enforces correct comparison
if (calculateSeparation(ac1, ac2) < nauticalMiles(3)) {
  alert('Too close!'); // Clear: comparing NM to NM
}
```

---

## 5. Coordinate Transformations

### 5.1 World → Screen Transformation

```typescript
class CoordinateTransformer {
  constructor(private camera: CameraState) {}
  
  /**
   * Convert world position to screen pixel coordinates
   */
  worldToScreen(worldPos: WorldPosition): ScreenPosition {
    const { centerX, centerY, zoomLevel } = this.camera;
    
    // Calculate offset from camera center
    const offsetX = worldPos.x - centerX;
    const offsetY = worldPos.y - centerY;
    
    // Apply zoom (pixels per meter)
    const pixelOffsetX = offsetX * zoomLevel;
    const pixelOffsetY = offsetY * zoomLevel;
    
    // Center on screen, invert Y-axis
    const screenX = this.canvasWidth / 2 + pixelOffsetX;
    const screenY = this.canvasHeight / 2 - pixelOffsetY; // Invert Y!
    
    return { x: screenX, y: screenY };
  }
  
  /**
   * Convert screen position back to world coordinates (for hit-testing)
   */
  screenToWorld(screenPos: ScreenPosition): WorldPosition {
    const { centerX, centerY, zoomLevel } = this.camera;
    
    // Reverse the transformation
    const pixelOffsetX = screenPos.x - this.canvasWidth / 2;
    const pixelOffsetY = -(screenPos.y - this.canvasHeight / 2); // Invert Y back
    
    const worldOffsetX = pixelOffsetX / zoomLevel;
    const worldOffsetY = pixelOffsetY / zoomLevel;
    
    return {
      x: centerX + worldOffsetX,
      y: centerY + worldOffsetY,
    };
  }
}
```

### 5.2 Camera Pan Implementation

When player drags mouse to pan:

```typescript
class CameraController {
  private camera: CameraState;
  
  handlePan(startScreen: ScreenPosition, endScreen: ScreenPosition) {
    const transformer = new CoordinateTransformer(this.camera);
    
    // Convert screen drag delta to world delta
    const startWorld = transformer.screenToWorld(startScreen);
    const endWorld = transformer.screenToWorld(endScreen);
    
    const worldDeltaX = endWorld.x - startWorld.x;
    const worldDeltaY = endWorld.y - startWorld.y;
    
    // Move camera center in opposite direction of drag
    this.camera.centerX -= worldDeltaX;
    this.camera.centerY -= worldDeltaY;
  }
  
  handleZoom(wheelDelta: number, mouseScreenPos: ScreenPosition) {
    const transformer = new CoordinateTransformer(this.camera);
    
    // Get world position under mouse before zoom
    const worldBefore = transformer.screenToWorld(mouseScreenPos);
    
    // Apply zoom change
    const zoomFactor = wheelDelta > 0 ? 1.1 : 0.9;
    this.camera.zoomLevel *= zoomFactor;
    
    // Clamp zoom to reasonable bounds
    this.camera.zoomLevel = Math.max(0.1, Math.min(20, this.camera.zoomLevel));
    
    // Get world position under mouse after zoom
    const transformerAfter = new CoordinateTransformer(this.camera);
    const worldAfter = transformerAfter.screenToWorld(mouseScreenPos);
    
    // Adjust camera center so world point stays under mouse
    this.camera.centerX += worldBefore.x - worldAfter.x;
    this.camera.centerY += worldBefore.y - worldAfter.y;
  }
}
```

### 5.3 Rotation Transformation (Future: 3D)

For future 3D renderer with rotated views:

```typescript
function rotateWorldPoint(point: WorldPosition, angleDegrees: number): WorldPosition {
  const angleRad = degreesToRadians(degrees(angleDegrees));
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  
  return {
    x: point.x * cos - point.y * sin,
    y: point.x * sin + point.y * cos,
  };
}
```

---

## 6. Heading and Bearing Conventions

### 6.1 True Heading vs Magnetic Heading

| Type | Definition | Reference | Use Case |
|------|-----------|-----------|----------|
| **True Heading** | Direction relative to True North | Geographic North Pole | Simulation internal calculations |
| **Magnetic Heading** | Direction relative to Magnetic North | Earth's magnetic pole | Real-world navigation (varies by location) |

**Decision:** Use **True Heading** throughout simulation. Display magnetic heading in UI if needed (apply variation correction).

```typescript
// Internal: always true heading
aircraft.heading = degrees(270); // Flying west (true)

// UI display: convert to magnetic if airport has known variation
const magneticVariation = -5.2; // Degrees (example for Tokyo area)
function trueToMagnetic(trueHeading: HeadingDegrees, variation: number): HeadingDegrees {
  return degrees(trueHeading + variation);
}

// Example: True 270° with -5.2° variation = Magnetic 264.8° ≈ 265°
```

### 6.2 Heading Normalization

Always normalize headings to [0, 360):

```typescript
function normalizeHeading(heading: number): HeadingDegrees {
  return degrees(((heading % 360) + 360) % 360);
}

// Examples:
normalizeHeading(370);  // → 10°
normalizeHeading(-10);  // → 350°
normalizeHeading(720);  // → 0°
```

### 6.3 Turn Direction Calculation

When issuing turn instructions, determine shortest direction:

```typescript
function calculateTurnDirection(currentHeading: HeadingDegrees, targetHeading: HeadingDegrees): 'LEFT' | 'RIGHT' {
  const current = normalizeHeading(currentHeading);
  const target = normalizeHeading(targetHeading);
  
  const clockwiseDiff = (target - current + 360) % 360;
  const counterClockwiseDiff = (current - target + 360) % 360;
  
  return clockwiseDiff <= counterClockwiseDiff ? 'RIGHT' : 'LEFT';
}

// Example: From 350° to 10°
// Clockwise: 20°, Counter-clockwise: 340° → Turn RIGHT (shortest path)
```

### 6.4 Runway Numbers

Runway numbers are derived from magnetic heading, rounded to nearest 10 degrees:

```typescript
function runwayNumberFromMagneticHeading(magneticHeading: HeadingDegrees): string {
  const normalized = normalizeHeading(magneticHeading);
  const number = Math.round(normalized / 10);
  return number === 0 ? '36' : number.toString();
}

// Example: Magnetic heading 274° → Round to 270° → Runway 27
// Example: Magnetic heading 092° → Round to 090° → Runway 09
```

**Important:** Store runway physical heading as **true heading** in airport data. Calculate runway number for display only.

---

## 7. Altitude Reference Systems

### 7.1 Altitude Types

| Type | Abbreviation | Reference | Use Case |
|------|--------------|-----------|----------|
| **Mean Sea Level** | MSL | Average sea level | Aircraft altitude, flight levels |
| **Above Ground Level** | AGL | Airport elevation | Height above runway, terrain clearance |
| **Height Above Threshold** | HAT | Runway threshold elevation | Decision heights, minimums |

### 7.2 Storage Convention

**Store all altitudes as MSL** (feet):

```typescript
interface AircraftState {
  altitude: AltitudeFeetMSL; // Always MSL, never AGL
}
```

**Convert to AGL only for display or specific checks:**

```typescript
function getAltitudeAGL(aircraft: AircraftState, airportElevationFT: number): AltitudeFeetAGL {
  return mslToAgl(aircraft.altitude, airportElevationFT);
}

// Example: Touchdown detection
const altitudeAGL = getAltitudeAGL(aircraft, airport.elevation);
if (altitudeAGL <= altitudeAGL(50)) {
  // Aircraft within 50 feet of ground → potential touchdown
}
```

### 7.3 Flight Levels

Above transition altitude (typically 18,000 ft), altitudes expressed as flight levels:

```typescript
function altitudeToFlightLevel(msl: AltitudeFeetMSL): string {
  const thousands = Math.floor(msl / 100);
  return `FL${thousands.toString().padStart(3, '0')}`;
}

// Example: 35,000 ft MSL → "FL350"
```

---

## 8. Common Pitfalls & Prevention

### 8.1 Unit Confusion Bugs (Prevented by Design)

| Bug Pattern | Prevention Mechanism |
|-------------|---------------------|
| Mixing knots and m/s in calculation | Branded types force explicit conversion |
| Comparing meters to nautical miles | Type system rejects incompatible comparisons |
| Using pixels as distance | Pixel coordinates only exist in renderer, never in simulation |
| Confusing feet and meters for altitude | Separate branded types with distinct constructors |

### 8.2 Coordinate System Confusion

| Bug Pattern | Prevention Mechanism |
|-------------|---------------------|
| Storing screen coords in aircraft state | Simulation only knows WorldPosition; ScreenPosition exists only in renderer |
| Forgetting Y-axis inversion | Centralized transformation function with tests |
| Applying zoom twice | Single source of truth: CameraState object |

### 8.3 Heading Convention Errors

| Bug Pattern | Prevention Mechanism |
|-------------|---------------------|
| Using magnetic heading internally | Documentation + code review enforcement |
| Not normalizing to [0, 360) | `degrees()` constructor auto-normalizes |
| Wrong turn direction logic | Dedicated `calculateTurnDirection()` function with unit tests |

### 8.4 Testing Strategy for Coordinates

```typescript
// test/unit/coordinate-transform.test.ts
describe('Coordinate transformations', () => {
  it('converts world to screen correctly', () => {
    const camera: CameraState = { centerX: 0, centerY: 0, zoomLevel: 2.0 };
    const transformer = new CoordinateTransformer(camera);
    
    // Point 100m east, 100m north should appear right and up from center
    const world: WorldPosition = { x: 100, y: 100 };
    const screen = transformer.worldToScreen(world);
    
    expect(screen.x).toBeGreaterThan(canvasWidth / 2); // Right of center
    expect(screen.y).toBeLessThan(canvasHeight / 2);   // Above center (Y inverted)
  });
  
  it('round-trips world → screen → world without loss', () => {
    const original: WorldPosition = { x: 123.456, y: 789.012 };
    const screen = transformer.worldToScreen(original);
    const recovered = transformer.screenToWorld(screen);
    
    expect(recovered.x).toBeCloseTo(original.x, 5);
    expect(recovered.y).toBeCloseTo(original.y, 5);
  });
});

describe('Unit conversions', () => {
  it('converts knots to m/s correctly', () => {
    expect(knotsToMPS(knots(100))).toBeCloseTo(metersPerSecond(51.444), 2);
  });
  
  it('prevents comparing incompatible units at compile time', () => {
    // This should cause TypeScript error:
    // const dist: DistanceMeters = nauticalMiles(3); // ❌ Type mismatch!
    
    // Correct usage:
    const dist: DistanceMeters = nmToMeters(nauticalMiles(3)); // ✅ Explicit conversion
  });
});
```

---

## Appendix A: Quick Reference Card

| Conversion | Formula | Constant |
|------------|---------|----------|
| Meters → Nautical Miles | `m / 1852` | 1 NM = 1852 m |
| Knots → m/s | `kt × 0.514444` | 1 kt = 0.514444 m/s |
| Feet → Meters | `ft × 0.3048` | 1 ft = 0.3048 m |
| Degrees → Radians | `deg × π/180` | — |
| MSL → AGL | `MSL - airport_elevation` | — |

---

## Appendix B: File Organization

```
src/core/units/
├── distance.ts       # DistanceMeters, DistanceNauticalMiles, etc.
├── speed.ts          # SpeedKnots, SpeedMPS
├── angle.ts          # HeadingDegrees, AngleRadians
├── altitude.ts       # AltitudeFeetMSL, AltitudeFeetAGL
└── index.ts          # Re-export all unit types

src/core/math/
├── vector2d.ts       # WorldPosition, WorldVelocity operations
├── geometry.ts       # Distance, angle calculations
├── interpolation.ts  # Linear interpolation for rendering
└── coordinate-transform.ts  # World ↔ Screen transformations

src/rendering/shared/
├── CameraState.ts    # Camera pan/zoom state
└── CoordinateTransformer.ts  # Rendering-specific transforms
```

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Implement unit type system in Phase 1, write comprehensive conversion tests