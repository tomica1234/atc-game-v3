# Flight Model Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Flight Model Philosophy](#1-flight-model-philosophy)
2. [Aircraft Performance Data Structure](#2-aircraft-performance-data-structure)
3. [Horizontal Movement Model](#3-horizontal-movement-model)
4. [Vertical Movement Model](#4-vertical-movement-model)
5. [Turn Dynamics](#5-turn-dynamics)
6. [Ground Movement Model](#6-ground-movement-model)
7. [Takeoff Procedure](#7-takeoff-procedure)
8. [Landing Procedure](#8-landing-procedure)
9. [Go-Around Procedure](#9-go-around-procedure)
10. [Aircraft Type Variations](#10-aircraft-type-variations)

---

## 1. Flight Model Philosophy

### 1.1 Design Principles

| Principle | Description | Rationale |
|-----------|-------------|-----------|
| **Continuous State** | All physical quantities change smoothly over time | No teleportation, instantaneous jumps |
| **Physics-Based** | Acceleration/deceleration follow realistic curves | Predictable behavior players can learn |
| **Simplified but Plausible** | Not full aerodynamic simulation, but natural motion | Balance realism with computational efficiency |
| **Type-Specific** | Different aircraft types have distinct performance | Strategic depth (heavy vs light handling) |
| **Deterministic** | Same inputs always produce same outputs | Replayability, testing reliability |

### 1.2 What We Simulate vs Abstract

| Aspect | Simulated Level | Abstraction |
|--------|----------------|-------------|
| **Position/Velocity** | Full continuous integration | — |
| **Acceleration** | Realistic curves based on thrust/drag | Simplified engine model |
| **Turning** | Coordinated turn physics (bank angle → turn rate) | No gust effects, no spiral dive recovery |
| **Climb/Descent** | Rate-based with speed dependencies | No detailed lift/drag calculations |
| **Ground Taxi** | Speed-limited path following | No suspension dynamics, no tire slip |
| **Wind Effects** | Constant wind vector (future: variable) | No turbulence, wind shear initially |

### 1.3 Prohibited Behaviors (Explicitly Forbidden)

❌ **Never implement these:**
- Instantaneous position changes (teleportation)
- Instantaneous heading changes (snap turns)
- Acceleration beyond aircraft performance limits
- Deceleration to zero in mid-air
- Landing detection at altitudes > 100 ft AGL
- Touchdown outside runway boundaries
- Complete stop during go-around climb
- Unnatural rapid acceleration/deceleration

✅ **Always ensure:**
- Smooth interpolation between states
- Physical limits respected (max bank angle, max climb rate)
- Continuous derivatives (no velocity discontinuities)
- Realistic time-to-state transitions

---

## 2. Aircraft Performance Data Structure

### 2.1 Performance Profile Schema

```typescript
interface AircraftPerformanceProfile {
  // Identity
  type: AircraftType; // 'A320', 'B777', 'E190', etc.
  name: string;       // Display name
  
  // Dimensions (for rendering and runway compatibility)
  length: DistanceFeet;
  wingspan: DistanceFeet;
  height: DistanceFeet;
  
  // Wake turbulence category
  wakeCategory: 'LIGHT' | 'MEDIUM' | 'HEAVY' | 'SUPER';
  
  // Speed limits (indicated airspeed)
  vfeMax: SpeedKnots;           // Max flap extension speed
  vaMax: SpeedKnots;            // Maneuvering speed
  vneMax: SpeedKnots;           // Never-exceed speed
  
  // Takeoff performance
  takeoff: {
    vrSpeed: SpeedKnots;        // Rotation speed
    v2Speed: SpeedKnots;        // Takeoff safety speed
    typicalTakeoffRollTime: number; // Seconds (reference value)
    accelerationRate: AccelerationMPS2; // Average during takeoff roll
  };
  
  // Approach performance
  approach: {
    vrefSpeed: SpeedKnots;      // Reference landing speed
    typicalApproachSpeed: SpeedKnots;
    glidePathAngle: number;     // Degrees (typically 3°)
  };
  
  // Climb/descent performance
  climb: {
    initialRate: VerticalSpeedFPM;   // Rate at sea level, takeoff config
    cruiseRate: VerticalSpeedFPM;    // Rate at cruise altitude
    normalClimbSpeed: SpeedKnots;    // Typical climb speed
  };
  
  descent: {
    initialRate: VerticalSpeedFPM;   // Initial descent from cruise
    approachRate: VerticalSpeedFPM;  // Descent on approach
    normalDescentSpeed: SpeedKnots;  // Typical descent speed
  };
  
  // Turn performance
  turn: {
    maxBankAngle: number;              // Degrees (typically 25-30°)
    standardRateTurnSpeed: SpeedKnots; // Speed for 3°/sec standard rate turn
    minTurnRadiusAtCruise: DistanceNauticalMiles;
  };
  
  // Ground performance
  ground: {
    maxTaxiSpeed: SpeedKnots;          // Normal taxi speed limit
    pushbackSpeed: SpeedKnots;         // Very slow pushback speed
    maxTurnRateOnGround: number;       // Degrees per second (taxiway turns)
  };
  
  // Fuel consumption (simplified)
  fuelBurn: {
    idlePerHour: number;               // Gallons/hour at idle
    climbPerHour: number;              // Gallons/hour during climb
    cruisePerHour: number;             // Gallons/hour at cruise
    approachPerHour: number;           // Gallons/hour on approach
  };
}
```

### 2.2 Example Profiles (MVP)

#### Narrow-Body Aircraft (A320-like)
```typescript
const A320_PROFILE: AircraftPerformanceProfile = {
  type: 'A320',
  name: 'Airbus A320-200',
  length: feet(123),
  wingspan: feet(117),
  height: feet(49),
  wakeCategory: 'MEDIUM',
  
  vfeMax: knots(180),
  vaMax: knots(250),
  vneMax: knots(350),
  
  takeoff: {
    vrSpeed: knots(140),
    v2Speed: knots(150),
    typicalTakeoffRollTime: 35, // seconds
    accelerationRate: metersPerSecond(3.5), // ~3.5 m/s² average
  },
  
  approach: {
    vrefSpeed: knots(135),
    typicalApproachSpeed: knots(140),
    glidePathAngle: 3.0,
  },
  
  climb: {
    initialRate: verticalSpeedFPM(1800),
    cruiseRate: verticalSpeedFPM(2200),
    normalClimbSpeed: knots(250),
  },
  
  descent: {
    initialRate: verticalSpeedFPM(1500),
    approachRate: verticalSpeedFPM(1000),
    normalDescentSpeed: knots(280),
  },
  
  turn: {
    maxBankAngle: 25,
    standardRateTurnSpeed: knots(200),
    minTurnRadiusAtCruise: nauticalMiles(1.5),
  },
  
  ground: {
    maxTaxiSpeed: knots(25),
    pushbackSpeed: knots(4),
    maxTurnRateOnGround: 15, // degrees/sec
  },
  
  fuelBurn: {
    idlePerHour: 200,
    climbPerHour: 1200,
    cruisePerHour: 1100,
    approachPerHour: 400,
  },
};
```

#### Wide-Body Aircraft (B777-like)
```typescript
const B777_PROFILE: AircraftPerformanceProfile = {
  type: 'B777',
  name: 'Boeing 777-200ER',
  length: feet(209),
  wingspan: feet(195),
  height: feet(60),
  wakeCategory: 'HEAVY',
  
  // ... similar structure with heavier/slower values
  takeoff: {
    vrSpeed: knots(160),
    v2Speed: knots(170),
    typicalTakeoffRollTime: 45,
    accelerationRate: metersPerSecond(3.0), // Slower acceleration due to weight
  },
  
  approach: {
    vrefSpeed: knots(145),
    typicalApproachSpeed: knots(150),
  },
  
  climb: {
    initialRate: verticalSpeedFPM(1500), // Slower initial climb
    cruiseRate: verticalSpeedFPM(2000),
  },
  
  // ... rest of profile
};
```

#### Regional Jet (E190-like)
```typescript
const E190_PROFILE: AircraftPerformanceProfile = {
  type: 'E190',
  name: 'Embraer E190',
  length: feet(115),
  wingspan: feet(92),
  height: feet(34),
  wakeCategory: 'LIGHT',
  
  takeoff: {
    vrSpeed: knots(130),
    v2Speed: knots(140),
    typicalTakeoffRollTime: 30,
    accelerationRate: metersPerSecond(4.0), // Quicker acceleration (lighter)
  },
  
  approach: {
    vrefSpeed: knots(120),
    typicalApproachSpeed: knots(125),
  },
  
  // ... lighter/faster profile overall
};
```

---

## 3. Horizontal Movement Model

### 3.1 Position Integration

Position updates using velocity integration at each tick:

```typescript
function updateHorizontalPosition(
  currentPos: WorldPosition,
  speed: SpeedKnots,
  heading: HeadingDegrees,
  dt: number
): WorldPosition {
  // Convert speed to m/s
  const speedMPS = knotsToMPS(speed);
  
  // Convert heading to radians
  const headingRad = degreesToRadians(heading);
  
  // Calculate velocity components
  const vx = speedMPS * Math.sin(headingRad); // East component
  const vy = speedMPS * Math.cos(headingRad); // North component
  
  // Integrate position
  return {
    x: currentPos.x + vx * dt,
    y: currentPos.y + vy * dt,
  };
}
```

### 3.2 Speed Control (Acceleration/Deceleration)

Aircraft accelerate/decelerate toward target speed with realistic rates:

```typescript
function updateSpeed(
  currentSpeed: SpeedKnots,
  targetSpeed: SpeedKnots | null,
  profile: AircraftPerformanceProfile,
  phase: FlightPhase,
  dt: number
): SpeedKnots {
  if (targetSpeed === null) return currentSpeed;
  
  const currentMPS = knotsToMPS(currentSpeed);
  const targetMPS = knotsToMPS(targetSpeed);
  
  // Determine max acceleration/deceleration based on phase
  let maxAccel: SpeedMPS;
  
  if (phase === 'TAKEOFF_ROLL') {
    maxAccel = profile.takeoff.accelerationRate;
  } else if (phase === 'LANDING_ROLL') {
    // Deceleration via spoilers/reverse thrust (higher rate)
    maxAccel = metersPerSecond(4.0); // Faster deceleration on ground
  } else {
    // In-flight acceleration/deceleration (gentler)
    maxAccel = metersPerSecond(1.5); // Typical jet acceleration
  }
  
  // Calculate desired change
  const speedDiff = targetMPS - currentMPS;
  const maxChange = maxAccel * dt;
  
  // Apply limited change
  let newSpeedMPS: SpeedMPS;
  if (Math.abs(speedDiff) <= maxChange) {
    newSpeedMPS = targetMPS; // Reached target
  } else {
    newSpeedMPS = currentMPS + Math.sign(speedDiff) * maxChange;
  }
  
  // Clamp to physical limits
  newSpeedMPS = Math.max(metersPerSecond(0), Math.min(newSpeedMPS, knotsToMPS(profile.vneMax)));
  
  return mpsToKnots(newSpeedMPS);
}
```

### 3.3 Ground Speed vs True Airspeed

**Simplification for MVP:** Assume no wind initially. Later add wind vector:

```typescript
// Future enhancement with wind:
interface WindState {
  direction: HeadingDegrees; // Where wind is coming FROM
  speed: SpeedKnots;
}

function calculateGroundSpeed(
  trueAirspeed: SpeedKnots,
  heading: HeadingDegrees,
  wind: WindState
): SpeedKnots {
  // Vector addition of TAS and wind
  // This affects ground track vs heading difference
  // Implementation deferred to Phase 6+ (weather features)
  return trueAirspeed; // MVP: assume no wind
}
```

---

## 4. Vertical Movement Model

### 4.1 Climb/Destcent Rate Control

Vertical speed controlled by target altitude or direct rate command:

```typescript
function updateVerticalSpeed(
  currentAltitude: AltitudeFeetMSL,
  targetAltitude: AltitudeFeetMSL | null,
  profile: AircraftPerformanceProfile,
  phase: FlightPhase,
  dt: number
): { newAltitude: AltitudeFeetMSL; verticalSpeed: VerticalSpeedFPM } {
  if (targetAltitude === null) {
    // Level flight, maintain current altitude
    return { newAltitude: currentAltitude, verticalSpeed: verticalSpeedFPM(0) };
  }
  
  const altitudeDiff = targetAltitude - currentAltitude;
  
  // Determine appropriate climb/descent rate based on phase and altitude
  let targetRate: VerticalSpeedFPM;
  
  if (Math.abs(altitudeDiff) < 100) {
    // Near target, reduce rate for smooth capture
    targetRate = verticalSpeedFPM(Math.sign(altitudeDiff) * 500);
  } else if (phase === 'INITIAL_CLIMB' || phase === 'GO_AROUND') {
    targetRate = profile.climb.initialRate;
  } else if (phase === 'DESCENT' || phase === 'APPROACH') {
    targetRate = -profile.descent.approachRate; // Negative = descending
  } else {
    // En-route climb/descent
    targetRate = altitudeDiff > 0 
      ? profile.climb.cruiseRate 
      : -profile.descent.initialRate;
  }
  
  // Integrate altitude change
  const ratePerSecond = targetRate / 60; // FPM to feet per second
  const altitudeChange = ratePerSecond * dt;
  const newAltitude = altitudeMSL(currentAltitude + altitudeChange);
  
  return { newAltitude, verticalSpeed: targetRate };
}
```

### 4.2 Altitude Constraints

Enforce minimum/maximum operational altitudes:

```typescript
function clampAltitude(altitude: AltitudeFeetMSL, phase: FlightPhase): AltitudeFeetMSL {
  switch (phase) {
    case 'TAKEOFF_ROLL':
    case 'LANDING_ROLL':
      return altitudeMSL(Math.max(0, altitude)); // Don't go below ground
      
    case 'FINAL_APPROACH':
      // Must stay on glide path, handled separately
      return altitude;
      
    default:
      // General aviation limits
      return altitudeMSL(Math.max(0, Math.min(altitude, altitudeMSL(45000))));
  }
}
```

---

## 5. Turn Dynamics

### 5.1 Coordinated Turn Physics

Based on [Physics of Turns](https://wannamaker.org/aviation/turns/) research:

**Turn Radius Formula:**
```
R = V² / (g × tan(φ))
```
Where:
- R = turn radius (meters)
- V = true airspeed (m/s)
- g = gravitational acceleration (9.81 m/s²)
- φ = bank angle (radians)

**Rate of Turn Formula:**
```
ω = g × tan(φ) / V
```
Where ω is in radians per second.

### 5.2 Implementation

```typescript
function updateHeadingDuringTurn(
  currentHeading: HeadingDegrees,
  targetHeading: HeadingDegrees | null,
  speed: SpeedKnots,
  profile: AircraftPerformanceProfile,
  dt: number
): HeadingDegrees {
  if (targetHeading === null) return currentHeading;
  
  // Calculate desired turn direction (shortest path)
  const turnDirection = calculateTurnDirection(currentHeading, targetHeading);
  
  // Determine bank angle based on speed and desired turn tightness
  const speedMPS = knotsToMPS(speed);
  const maxBankRad = degreesToRadians(degrees(profile.turn.maxBankAngle));
  
  // For simplicity, use proportional control: faster = shallower bank needed
  // This is inverted from intuition but correct physically
  const desiredTurnRate = degreesToRadians(degrees(3)); // Aim for standard rate (3°/sec)
  
  // Calculate required bank angle: tan(φ) = V × ω / g
  const tanBank = (speedMPS * desiredTurnRate) / 9.81;
  let bankAngleRad = Math.atan(tanBank);
  
  // Clamp to maximum bank angle
  bankAngleRad = Math.min(bankAngleRad, maxBankRad);
  
  // Calculate actual turn rate achieved
  const actualTurnRateRad = (9.81 * Math.tan(bankAngleRad)) / speedMPS;
  const actualTurnRateDeg = radiansToDegrees(actualTurnRateRad) * (180 / Math.PI);
  
  // Apply turn over time step
  const headingChange = actualTurnRateDeg * dt;
  const signedChange = turnDirection === 'RIGHT' ? headingChange : -headingChange;
  
  return normalizeHeading(currentHeading + signedChange);
}

function calculateTurnDirection(current: HeadingDegrees, target: HeadingDegrees): 'LEFT' | 'RIGHT' {
  const curr = normalizeHeading(current);
  const tgt = normalizeHeading(target);
  
  const clockwise = (tgt - curr + 360) % 360;
  const counterClockwise = (curr - tgt + 360) % 360;
  
  return clockwise <= counterClockwise ? 'RIGHT' : 'LEFT';
}
```

### 5.3 Turn Completion Detection

```typescript
function hasReachedTargetHeading(
  currentHeading: HeadingDegrees,
  targetHeading: HeadingDegrees,
  tolerance: number = 1.0 // Degrees
): boolean {
  const diff = Math.abs(normalizeHeading(currentHeading - targetHeading));
  return diff <= tolerance || diff >= (360 - tolerance);
}

// Usage in autopilot logic:
if (hasReachedTargetHeading(aircraft.heading, aircraft.targetHeading)) {
  // Turn complete, level wings
  aircraft.targetHeading = null;
}
```

### 5.4 Ground Turn Model (Different from Air)

Taxiway turns are much tighter and slower:

```typescript
function updateGroundTurn(
  currentHeading: HeadingDegrees,
  targetPathBearing: HeadingDegrees,
  taxiSpeed: SpeedKnots,
  profile: AircraftPerformanceProfile,
  dt: number,
  distanceToNextNode: DistanceMeters
): HeadingDegrees {
  // On ground, turn rate limited by geometry and speed
  const maxTurnRate = profile.ground.maxTurnRateOnGround; // degrees/sec
  
  // Calculate required turn
  let headingDiff = normalizeHeading(targetPathBearing - currentHeading);
  if (headingDiff > 180) headingDiff -= 360;
  if (headingDiff < -180) headingDiff += 360;
  
  // Limit turn rate
  const maxChange = maxTurnRate * dt;
  const actualChange = Math.max(-maxChange, Math.min(maxChange, headingDiff));
  
  return normalizeHeading(currentHeading + actualChange);
}
```

---

## 6. Ground Movement Model

### 6.1 Taxi Path Following

Aircraft follow taxiway centerlines using waypoint navigation:

```typescript
interface TaxiWaypoint {
  position: WorldPosition;
  taxiwayName: string;
  nodeType: 'INTERSECTION' | 'HOLDING_POINT' | 'RUNWAY_ENTRY' | 'GATE';
}

function updateTaxiMovement(
  aircraft: AircraftState,
  route: TaxiWaypoint[],
  profile: AircraftPerformanceProfile,
  dt: number
): AircraftState {
  if (route.length === 0) return aircraft; // Reached destination
  
  const currentWaypoint = route[0];
  const nextWaypoint = route[1] || currentWaypoint; // Last waypoint if no next
  
  // Calculate bearing to next waypoint
  const bearingToNext = calculateBearing(aircraft.position, nextWaypoint.position);
  
  // Update heading toward waypoint (with turn rate limit)
  const newHeading = updateGroundTurn(
    aircraft.heading,
    bearingToNext,
    aircraft.speed,
    profile,
    dt,
    calculateDistance(aircraft.position, nextWaypoint.position)
  );
  
  // Move forward along path
  const newPos = updateHorizontalPosition(
    aircraft.position,
    aircraft.speed,
    newHeading,
    dt
  );
  
  // Check if reached current waypoint
  const distToCurrent = calculateDistance(newPos, currentWaypoint.position);
  if (distToCurrent < meters(10)) { // Within 10 meters
    route.shift(); // Remove completed waypoint
  }
  
  return {
    ...aircraft,
    position: newPos,
    heading: newHeading,
    taxiRoute: route,
  };
}
```

### 6.2 Speed Limits on Ground

```typescript
function getGroundSpeedLimit(
  phase: FlightPhase,
  profile: AircraftPerformanceProfile,
  distanceToRunway: DistanceMeters | null
): SpeedKnots {
  if (phase === 'PUSHBACK') {
    return profile.ground.pushbackSpeed; // Very slow (3-5 kt)
  }
  
  if (phase === 'TAXI_OUT' || phase === 'TAXI_IN') {
    // Reduce speed when approaching runway or gate
    if (distanceToRunway !== null && distanceToRunway < meters(300)) {
      return knots(15); // Slow near runway
    }
    return profile.ground.maxTaxiSpeed; // Normal taxi speed
  }
  
  return knots(0); // Not moving
}
```

---

## 7. Takeoff Procedure

### 7.1 Takeoff Phases

```
AT_HOLDING_POINT → TAKEOFF_ROLL → ROTATION → INITIAL_CLIMB → EN_ROUTE
     (wait)        (accelerate)    (pitch up)   (climb out)
```

### 7.2 Takeoff Roll Implementation

```typescript
function updateTakeoffRoll(
  aircraft: AircraftState,
  profile: AircraftPerformanceProfile,
  dt: number
): AircraftState {
  const vrSpeed = profile.takeoff.vrSpeed;
  
  // Accelerate at takeoff power
  const newSpeed = updateSpeed(
    aircraft.speed,
    knots(180), // Target: V2 + margin (beyond Vr)
    profile,
    'TAKEOFF_ROLL',
    dt
  );
  
  // Move forward along runway centerline
  const runwayHeading = getRunwayHeading(aircraft.assignedRunway);
  const newPos = updateHorizontalPosition(
    aircraft.position,
    newSpeed,
    runwayHeading,
    dt
  );
  
  // Check for rotation ( Vr reached)
  if (newSpeed >= vrSpeed && !aircraft.hasRotated) {
    return {
      ...aircraft,
      speed: newSpeed,
      position: newPos,
      phase: 'INITIAL_CLIMB',
      hasRotated: true,
      // Pitch attitude increases (visual only, not physics-critical)
    };
  }
  
  return {
    ...aircraft,
    speed: newSpeed,
    position: newPos,
  };
}
```

### 7.3 Initial Climb

After rotation, aircraft climbs at specified rate:

```typescript
function updateInitialClimb(
  aircraft: AircraftState,
  profile: AircraftPerformanceProfile,
  dt: number
): AircraftState {
  // Maintain climb speed (typically V2 + 10-20 kt)
  const climbSpeed = knots(profile.takeoff.v2Speed + 15);
  
  // Climb at initial climb rate
  const { newAltitude, verticalSpeed } = updateVerticalSpeed(
    aircraft.altitude,
    altitudeMSL(Number.MAX_SAFE_INTEGER), // Climb until cleared by ATC
    profile,
    'INITIAL_CLIMB',
    dt
  );
  
  // Continue along runway heading initially, then follow SID
  const newPos = updateHorizontalPosition(
    aircraft.position,
    climbSpeed,
    aircraft.heading,
    dt
  );
  
  return {
    ...aircraft,
    position: newPos,
    altitude: newAltitude,
    verticalSpeed,
    speed: climbSpeed,
  };
}
```

---

## 8. Landing Procedure

### 8.1 Landing Phases

```
FINAL_APPROACH → TOUCHDOWN → LANDING_ROLL → EXIT_RUNWAY → TAXI_IN
(glide path)     (contact)   (decelerate)   (exit taxiway) (to gate)
```

### 8.2 Final Approach (Glide Path Tracking)

```typescript
function updateFinalApproach(
  aircraft: AircraftState,
  runway: RunwayData,
  profile: AircraftPerformanceProfile,
  dt: number
): AircraftState {
  // Calculate glide path: 3° typical descent angle
  const glidePathAngle = degrees(profile.approach.glidePathAngle);
  
  // Desired vertical speed for 3° glide path
  // tan(3°) = rise/run → at 100 kt ground speed, ~600 fpm descent
  const groundSpeedMPS = knotsToMPS(aircraft.speed);
  const desiredVerticalSpeedMPS = groundSpeedMPS * Math.tan(degreesToRadians(glidePathAngle));
  const desiredVerticalSpeedFPM = mpsToFPM(desiredVerticalSpeedMPS);
  
  // Adjust altitude to stay on glide path
  const targetAltitude = calculateGlidePathAltitude(aircraft.position, runway.threshold);
  const { newAltitude } = updateVerticalSpeed(
    aircraft.altitude,
    targetAltitude,
    profile,
    'FINAL_APPROACH',
    dt
  );
  
  // Maintain alignment with runway centerline
  const alignedHeading = alignToRunwayCenterline(aircraft.position, runway);
  const newHeading = updateHeadingDuringTurn(
    aircraft.heading,
    alignedHeading,
    aircraft.speed,
    profile,
    dt
  );
  
  // Move forward
  const newPos = updateHorizontalPosition(
    aircraft.position,
    aircraft.speed,
    newHeading,
    dt
  );
  
  // Check for touchdown
  const altitudeAGL = mslToAgl(newAltitude, runway.elevation);
  if (altitudeAGL <= altitudeAGL(0) && isOverRunway(newPos, runway)) {
    return {
      ...aircraft,
      position: newPos,
      altitude: newAltitude,
      heading: newHeading,
      phase: 'TOUCHDOWN',
    };
  }
  
  return {
    ...aircraft,
    position: newPos,
    altitude: newAltitude,
    heading: newHeading,
  };
}

function calculateGlidePathAltitude(position: WorldPosition, threshold: WorldPosition): AltitudeFeetMSL {
  const distanceToThreshold = calculateDistance(position, threshold);
  const glideSlope = Math.tan(degreesToRadians(degrees(3)));
  const descentNeeded = distanceToThreshold * glideSlope; // Meters
  
  return mslToAgl(altitudeMSL(threshold.elevation), 0); // Simplified
}
```

### 8.3 Touchdown Detection

```typescript
function checkTouchdown(
  aircraft: AircraftState,
  runway: RunwayData
): boolean {
  const altitudeAGL = mslToAgl(aircraft.altitude, runway.elevation);
  
  // Must be very close to ground
  if (altitudeAGL > altitudeAGL(50)) return false;
  
  // Must be over runway surface
  if (!isOverRunway(aircraft.position, runway)) return false;
  
  // Must have negative or near-zero vertical speed (not climbing)
  if (aircraft.verticalSpeed > verticalSpeedFPM(100)) return false;
  
  return true;
}

function isOverRunway(position: WorldPosition, runway: RunwayData): boolean {
  // Check if position is within runway boundaries
  // Runway defined by threshold coordinate, length, width, heading
  const alongRunway = projectOntoRunwayAxis(position, runway);
  const crossTrack = calculateCrossTrackDistance(position, runway);
  
  return (
    alongRunway >= 0 && 
    alongRunway <= runway.length && 
    Math.abs(crossTrack) <= runway.width / 2
  );
}
```

### 8.4 Landing Roll (Deceleration)

```typescript
function updateLandingRoll(
  aircraft: AircraftState,
  runway: RunwayData,
  profile: AircraftPerformanceProfile,
  dt: number
): AircraftState {
  // Decelerate using spoilers/reverse thrust
  const decelRate = metersPerSecond(4.0); // Aggressive deceleration
  
  let newSpeed = updateSpeed(
    aircraft.speed,
    knots(0), // Target: stop
    profile,
    'LANDING_ROLL',
    dt
  );
  
  // Apply deceleration limit
  const maxDecel = decelRate * dt;
  const speedDiffMPS = knotsToMPS(newSpeed) - knotsToMPS(aircraft.speed);
  if (Math.abs(speedDiffMPS) > maxDecel) {
    newSpeed = mpsToKnots(knotsToMPS(aircraft.speed) - Math.sign(speedDiffMPS) * maxDecel);
  }
  
  // Move along runway
  const newPos = updateHorizontalPosition(
    aircraft.position,
    newSpeed,
    getRunwayHeading(runway),
    dt
  );
  
  // Check if exited runway via exit taxiway
  if (hasExitedRunway(newPos, runway)) {
    return {
      ...aircraft,
      position: newPos,
      speed: newSpeed,
      phase: 'TAXI_IN',
    };
  }
  
  // Check if stopped
  if (newSpeed <= knots(5)) {
    return {
      ...aircraft,
      position: newPos,
      speed: knots(0),
      phase: 'TAXI_IN', // Or wait for taxi clearance
    };
  }
  
  return {
    ...aircraft,
    position: newPos,
    speed: newSpeed,
  };
}
```

---

## 9. Go-Around Procedure

### 9.1 Go-Around Sequence

```
FINAL_APPROACH → GO_AROUND_COMMAND → CLIMB_OUT → HOLDING_or_REAPPROACH
(normal app)     (player/pilot)      (full power)   (new clearance)
```

### 9.2 Implementation

```typescript
function executeGoAround(
  aircraft: AircraftState,
  profile: AircraftPerformanceProfile,
  dt: number
): AircraftState {
  // Transition to go-around phase
  if (aircraft.phase !== 'GO_AROUND') {
    return {
      ...aircraft,
      phase: 'GO_AROUND',
      // Immediately apply full power (simulate by increasing target speed)
      targetSpeed: knots(profile.climb.normalClimbSpeed),
    };
  }
  
  // Climb at go-around rate (similar to initial climb but more aggressive)
  const goAroundRate = profile.climb.initialRate * 1.2; // 20% higher than normal
  
  const { newAltitude, verticalSpeed } = updateVerticalSpeed(
    aircraft.altitude,
    altitudeMSL(Number.MAX_SAFE_INTEGER), // Climb until instructed
    profile,
    'GO_AROUND',
    dt
  );
  
  // Accelerate to climb speed
  const newSpeed = updateSpeed(
    aircraft.speed,
    knots(profile.climb.normalClimbSpeed),
    profile,
    'GO_AROUND',
    dt
  );
  
  // Continue on current heading initially (fly runway heading or assigned)
  const newPos = updateHorizontalPosition(
    aircraft.position,
    newSpeed,
    aircraft.heading,
    dt
  );
  
  return {
    ...aircraft,
    position: newPos,
    altitude: newAltitude,
    verticalSpeed,
    speed: newSpeed,
  };
}
```

### 9.3 Go-Around Triggers

Go-arounds can be triggered by:
1. **Player command:** Explicit "go around" instruction
2. **Unstable approach detection:** Too fast, wrong configuration, below glide path
3. **Runway occupancy:** Preceding aircraft still on runway
4. **Weather below minimums:** Visibility/runway condition issues

**Scoring note:** Safety-motivated go-arounds should NOT incur heavy penalties. Only unnecessary go-arounds reduce efficiency score.

---

## 10. Aircraft Type Variations

### 10.1 Performance Differences Summary

| Parameter | Regional Jet (E190) | Narrow-Body (A320) | Wide-Body (B777) |
|-----------|---------------------|-------------------|------------------|
| **Takeoff roll time** | 30 sec | 35 sec | 45 sec |
| **Rotation speed (Vr)** | 130 kt | 140 kt | 160 kt |
| **Approach speed (Vref)** | 120 kt | 135 kt | 145 kt |
| **Initial climb rate** | 2000 fpm | 1800 fpm | 1500 fpm |
| **Max bank angle** | 25° | 25° | 20° (passenger comfort) |
| **Turn radius at cruise** | 1.2 NM | 1.5 NM | 2.0 NM |
| **Taxi speed limit** | 25 kt | 25 kt | 20 kt (larger turning radius) |
| **Wake category** | LIGHT | MEDIUM | HEAVY |

### 10.2 Impact on Gameplay

These differences create strategic considerations:

| Factor | Strategic Implication |
|--------|----------------------|
| **Heavier = longer takeoff roll** | Need more runway space, plan departures earlier |
| **Slower climb rate** | More vertical separation needed behind heavies |
| **Larger turn radius** | Require more space for vectors, avoid tight turns |
| **Higher approach speed** | Need greater spacing behind heavy aircraft |
| **Wake turbulence** (future) | Additional separation requirements after heavy aircraft |

### 10.3 Future Enhancement: Wake Turbulence

```typescript
interface WakeTurbulenceRules {
  // Minutes of separation required behind different wake categories
  heavy_behind_super: number;  // e.g., 6 minutes
  medium_behind_heavy: number; // e.g., 4 minutes
  light_behind_medium: number; // e.g., 3 minutes
}

// Implementation deferred to Phase 7+ (full ATC experience)
```

---

## Appendix A: Flight Model Testing Strategy

### Unit Tests for Physics Functions

```typescript
describe('Takeoff roll', () => {
  it('accelerates realistically from standstill', () => {
    const aircraft = createTestAircraft({ speed: knots(0), phase: 'TAKEOFF_ROLL' });
    
    // Simulate 10 seconds of takeoff roll
    let state = aircraft;
    for (let i = 0; i < 600; i++) { // 600 ticks at 60 Hz = 10 sec
      state = updateTakeoffRoll(state, A320_PROFILE, FIXED_DT);
    }
    
    // Should reach Vr speed (~140 kt) within reasonable time
    expect(state.speed).toBeGreaterThanOrEqual(knots(130));
    expect(state.speed).toBeLessThanOrEqual(knots(160));
  });
});

describe('Turn dynamics', () => {
  it('achieves standard rate turn at appropriate speed', () => {
    const aircraft = createTestAircraft({ 
      speed: knots(200), 
      heading: degrees(0),
      targetHeading: degrees(90)
    });
    
    // Turn for 60 seconds should achieve ~180° turn (standard rate = 3°/sec)
    let state = aircraft;
    for (let i = 0; i < 3600; i++) {
      state = updateHeadingDuringTurn(state, state.targetHeading, state.speed, A320_PROFILE, FIXED_DT);
    }
    
    const totalTurn = Math.abs(normalizeHeading(state.heading - degrees(0)));
    expect(totalTurn).toBeCloseTo(180, 5); // Within 5% tolerance
  });
});
```

### Integration Tests for Complete Procedures

```typescript
describe('Complete departure cycle', () => {
  it('aircraft completes taxi → takeoff → climb successfully', () => {
    const engine = createSimulationEngine({ seed: 42 });
    
    // Spawn aircraft at gate
    engine.spawnAircraft({ type: 'A320', gate: 'GATE_5' });
    
    // Issue commands
    engine.executeCommand({ type: 'PUSHBACK', aircraftId: 'AC001', direction: 'LEFT' });
    engine.executeCommand({ type: 'TAXI_TO', aircraftId: 'AC001', destination: 'RWY34R_HOLDING' });
    engine.executeCommand({ type: 'CLEAR_TAKEOFF', aircraftId: 'AC001', runway: 'RWY34R' });
    
    // Run simulation for 5 minutes
    for (let i = 0; i < 18000; i++) {
      engine.update(FIXED_DT);
    }
    
    // Verify aircraft exited airspace
    const aircraft = engine.getAircraft('AC001');
    expect(aircraft.phase).toBe('EXITED_AIRSPACE');
  });
});
```

---

## Appendix B: Parameter Tuning Guidelines

### Calibration Process

1. **Start with real-world reference values** (from RESEARCH.md)
2. **Implement conservative defaults** (slower acceleration, gentler turns)
3. **Playtest and observe** — does motion feel natural?
4. **Adjust based on feedback** — too sluggish? Too twitchy?
5. **Document final values** with rationale

### Acceptance Criteria for Flight Model

✅ Aircraft reaches expected speeds within reasonable time  
✅ Turns feel smooth and predictable (not snappy or floaty)  
✅ Climb/descent rates match aircraft class expectations  
✅ Ground operations feel constrained appropriately (slow taxi, careful turns)  
✅ No obviously unrealistic behaviors (instant stops, impossible accelerations)

---

**Document Status:** ✅ Draft Complete - Ready for Implementation Validation  
**Next Action:** Implement flight model in Phase 2, validate through playtesting and automated tests