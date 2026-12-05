# Preliminary Research: Air Traffic Control Simulation Game

**Date:** 2026-12-05  
**Status:** Phase 0 - Requirements Definition  
**Author:** Development Team

---

## Table of Contents

1. [Air Traffic Control Operations](#1-air-traffic-control-operations)
2. [Aircraft Motion & Performance](#2-aircraft-motion--performance)
3. [Game Design Patterns](#3-game-design-patterns)
4. [Technology Stack Research](#4-technology-stack-research)

---

## 1. Air Traffic Control Operations

### 1.1 Japanese ATC Structure

Based on research from [Japanese Wikipedia - 航空交通管制](https://ja.wikipedia.org/wiki/航空交通管制), Japan's air traffic control system is organized into several levels:

**Control Facilities:**
- **航空交通管理センター (ATM Center)**: Overall airspace management
- **管制区管制所 (CONTROL)**: En-route control, radar and non-radar
- **ターミナル管制所 (APPROACH/DEPARTURE/RADAR)**: Terminal radar control, approach/departure management
- **飛行場管制所 (TOWER/GROUND/DELIVERY)**: Airport control tower operations
- **着陸誘導管制所 (GCA)**: Precision approach landing guidance

### 1.2 Control Positions and Responsibilities

#### DELIVERY (クリアランス・デリバリー)
- Issues IFR flight plan clearances
- Designates departure runway, SID, initial climb altitude
- Transfers control to GROUND after clearance delivery
- **Radio Example:** "Japan Air 120, cleared to Tokyo via Asuka 2 departure, Shuttle transition, flight planned route, maintain FL170, expect FL250, squawk 1767"

#### GROUND (グラウンド/地上管制席)
- Manages taxi routes from gate to runway holding point
- Issues pushback clearances
- Provides taxiway routing instructions
- Coordinates with TOWER for runway crossings
- **Radio Example:** "Japan Air 501, Push back approved. Taxi to Runway 34R via W-4, A, H"

#### TOWER (飛行場管制席/ローカル・コントロール)
- Issues takeoff and landing clearances
- Manages runway occupancy and sequencing
- Controls aircraft in the traffic pattern and runway area
- Coordinates with DEPARTURE and APPROACH for handoffs
- **Radio Example:** "Japan Air 501, wind 010 at 5. Runway 34R. Cleared for takeoff. Arrival traffic 4-mile on final"

#### DEPARTURE (ディパーチャー/出域管制席)
- Radar identification and control after takeoff
- Sequencing departing aircraft into en-route structure
- Issues climb and route clearance instructions
- Transfers to AREA CONTROL when leaving terminal airspace

#### APPROACH (アプローチ/入域管制席)
- Radar control for arriving aircraft
- Establishes landing sequence
- Issues descent, speed control, and approach clearances
- Hands off to TOWER for final approach and landing

### 1.3 Typical Control Flow (Haneda → Itami Example)

From the Japanese Wikipedia article:

1. Aircraft files flight plan with callsign, type, route, altitude
2. **5 minutes before movement**: Contact DELIVERY for clearance
3. DELIVERY coordinates with CONTROL for IFR approval
4. DELIVERY issues clearance, transfers to GROUND
5. GROUND provides taxi routing to runway holding point
6. Aircraft contacts TOWER, receives takeoff clearance
7. After takeoff, contacts DEPARTURE for radar control
8. DEPARTURE transfers to CONTROL (en-route)
9. CONTROL coordinates with destination APPROACH
10. APPROACH sequences aircraft, issues approach clearance
11. APPROACH hands off to TOWER for landing
12. TOWER issues landing clearance when runway clear
13. After landing, contacts GROUND for taxi to gate

### 1.4 IFR Departure Clearance Components

Standard IFR clearance includes:
- **Clearance limit**: Destination airport or fix
- **Route**: Assigned airways, SIDs, transitions
- **Altitude**: Initial assigned altitude, expected further clearance
- **Departure procedure**: SID name and transition
- **Transponder code**: Squawk assignment
- **Remarks**: Additional instructions

### 1.5 Separation Standards

From [FAA Radar Separation](https://www.faa.gov/air_traffic/publications/ATpubs/ATC/atc0505.html) and VATSIM standards:

**Radar Separation Minima:**
- **Class B airspace**: 3 NM lateral, 1000 ft vertical (IFR-IFR)
- **Class C airspace**: 3 NM lateral, 1000 ft vertical (IFR-IFR)
- **Terminal area**: 1.5-3 NM depending on configuration
- **Wake turbulence**: Additional separation behind heavy aircraft

**Vertical Separation:**
- Below FL290: 1000 ft
- Above FL290: 2000 ft (RVSM airspace)

### 1.6 Runway Operations

**Runway Occupancy Time (ROT):**
From [ICAO Capacity Assessment](https://icao.int/sites/default/files/APAC/Meetings/2025/2025%20Capacity%20Assessment%20WS/Day%202/SP-09-How-Can-Runway-Occupancy-Time-Be-Reduced-FAA.pdf):
- **ARRAT (Arrival ROT)**: Time from above threshold to runway vacated
- **DEPOT (Departure ROT)**: Time from entering runway to passing departure threshold
- Typical landing ROT: 40-60 seconds (including exit taxiway)
- Typical departure ROT: 30-50 seconds

**Sequencing:**
- Landing spacing: 2.5-4 minutes depending on wake category
- Departure interval: 60-90 seconds for single runway
- Mixed operations require careful coordination

### 1.7 SID/STAR Procedures

From [Flightradar24 - SID/STAR Explainer](https://www.flightradar24.com/blog/aviation-explainer-series/sid-star-explainer/):

**SID (Standard Instrument Departure):**
- Published route from airport to en-route structure
- Ensures obstacle clearance
- Reduces controller workload
- Includes transitions for different destinations

**STAR (Standard Terminal Arrival Route):**
- Published route from en-route to initial approach fix
- Streamlines arrival traffic management
- Includes altitude and speed constraints

### 1.8 Aviation Radio Phraseology

Standard ICAO phraseology for key operations:

**Takeoff Clearance:**
- "Callsign, wind XXX at XX knots, Runway XXX, cleared for takeoff"

**Landing Clearance:**
- "Callsign, wind XXX at XX knots, Runway XXX, cleared to land"

**Taxi Clearance:**
- "Callsign, taxi to holding point Runway XXX via [taxiways]"

**Pushback Clearance:**
- "Callsign, pushback approved, [direction]"

**Go-around:**
- "Callsign, go around, I say again go around"

---

## 2. Aircraft Motion & Performance

### 2.1 Ground Operations Speeds

From [FAA Pilot Handbook](https://www.facebook.com/goldstandardaviation.miami/posts/ever-wonder-if-you-are-taxiing-too-fast-the-faa-airplane-flying-handbook-says-ta/1467679936673729/) and [Aircraft Taxiing Guide](https://an.aero/aircraft-taxiing-techniques-and-procedures/):

**Taxi Speeds:**
- **Normal taxi**: 15-25 knots ground speed
- **Turns**: Maximum 15 knots (reduced for safety)
- **Approaching gate/parking**: Maximum 10 knots
- **Linear taxiway**: Up to 25-30 knots on large airports

**Pushback Speed:**
- **Typical**: 3-5 knots
- Very slow, controlled movement
- Requires tug operator coordination

### 2.2 Takeoff Performance

From [A320 V-Speeds Explained](https://v1prep.com/a320-v-speeds-explained.html) and [FlyAwaySimulation - A320 Speeds](https://flyawaysimulation.com/ask/answers/airbus-a320-take-off-speeds-v1-vr-v2/):

**A320 Typical V-Speeds:**
- **V1 (Decision speed)**: 125-150 knots IAS
- **VR (Rotation speed)**: 130-155 knots IAS  
- **V2 (Takeoff safety speed)**: 135-160 knots IAS

**Rotation Technique:**
- Pitch up at approximately 3°/second
- Target attitude: 15° pitch (12.5° with engine out)
- Excessive rotation causes tail strike
- Insufficient rate delays liftoff

**Takeoff Roll:**
- Typical distance: 1,500-3,000 meters depending on weight
- Time from brake release to rotation: 30-45 seconds
- Acceleration: ~3-5 m/s² (typical for narrow-body)

### 2.3 Climb Performance

From [Simple Flying - A380 Climb Rate](https://simpleflying.com/airbus-a380-slow-climb/) and Eurocontrol data:

**Typical Climb Rates by Aircraft:**

| Aircraft | Initial Climb (to 5,000 ft) | Mid Climb (to FL150) | High Climb |
|----------|---------------------------|---------------------|------------|
| A380 | 1,500 fpm @ 190 kts | 2,500 fpm @ 320 kts | 1,300 fpm |
| B787-9 | 1,800-2,000 fpm | 2,500 fpm | 1,500 fpm |
| A320/B737 | 1,500-2,000 fpm | 2,000-2,500 fpm | 1,000-1,500 fpm |

**General Rules:**
- Initial climb: Higher drag configuration, lower speed
- Acceleration after gear up and flap retraction
- Climb gradient: ~2.4% minimum for twin-engine (CS 25.121)
- Speed schedule varies by phase

### 2.4 Descent Performance

**Typical Descent Rates:**

| Phase | Rate | Notes |
|-------|------|-------|
| Initial descent from cruise | 1,000-1,500 fpm | High altitude, low air density |
| Mid descent (to FL100) | 2,000-3,000 fpm | More efficient |
| Approach descent | 1,000-1,500 fpm | Stabilized approach |
| Emergency descent | Up to 6,000+ fpm | Not typical for ATC sim |

**Descent Planning:**
- Start descent ~30 minutes before landing (wide-body)
- Top of descent (T/D) calculation critical
- Idle thrust typically used
- Speed brake may be required

### 2.5 Approach Speeds

From [SKYbrary - Approach Speed Categorisation](https://skybrary.aero/articles/approach-speed-categorisation):

**Aircraft Approach Categories:**

| Category | Threshold Speed (VAT) | Initial Approach | Final Approach |
|----------|---------------------|------------------|----------------|
| A | < 91 kts | 90-150 kts | 70-100 kts |
| B | 91-120 kts | 100-160 kts | 80-120 kts |
| C | 121-140 kts | 110-170 kts | 90-140 kts |
| D | 141-165 kts | 120-180 kts | 100-160 kts |

**Typical Final Approach Speeds:**
- **Small aircraft (Cessna)**: 60-80 kts
- **Regional jet (E190)**: 110-130 kts
- **Narrow-body (A320/B737)**: 130-160 kts
- **Wide-body (B777/A350)**: 140-170 kts

**Boeing Recommendation:**
From [Simple Flying - B777 Approach](https://simpleflying.com/why-97-of-boeing-777-pilots-continue-an-unstable-approach-instead-of-going-around):
- B777 variants: 139-150 knots final approach
- Stabilized approach criteria at 500 ft AGL

### 2.6 Turn Performance

From [Wannamaker - Physics of Turns](https://wannamaker.org/aviation/turns/):

**Coordinated Turn Formulas:**

1. **Turn Radius**: R = V² / (g × tan(φ))
   - V = true airspeed
   - g = gravitational acceleration (9.81 m/s²)
   - φ = bank angle

2. **Rate of Turn**: ω = g × tan(φ) / V

3. **Standard Rate Turn**: 3°/second (complete 360° in 2 minutes)

**Example Calculations:**
- At 100 kts, standard rate turn radius ≈ 3,223 ft (0.5 NM)
- At 180 kts, 1 NM turn radius requires ~15° bank
- At 120 kts, 30° bank gives radius ≈ 2,208 ft

**Practical Limits:**
- Maximum bank angle: Typically 25-30° for passenger comfort
- Turbulence penetration: Reduced bank (10-15°)
- Low-speed turns: Higher bank required, but stall margin limits

### 2.7 Glide Path

**Standard ILS Glide Slope:**
- **Angle**: 3° typical (range: 2.5°-3.5°)
- **Vertical distance**: ~318 ft per NM horizontal
- **Decision altitude**: 200 ft AGL (Category I)

**Visual Approach:**
- Similar 3° angle preferred
- Steeper angles (3.5°-4°) sometimes used for noise abatement
- Stabilized approach criteria apply

### 2.8 Aircraft Type Performance Comparison

**Narrow-body (A320/B737 class):**
- Takeoff roll: 1,800-2,400 m
- Initial climb speed: 250 kts
- Service ceiling: FL390-FL410
- Turn radius at 250 kts, 25° bank: ~1.2 NM

**Wide-body (B777/B787 class):**
- Takeoff roll: 2,400-3,300 m
- Initial climb speed: 250-280 kts
- Service ceiling: FL400-FL430
- Turn radius at 280 kts, 25° bank: ~1.5 NM

**Regional jet (E190/DHC-8):**
- Takeoff roll: 1,500-2,000 m
- Initial climb speed: 200-220 kts
- Service ceiling: FL350-FL370
- Slower acceleration, lower climb rate

---

## 3. Game Design Patterns

### 3.1 ATC Game Operation Methods

**Key Interaction Patterns:**
1. **Selection-based**: Click aircraft to select, then issue commands
2. **List-driven**: Flight strip interface with status indicators
3. **Radio-centric**: Voice or text-based communication simulation
4. **Timeline view**: Scheduled vs actual progress tracking

**Information Hierarchy:**
- **Primary**: Aircraft position, altitude, speed, heading
- **Secondary**: Flight number, type, status, requests
- **Tertiary**: Fuel, delay, passenger count (optional)

### 3.2 Difficulty Design Principles

From game design research:

**Avoid:**
- Artificially increasing aircraft speed
- Reducing player reaction time unrealistically
- Random failures without warning

**Better approaches:**
- Increase traffic density
- Add weather complications
- Introduce equipment failures
- Reduce automation assistance
- Add time pressure through schedules

### 3.3 Safety vs Efficiency Balance

**Scoring considerations:**
- **Safety first**: Collisions, separation violations = major penalties
- **Efficiency secondary**: Delays, fuel burn, route deviations = minor penalties
- **Appropriate caution**: Go-arounds for safety should not be heavily penalized
- **Unnecessary caution**: Excessive holds/detours = efficiency penalty

### 3.4 Tutorial Design

**Progressive learning approach:**
1. Single aircraft, single task (e.g., taxi to gate)
2. Add complexity gradually (add second aircraft)
3. Introduce time pressure
4. Combine multiple skills

**Avoid:**
- Information overload in first mission
- Punishing failures too harshly early on
- Requiring external knowledge (real ATC procedures)

---

## 4. Technology Stack Research

### 4.1 Rendering Technology Comparison

From [JS Game Rendering Benchmark](https://github.com/dynamis/js-game-rendering-benchmark):

**Performance Rankings (sprite-based test):**
1. **Babylon.js**: ~56 FPS (best overall for 2D sprites)
2. **PixiJS**: ~47 FPS (good performance, rendering-focused)
3. **Three.js**: Moderate performance (3D engine used for 2D)
4. **Canvas API**: Baseline (simple but limited)

**For this project:**
- **MVP Phase**: Canvas 2D is sufficient for 30-50 aircraft
- **Future 3D**: Three.js provides best ecosystem and flexibility
- **Consideration**: PixiJS offers better 2D performance but adds dependency

### 4.2 State Management Comparison

From [Zustand vs Redux comparison](https://tiennguyen.dev/zustand-vs-redux/) and [React Three Fiber Game State](https://overworldengine.com/en/react-three-fiber-game-state-management):

**Zustand:**
- ✅ Minimal bundle size (~0.5 KB gzipped)
- ✅ Simple API, no boilerplate
- ✅ Works outside React (good for simulation engine)
- ✅ Good TypeScript support
- ❌ Less structured for large teams

**Redux Toolkit:**
- ✅ Opinionated structure, good for teams
- ✅ DevTools with time-travel debugging
- ✅ RTK Query for server state
- ❌ Larger bundle (~17 KB with react-redux)
- ❌ More boilerplate

**Recommendation for this project:**
- **Simulation state**: Proprietary event-driven system (not React-managed)
- **UI state**: Zustand for simplicity and React-independence
- **Rationale**: Simulation must run headless, React is just one consumer

### 4.3 Fixed Timestep Game Loop

From [Fixed Timestep Game Loops](https://simplified.media/guides/fixed-timestep-loops) and [Playgama Guide](https://playgama.com/blog/business-faqs/how-to-implement-a-fixed-timestep-game-loop-with-delta-time/):

**Implementation Pattern:**
```javascript
const FIXED_DT = 1/60; // 60 Hz simulation
let accumulator = 0;
let lastTime = performance.now();

function gameLoop(currentTime) {
  const frameTime = Math.min((currentTime - lastTime) / 1000, 0.25);
  lastTime = currentTime;
  accumulator += frameTime;
  
  while (accumulator >= FIXED_DT) {
    simulation.update(FIXED_DT);
    accumulator -= FIXED_DT;
  }
  
  const alpha = accumulator / FIXED_DT;
  renderer.render(alpha); // Interpolate for smooth visuals
  
  requestAnimationFrame(gameLoop);
}
```

**Key Benefits:**
- Deterministic simulation regardless of frame rate
- Replay capability with same seed
- Physics stability across different hardware
- Rendering interpolation for smoothness

### 4.4 Web Speech API Limitations

From [Web Speech API in 2026](https://712tools.com/blog/text-to-speech-and-speech-to-text-in-the-browser):

**SpeechSynthesis (TTS):**
- ✅ Universally supported, works offline
- ✅ 100+ voices depending on OS/browser
- ❌ Quality varies wildly by platform:
  - macOS Safari: ~140 high-quality neural voices
  - Windows Chrome/Edge: 60-80 voices (neural on Win11)
  - Linux Chrome: 20-30 robotic voices (espeak)
- ❌ No control over pronunciation specifics
- ❌ Cannot guarantee consistent quality

**Recommendation:**
- Use Web Speech API for MVP (free, no setup)
- Provide text-only fallback for critical information
- Future: Pre-generated audio for key phrases

### 4.5 Deterministic Random Number Generation

From [Seeded PRNG Research](https://stackoverflow.com/questions/521295/seeding-the-random-number-generator-in-javascript):

**Requirements:**
- Same seed → same sequence across runs
- Must work identically in Node.js and browser
- No dependency on `Math.random()`

**Options:**
1. **Custom implementation**: Mulberry32, xoshiro, PCG
2. **Library**: `seedrandom`, `jsrand`
3. **Recommendation**: Implement simple seeded PRNG (e.g., Mulberry32) for zero dependencies

### 4.6 Storage Solutions

From [Game Save Best Practices](https://bugnet.io/blog/game-save-best-practices-web) and [IndexedDB vs localStorage](https://playgama.com/blog/business-faqs/when-should-a-browser-game-use-indexeddb-instead-of-localsto/):

**localStorage:**
- ✅ Simple synchronous API
- ✅ Good for small saves (< 1 MB)
- ✅ Persists across sessions
- ❌ Blocks main thread on large writes
- ❌ 5-10 MB limit per origin

**IndexedDB:**
- ✅ Async, non-blocking
- ✅ Large storage (50+ MB typical)
- ✅ Structured data with indexes
- ❌ More complex API
- ❌ Overkill for simple saves

**Recommendation:**
- **MVP**: localStorage for game state, settings, replays
- **Future**: IndexedDB if save data grows beyond 1 MB
- **Version strategy**: Include schema version for migration

### 4.7 Build Tools & Deployment

From [Vite Static Deploy Guide](https://vite.dev/guide/static-deploy):

**Vite Configuration for GitHub Pages:**
```javascript
// vite.config.js
export default {
  base: '/<repo-name>/', // Set correctly for GitHub Pages
  build: {
    outDir: 'dist',
    assetsInlineLimit: 4096
  }
}
```

**GitHub Actions Workflow:**
- Build on push to main
- Deploy to GitHub Pages using `actions/deploy-pages`
- Separate dev and production builds

---

## Sources & References

### Air Traffic Control
- [Japanese Wikipedia - 航空交通管制](https://ja.wikipedia.org/wiki/航空交通管制)
- [FAA Radar Separation Standards](https://www.faa.gov/air_traffic/publications/ATpubs/ATC/atc0505.html)
- [ICAO Runway Occupancy Time Paper](https://icao.int/sites/default/files/APAC/Meetings/2025/2025%20Capacity%20Assessment%20WS/Day%202/SP-09-How-Can-Runway-Occupancy-Time-Be-Reduced-FAA.pdf)
- [Flightradar24 - SID/STAR Explainer](https://www.flightradar24.com/blog/aviation-explainer-series/sid-star-explainer/)

### Aircraft Performance
- [Simple Flying - A380 Climb Rate](https://simpleflying.com/airbus-a380-slow-climb/)
- [V1Prep - A320 V-Speeds](https://v1prep.com/a320-v-speeds-explained.html)
- [FlyAwaySimulation - A320 Takeoff Speeds](https://flyawaysimulation.com/ask/answers/airbus-a320-take-off-speeds-v1-vr-v2/)
- [SKYbrary - Approach Speed Categorisation](https://skybrary.aero/articles/approach-speed-categorisation)
- [Wannamaker - Physics of Turns](https://wannamaker.org/aviation/turns/)

### Technology
- [JS Game Rendering Benchmark](https://github.com/dynamis/js-game-rendering-benchmark)
- [Zustand vs Redux Comparison](https://tiennguyen.dev/zustand-vs-redux/)
- [Fixed Timestep Game Loops](https://simplified.media/guides/fixed-timestep-loops)
- [Web Speech API Guide](https://712tools.com/blog/text-to-speech-and-speech-to-text-in-the-browser)
- [Vite Static Deploy](https://vite.dev/guide/static-deploy)

---

**Document Status:** ✅ Complete - Ready for review  
**Next Steps:** Use this research to inform REQUIREMENTS.md, TECH_STACK.md, and ARCHITECTURE.md decisions.