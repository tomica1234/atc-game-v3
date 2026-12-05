# Airport Data Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Airport Data Model](#1-airport-data-model)
2. [Fictional Airport Design (MVP)](#2-fictional-airport-design-mvp)
3. [Taxiway Graph Structure](#3-taxiway-graph-structure)
4. [Runway Configuration](#4-runway-configuration)
5. [Gate/Parking Spot Management](#5-gateparking-spot-management)
6. [Data Validation & Schema](#6-data-validation--schema)
7. [Future Real Airport Integration](#7-future-real-airport-integration)

---

## 1. Airport Data Model

### 1.1 Complete Airport Schema

```typescript
interface AirportData {
  // Identity
  icaoCode: string;           // e.g., "RJOO" for Itami, "FAKE" for fictional
  iataCode: string;           // e.g., "ITM" for Itami
  name: string;               // Display name
  nameJa?: string;            // Japanese name (for UI)
  
  // Geographic reference
  latitude: number;           // Decimal degrees
  longitude: number;
  elevationFT: number;        // Airport elevation in feet MSL
  
  // Reference point for coordinate system
  referencePoint: WorldPosition; // Origin (0,0) in world coordinates
  
  // Magnetic variation (for heading conversions)
  magneticVariation: number;  // Degrees (east positive, west negative)
  
  // Runways
  runways: RunwayData[];
  
  // Taxiway network
  taxiways: TaxiwayData[];
  taxiwayIntersections: TaxiwayIntersection[];
  
  // Gates/parking spots
  gates: GateData[];
  
  // Approach/departure procedures (future)
  sids?: SIDData[];           // Standard Instrument Departures
  stars?: STARData[];         // Standard Terminal Arrival Routes
  
  // Control frequencies
  frequencies: {
    delivery?: FrequencyInfo;
    ground: FrequencyInfo;
    tower: FrequencyInfo;
    departure?: FrequencyInfo;
    approach?: FrequencyInfo;
  };
  
  // Operational rules
  runwayOperations: RunwayOperationPattern[];
  noiseAbatementProcedures?: string[];
  
  // Visual assets (for rendering)
  visualAssets: {
    airportMapImage?: string;     // Background image path
    runwayMarkings?: string;      // Overlay texture
    buildingOutlines?: BuildingOutline[]; // For 3D future
  };
}

interface RunwayData {
  id: RunwayId;                // Unique identifier within airport
  designation: string;         // e.g., "34R", "09"
  physicalHeadingTrue: HeadingDegrees; // True heading (internal use)
  magneticHeading: HeadingDegrees;     // For display/runway number calculation
  
  lengthMeters: number;
  widthMeters: number;
  
  thresholdPosition: WorldPosition;    // Runway start (for landing)
  departureEndPosition: WorldPosition; // Runway end (for takeoff)
  
  centerlinePath: WorldPosition[];     // Polyline defining runway centerline
  
  // Exit taxiways
  exitTaxiways: {
    position: WorldPosition;
    angle: number;              // Degrees off centerline
    name: string;               // e.g., "A", "B1"
  }[];
  
  // Holding positions
  holdingPositions: {
    position: WorldPosition;
    runwayId: RunwayId;
    side: 'LEFT' | 'RIGHT';
    name: string;
  }[];
  
  // ILS frequency (for approach)
  ilsFrequency?: number;       // MHz
  glidePathAngle: number;      // Degrees (typically 3°)
}

interface TaxiwayData {
  id: string;                  // Unique identifier
  name: string;                // e.g., "A", "B", "H1"
  path: WorldPosition[];       // Centerline polyline
  widthMeters: number;
  
  // Restrictions
  maxWingspan?: number;        // Maximum aircraft wingspan (meters)
  maxAircraftType?: AircraftCategory[]; // Weight class restrictions
  
  // Directionality
  oneWay?: boolean;            // If true, only travel in path direction allowed
  bidirectional: boolean;      // Can travel both directions?
  
  // Connection points
  connectsTo: string[];        // IDs of adjacent taxiways
}

interface GateData {
  id: GateId;
  number: string;              // Display number (e.g., "12", "A5")
  position: WorldPosition;
  heading: HeadingDegrees;     // Aircraft nose direction when parked
  
  // Terminal assignment
  terminal: string;            // e.g., "T1", "T2"
  
  // Connectivity
  connectingTaxiway: string;   // Taxiway ID that connects to this gate
  pushbackDirection: 'LEFT' | 'RIGHT'; // Default pushback direction
  
  // Constraints
  maxWingspan?: number;
  maxAircraftType?: AircraftCategory[];
}
```

### 1.2 Coordinate System for Airport Data

All airport geometry uses the **world coordinate system** defined in COORDINATE_SYSTEM.md:
- Units: Meters
- Origin: Airport reference point (typically geometric center or runway threshold)
- X-axis: East, Y-axis: North
- No screen pixels or rendering coordinates stored here

---

## 2. Fictional Airport Design (MVP)

### 2.1 "Sakura International Airport" Concept

For MVP, we design a **fictional single-runway airport** optimized for learning and testing:

| Feature | Specification | Rationale |
|---------|---------------|-----------|
| **Runways** | 1 (Runway 34/16) | Simplest case, teaches basic sequencing |
| **Gates** | 6 gates | Enough for concurrent operations without overwhelming |
| **Taxiways** | 5 parallel + 3 connectors | Realistic complexity without excessive routing options |
| **Terminal layout** | Linear terminal perpendicular to runway | Intuitive gate-to-runway flow |
| **Reference elevation** | 100 ft MSL | Non-zero to test altitude conversions |
| **Magnetic variation** | -5.2° | Realistic value for Japan region |

### 2.2 Layout Diagram (Top-Down View)

```
North ↑
      │
      │         ┌─────────────────────────────┐
      │         │      Sakura Intl (FAKE)     │
      │         │                             │
      │   Gate 1│──┐                         │
      │   Gate 2│──┤                         │
      │   Gate 3│──┼── Terminal Building     │
      │   Gate 4│──┤                         │
      │   Gate 5│──┘                         │
      │   Gate 6│                            │
      │         │                             │
      │         └──────────────┬──────────────┘
      │                        │ Taxiway A (parallel to runway)
      │                        │
      │    ════════════════════╪════════════════════  Runway 34/16
      │         Threshold      │      Departure End
      │         (Landing)      │      (Takeoff)
      │                        │
      │         Taxiway B ─────┼───── (connector to runway)
      │         Taxiway C ─────┼───── (connector to runway)
      │                        │
      │         Taxiway D ─────┘
      │         (cargo area access)
      │
      └────────────────────────────────────────────→ East
```

### 2.3 Specific Coordinates (Example)

```typescript
const SAKURA_AIRPORT: AirportData = {
  icaoCode: 'FAKE',
  iataCode: 'SKR',
  name: 'Sakura International Airport',
  nameJa: 'さくら国際空港',
  
  latitude: 35.0,
  longitude: 135.0,
  elevationFT: 100,
  
  referencePoint: { x: 0, y: 0 }, // Geometric center
  
  magneticVariation: -5.2,
  
  runways: [
    {
      id: 'RWY34',
      designation: '34',
      physicalHeadingTrue: degrees(345), // True heading
      magneticHeading: degrees(339.8),   // 345 - 5.2 = 339.8 ≈ 340° → Runway 34
      
      lengthMeters: 3000,
      widthMeters: 45,
      
      thresholdPosition: { x: -1500, y: 0 },    // South end (landing)
      departureEndPosition: { x: 1500, y: 0 },  // North end (takeoff)
      
      centerlinePath: [
        { x: -1500, y: 0 },
        { x: 1500, y: 0 },
      ],
      
      exitTaxiways: [
        { position: { x: -800, y: 0 }, angle: 90, name: 'A' },
        { position: { x: 0, y: 0 }, angle: 90, name: 'B' },
        { position: { x: 800, y: 0 }, angle: 90, name: 'C' },
      ],
      
      holdingPositions: [
        { position: { x: -1400, y: 30 }, runwayId: 'RWY34', side: 'RIGHT', name: 'A1' },
        { position: { x: -1400, y: -30 }, runwayId: 'RWY34', side: 'LEFT', name: 'A2' },
      ],
      
      ilsFrequency: 109.1,
      glidePathAngle: 3.0,
    },
  ],
  
  taxiways: [
    {
      id: 'TWY_A',
      name: 'A',
      path: [
        { x: -1200, y: 200 },  // Start near gates
        { x: 1200, y: 200 },   // Parallel to runway
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_B', 'TWY_C', 'TWY_D'],
    },
    {
      id: 'TWY_B',
      name: 'B',
      path: [
        { x: -800, y: 200 },   // Connect from A to runway
        { x: -800, y: 0 },     // Meet runway centerline
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_A', 'RWY34'],
    },
    // ... more taxiways (C, D)
  ],
  
  gates: [
    {
      id: 'GATE_1',
      number: '1',
      position: { x: -1000, y: 400 },
      heading: degrees(90), // Nose pointing east (toward runway)
      terminal: 'T1',
      connectingTaxiway: 'TWY_A',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_2',
      number: '2',
      position: { x: -800, y: 400 },
      heading: degrees(90),
      terminal: 'T1',
      connectingTaxiway: 'TWY_A',
      pushbackDirection: 'RIGHT',
    },
    // ... gates 3-6
  ],
  
  frequencies: {
    ground: { name: 'Sakura Ground', frequency: 121.7 },
    tower: { name: 'Sakura Tower', frequency: 118.3 },
  },
  
  runwayOperations: [
    {
      pattern: 'SINGLE_RUNWAY_VFR',
      activeRunway: 'RWY34',
      description: 'Single runway operations, visual weather',
    },
  ],
};
```

---

## 3. Taxiway Graph Structure

### 3.1 Graph Representation

Taxiways form a **directed graph** where:
- **Nodes** = Intersections, holding points, gate entrances
- **Edges** = Taxiway segments with directionality and restrictions

```typescript
interface TaxiwayGraph {
  nodes: Map<string, TaxiwayNode>;
  edges: TaxiwayEdge[];
  
  // Pathfinding interface
  findPath(from: string, to: string, constraints: AircraftConstraints): TaxiRoute | null;
}

interface TaxiwayNode {
  id: string;
  position: WorldPosition;
  type: 'INTERSECTION' | 'GATE_EXIT' | 'HOLDING_POINT' | 'RUNWAY_ENTRY';
  connectedEdges: string[]; // Edge IDs
}

interface TaxiwayEdge {
  id: string;
  fromNode: string;
  toNode: string;
  taxiwayName: string;
  lengthMeters: number;
  
  // Restrictions
  maxWingspan?: number;
  allowedAircraftTypes?: AircraftCategory[];
  oneWayDirection?: 'FORWARD' | 'BACKWARD';
}

interface AircraftConstraints {
  wingspan: number;
  category: AircraftCategory; // LIGHT, MEDIUM, HEAVY
  maxTurnRate?: number;       // For tight turns
}

interface TaxiRoute {
  nodes: string[];            // Sequence of node IDs
  edges: string[];            // Sequence of edge IDs
  totalDistanceMeters: number;
  estimatedTimeSeconds: number;
}
```

### 3.2 Pathfinding Algorithm

Use **A* algorithm** with heuristic based on Euclidean distance:

```typescript
function findPath(
  graph: TaxiwayGraph,
  startNodeId: string,
  endNodeId: string,
  constraints: AircraftConstraints
): TaxiRoute | null {
  const openSet = new MinPriorityQueue<string>();
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>();
  const fScore = new Map<string, number>();
  
  gScore.set(startNodeId, 0);
  fScore.set(startNodeId, heuristic(graph.nodes.get(startNodeId)!, graph.nodes.get(endNodeId)!));
  openSet.enqueue(startNodeId, fScore.get(startNodeId)!);
  
  while (!openSet.isEmpty()) {
    const current = openSet.dequeue()!;
    
    if (current === endNodeId) {
      return reconstructPath(cameFrom, current, graph);
    }
    
    for (const edge of graph.getEdgesFrom(current)) {
      // Check constraints (wingspan, aircraft type)
      if (!meetsConstraints(edge, constraints)) continue;
      
      const tentativeGScore = gScore.get(current)! + edge.lengthMeters;
      
      if (!gScore.has(edge.toNode) || tentativeGScore < gScore.get(edge.toNode)!) {
        cameFrom.set(edge.toNode, current);
        gScore.set(edge.toNode, tentativeGScore);
        fScore.set(edge.toNode, tentativeGScore + heuristic(graph.nodes.get(edge.toNode)!, graph.nodes.get(endNodeId)!));
        
        if (openSet.contains(edge.toNode)) {
          openSet.updatePriority(edge.toNode, fScore.get(edge.toNode)!);
        } else {
          openSet.enqueue(edge.toNode, fScore.get(edge.toNode)!);
        }
      }
    }
  }
  
  return null; // No path found
}

function heuristic(a: TaxiwayNode, b: TaxiwayNode): number {
  // Euclidean distance as admissible heuristic
  const dx = b.position.x - a.position.x;
  const dy = b.position.y - a.position.y;
  return Math.sqrt(dx * dx + dy * dy);
}
```

### 3.3 Congestion-Aware Routing (Future Enhancement)

For advanced gameplay, consider traffic density in path cost:

```typescript
function edgeCost(edge: TaxiwayEdge, currentTraffic: Map<string, number>): number {
  let cost = edge.lengthMeters;
  
  // Add penalty for congested edges
  const trafficCount = currentTraffic.get(edge.id) || 0;
  cost += trafficCount * CONGESTION_PENALTY_PER_AIRCRAFT;
  
  return cost;
}
```

This allows players to choose "shortest path" vs "least congested path" strategically.

---

## 4. Runway Configuration

### 4.1 Runway Occupancy Tracking

```typescript
interface RunwayOccupancyState {
  runwayId: RunwayId;
  isOccupied: boolean;
  occupyingAircraftId: AircraftId | null;
  
  // For sequencing
  landingSequence: AircraftId[];  // Ordered list of aircraft cleared to land
  departureQueue: AircraftId[];   // Aircraft waiting for takeoff
  
  // Timing predictions
  estimatedVacateTime?: number;   // When current occupant will exit
  nextAvailableTime?: number;     // When runway becomes free again
}
```

### 4.2 Runway Conflict Detection

```typescript
function checkRunwayConflict(
  runway: RunwayData,
  aircraft1: AircraftState,
  aircraft2: AircraftState
): boolean {
  // Both on final approach to same runway?
  const bothOnFinal = 
    aircraft1.phase === 'FINAL_APPROACH' && 
    aircraft2.phase === 'FINAL_APPROACH' &&
    aircraft1.assignedRunway === runway.id &&
    aircraft2.assignedRunway === runway.id;
  
  if (bothOnFinal) {
    const spacing = calculateSpacing(aircraft1, aircraft2);
    return spacing < MIN_LANDING_SPACING; // Violation!
  }
  
  // One landing, one departing?
  const mixedOps = 
    (aircraft1.phase === 'FINAL_APPROACH' && aircraft2.phase === 'TAKEOFF_ROLL') ||
    (aircraft2.phase === 'FINAL_APPROACH' && aircraft1.phase === 'TAKEOFF_ROLL');
  
  if (mixedOps) {
    return true; // Never allow simultaneous landing + takeoff on same runway
  }
  
  return false;
}
```

---

## 5. Gate/Parking Spot Management

### 5.1 Gate Assignment Logic

```typescript
interface GateAssignmentRequest {
  aircraftId: AircraftId;
  preferredTerminal?: string;
  maxWalkTimeToTerminal?: number; // Minutes (for passenger convenience simulation)
}

function assignGate(
  request: GateAssignmentRequest,
  airport: AirportData,
  occupiedGates: Set<GateId>
): GateData | null {
  const aircraft = getAircraft(request.aircraftId);
  const profile = getPerformanceProfile(aircraft.type);
  
  // Filter compatible gates
  const compatibleGates = airport.gates.filter(gate => {
    // Check wingspan compatibility
    if (gate.maxWingspan && profile.wingspan > gate.maxWingspan) return false;
    
    // Check aircraft type restrictions
    if (gate.maxAircraftType && !gate.maxAircraftType.includes(profile.category)) return false;
    
    // Check if already occupied
    if (occupiedGates.has(gate.id)) return false;
    
    return true;
  });
  
  if (compatibleGates.length === 0) return null;
  
  // Select gate closest to terminal entrance (or random for variety)
  return compatibleGates[Math.floor(Math.random() * compatibleGates.length)];
}
```

### 5.2 Gate Occupancy Events

```typescript
// Emit when aircraft arrives at gate
simulationEngine.on('AIRCRAFT_PHASE_CHANGED', (event) => {
  if (event.newPhase === 'AT_GATE_COMPLETED') {
    const aircraft = simulationEngine.getAircraft(event.aircraftId);
    
    emit({
      type: 'GATE_OCCUPIED',
      gate: aircraft.assignedGate,
      aircraftId: event.aircraftId,
    });
  }
});

// Emit when aircraft departs gate (pushback)
simulationEngine.on('AIRCRAFT_PHASE_CHANGED', (event) => {
  if (event.newPhase === 'PUSHBACK') {
    const aircraft = simulationEngine.getAircraft(event.aircraftId);
    
    emit({
      type: 'GATE_VACATED',
      gate: aircraft.assignedGate,
      aircraftId: event.aircraftId,
    });
  }
});
```

---

## 6. Data Validation & Schema

### 6.1 Zod Schema for Airport Data

```typescript
import { z } from 'zod';

export const WorldPositionSchema = z.object({
  x: z.number(),
  y: z.number(),
});

export const RunwayDataSchema = z.object({
  id: z.string(),
  designation: z.string(),
  physicalHeadingTrue: z.number().min(0).max(360),
  magneticHeading: z.number().min(0).max(360),
  lengthMeters: z.number().positive(),
  widthMeters: z.number().positive(),
  thresholdPosition: WorldPositionSchema,
  departureEndPosition: WorldPositionSchema,
  centerlinePath: z.array(WorldPositionSchema).min(2),
  exitTaxiways: z.array(z.object({
    position: WorldPositionSchema,
    angle: z.number(),
    name: z.string(),
  })),
  holdingPositions: z.array(z.object({
    position: WorldPositionSchema,
    runwayId: z.string(),
    side: z.enum(['LEFT', 'RIGHT']),
    name: z.string(),
  })),
  ilsFrequency: z.number().optional(),
  glidePathAngle: z.number().min(2).max(4),
});

export const AirportDataSchema = z.object({
  icaoCode: z.string().length(4),
  iataCode: z.string().length(3),
  name: z.string(),
  nameJa: z.string().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  elevationFT: z.number(),
  referencePoint: WorldPositionSchema,
  magneticVariation: z.number(),
  runways: z.array(RunwayDataSchema).min(1),
  taxiways: z.array(z.object({
    id: z.string(),
    name: z.string(),
    path: z.array(WorldPositionSchema).min(2),
    widthMeters: z.number().positive(),
    bidirectional: z.boolean(),
    connectsTo: z.array(z.string()),
  })),
  gates: z.array(z.object({
    id: z.string(),
    number: z.string(),
    position: WorldPositionSchema,
    heading: z.number(),
    terminal: z.string(),
    connectingTaxiway: z.string(),
    pushbackDirection: z.enum(['LEFT', 'RIGHT']),
  })),
  frequencies: z.object({
    delivery: z.object({ name: z.string(), frequency: z.number() }).optional(),
    ground: z.object({ name: z.string(), frequency: z.number() }),
    tower: z.object({ name: z.string(), frequency: z.number() }),
    departure: z.object({ name: z.string(), frequency: z.number() }).optional(),
    approach: z.object({ name: z.string(), frequency: z.number() }).optional(),
  }),
});

export type AirportData = z.infer<typeof AirportDataSchema>;

// Usage for validation
function loadAirportData(jsonString: string): AirportData {
  const data = JSON.parse(jsonString);
  return AirportDataSchema.parse(data); // Throws if invalid
}
```

### 6.2 Validation Tests

```typescript
describe('Airport data validation', () => {
  it('rejects airport with invalid runway heading', () => {
    const invalidAirport = { /* ... */ physicalHeadingTrue: 400 }; // Invalid: > 360
    
    expect(() => AirportDataSchema.parse(invalidAirport)).toThrow();
  });
  
  it('accepts valid fictional airport', () => {
    const validAirport = SAKURA_AIRPORT;
    
    expect(() => AirportDataSchema.parse(validAirport)).not.toThrow();
  });
});
```

---

## 7. Future Real Airport Integration

### 7.1 Data Sources Research

| Source | Coverage | License | Use Case |
|--------|----------|---------|----------|
| **OurAirports** | Global airport database | Public domain | Basic airport info (ICAO, coordinates, elevation) |
| **OpenStreetMap** | Taxiway layouts, buildings | ODbL (share-alike) | Ground geometry extraction |
| **Official AIP charts** | Detailed procedures | Government/copyright restrictions | Reference only, not direct import |
| **FlightRadar24 data** | Real traffic patterns | Commercial license needed | Scenario inspiration |

### 7.2 Itami Airport (RJOO) as First Real Example

**Why Itami?**
- Single runway (simpler than Haneda/Narita)
- Well-documented layout
- Close to developer location (Osaka area)
- Manageable complexity for transition from fictional

**Data Collection Plan:**
1. Extract runway/taxiway geometry from OpenStreetMap
2. Verify against official Japan AIP charts (manual cross-check)
3. Create simplified version focusing on gameplay-relevant features
4. Document all simplifications made

### 7.3 Simplification Strategy for Real Airports

Real airports have complexities unnecessary for gameplay:

| Feature | Real Airport | Game Simplification | Rationale |
|---------|--------------|---------------------|-----------|
| **Multiple runways** | 2-4 runways | Start with 1, add second later | Reduce initial complexity |
| **Complex taxi networks** | Dozens of taxiways | Keep main routes, remove minor connectors | Focus on decision points |
| **Detailed procedures** | Hundreds of SID/STARs | Implement 2-3 most common routes | Enough for realistic scenarios |
| **Weather dependencies** | Runway changes based on wind | Fixed configuration initially | Defer to Phase 7+ |

---

## Appendix A: Airport Data File Organization

```
src/data/airports/
├── fictional/
│   └── sakura-international.json    # MVP fictional airport
├── real/
│   ├── rjoo-itami.json              # Future: Osaka Itami
│   ├── rjtt-haneda.json             # Future: Tokyo Haneda
│   └── rjaa-narita.json             # Future: Tokyo Narita
└── schemas/
    └── airport-schema.ts            # Zod validation schemas
```

---

## Appendix B: Airport Data Testing Checklist

Before using an airport in gameplay, verify:

- [ ] All coordinates within reasonable bounds (no NaN, no extreme values)
- [ ] Runway headings consistent with designation numbers
- [ ] Taxiway connections form valid graph (no isolated nodes)
- [ ] Gates connect to taxiway network properly
- [ ] No overlapping runways/taxiways (geometric conflicts)
- [ ] Elevation values realistic for location
- [ ] Magnetic variation matches geographic region
- [ ] Pathfinding finds routes between all gate-runway pairs
- [ ] Rendering displays airport correctly at various zoom levels

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Create fictional airport JSON data in Phase 3, validate with schema tests