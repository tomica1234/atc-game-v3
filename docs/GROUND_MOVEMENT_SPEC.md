# Ground Movement Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Ground Movement Philosophy](#1-ground-movement-philosophy)
2. [Taxiway Graph Structure](#2-taxiway-graph-structure)
3. [Pathfinding Algorithm](#3-pathfinding-algorithm)
4. [Taxi Execution Model](#4-taxi-execution-model)
5. [Congestion Management](#5-congestion-management)
6. [Ground Traffic Rules](#6-ground-traffic-rules)
7. [Pushback Procedures](#7-pushback-procedures)

---

## 1. Ground Movement Philosophy

### 1.1 Design Principles

| Principle | Description | Rationale |
|-----------|-------------|-----------|
| **Realistic but Simplified** | Follow taxiway centerlines, respect speed limits | Authentic feel without complex vehicle dynamics |
| **Player-Controlled Routing** | Player assigns routes, aircraft follows automatically | Strategic decision-making over manual piloting |
| **Congestion Awareness** | System detects conflicts, suggests alternatives | Teaches ground flow management concepts |
| **No Automatic Avoidance** | Aircraft don't auto-stop for obstacles (player responsibility) | Prevents "magic" behavior, emphasizes planning |

### 1.2 What We Simulate vs Abstract

| Aspect | Simulated Level | Abstraction |
|--------|----------------|-------------|
| **Position tracking** | Continuous along taxiway centerlines | No suspension, tire slip, or lateral deviation |
| **Speed control** | Target speed with acceleration/deceleration curves | No gear shifting, brake modulation details |
| **Turning** | Rate-limited turns at intersections | No wheel steering angle calculations |
| **Separation** | Distance-based warnings (not collision physics) | Aircraft can overlap slightly without crashing |

---

## 2. Taxiway Graph Structure

### 2.1 Graph Representation

The taxiway network is represented as a **directed weighted graph**:

```typescript
interface TaxiwayGraph {
  nodes: Map<string, TaxiwayNode>;
  edges: TaxiwayEdge[];
  
  // Query methods
  getNode(id: string): TaxiwayNode | null;
  getEdgesFrom(nodeId: string): TaxiwayEdge[];
  findPath(from: string, to: string, constraints: AircraftConstraints): TaxiRoute | null;
}

interface TaxiwayNode {
  id: string;                    // Unique identifier (e.g., "INT_A_B", "RWY34R_HOLDING")
  position: WorldPosition;       // Coordinates in meters
  type: NodeType;
  connectedEdges: string[];      // Edge IDs originating from this node
}

type NodeType = 
  | 'INTERSECTION'               // Taxiway crossing point
  | 'GATE_EXIT'                  // Connection to gate/apron
  | 'HOLDING_POINT'              // Before runway entry
  | 'RUNWAY_ENTRY'               // Point where aircraft enters runway
  | 'RUNWAY_EXIT';               // Point where aircraft exits runway

interface TaxiwayEdge {
  id: string;                    // Unique identifier (e.g., "EDGE_A_1", "EDGE_B_2")
  fromNode: string;              // Source node ID
  toNode: string;                // Target node ID
  taxiwayName: string;           // Display name (e.g., "A", "B1")
  lengthMeters: number;          // Edge length
  
  // Restrictions
  maxWingspan?: number;          // Maximum wingspan allowed (meters)
  allowedCategories?: AircraftCategory[]; // Weight class restrictions
  oneWayDirection?: 'FORWARD' | 'BACKWARD'; // If set, travel only in this direction
}

interface TaxiRoute {
  nodeIds: string[];             // Sequence of node IDs
  edgeIds: string[];             // Sequence of edge IDs
  totalDistanceMeters: number;
  estimatedTimeSeconds: number;
}
```

### 2.2 Node Naming Convention

Use descriptive, consistent naming:

| Pattern | Example | Description |
|---------|---------|-------------|
| `INT_{taxiway1}_{taxiway2}` | `INT_A_B` | Intersection of taxiways A and B |
| `GATE_{number}_EXIT` | `GATE_5_EXIT` | Exit from gate 5 onto taxiway network |
| `RWY{designation}_HOLDING_{side}` | `RWY34R_HOLDING_RIGHT` | Holding point right of Runway 34R |
| `RWY{designation}_ENTRY_{position}` | `RWY34_ENTRY_NORTH` | Entry point to Runway 34 from north |

### 2.3 Edge Directionality Rules

- **Bidirectional edges**: Most taxiways allow travel in both directions
- **One-way edges**: Some connectors (e.g., runway exit loops) are one-way only
- **Direction enforcement**: Pathfinding respects direction restrictions

```typescript
function canTraverseEdge(edge: TaxiwayEdge, fromNodeId: string): boolean {
  if (!edge.oneWayDirection) return true; // Bidirectional
  
  if (edge.oneWayDirection === 'FORWARD') {
    return edge.fromNode === fromNodeId;
  } else {
    return edge.toNode === fromNodeId;
  }
}
```

---

## 3. Pathfinding Algorithm

### 3.1 A* Implementation

Use **A* search** with Euclidean distance heuristic:

```typescript
function findPath(
  graph: TaxiwayGraph,
  startNodeId: string,
  endNodeId: string,
  constraints: AircraftConstraints
): TaxiRoute | null {
  const openSet = new MinPriorityQueue<string>((nodeId) => fScore.get(nodeId)!);
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>();
  const fScore = new Map<string, number>();
  
  // Initialize start node
  gScore.set(startNodeId, 0);
  const startNode = graph.getNode(startNodeId)!;
  const endNode = graph.getNode(endNodeId)!;
  fScore.set(startNodeId, heuristic(startNode.position, endNode.position));
  openSet.enqueue(startNodeId);
  
  while (!openSet.isEmpty()) {
    const current = openSet.dequeue()!;
    
    // Goal reached?
    if (current === endNodeId) {
      return reconstructPath(cameFrom, current, graph);
    }
    
    // Explore neighbors
    for (const edge of graph.getEdgesFrom(current)) {
      // Check constraints (wingspan, aircraft type, direction)
      if (!meetsConstraints(edge, constraints, current)) continue;
      
      const neighbor = edge.toNode;
      const tentativeGScore = gScore.get(current)! + edge.lengthMeters;
      
      // Found better path to neighbor?
      if (!gScore.has(neighbor) || tentativeGScore < gScore.get(neighbor)!) {
        cameFrom.set(neighbor, current);
        gScore.set(neighbor, tentativeGScore);
        
        const neighborNode = graph.getNode(neighbor)!;
        fScore.set(neighbor, tentativeGScore + heuristic(neighborNode.position, endNode.position));
        
        if (openSet.contains(neighbor)) {
          openSet.updatePriority(neighbor);
        } else {
          openSet.enqueue(neighbor);
        }
      }
    }
  }
  
  return null; // No path found
}

function heuristic(a: WorldPosition, b: WorldPosition): number {
  // Euclidean distance (admissible heuristic for A*)
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function meetsConstraints(
  edge: TaxiwayEdge, 
  constraints: AircraftConstraints,
  fromNodeId: string
): boolean {
  // Check direction restriction
  if (!canTraverseEdge(edge, fromNodeId)) return false;
  
  // Check wingspan limit
  if (edge.maxWingspan && constraints.wingspan > edge.maxWingspan) return false;
  
  // Check aircraft category restriction
  if (edge.allowedCategories && !edge.allowedCategories.includes(constraints.category)) {
    return false;
  }
  
  return true;
}

function reconstructPath(
  cameFrom: Map<string, string>,
  currentNode: string,
  graph: TaxiwayGraph
): TaxiRoute {
  const path: string[] = [currentNode];
  let current = currentNode;
  
  while (cameFrom.has(current)) {
    current = cameFrom.get(current)!;
    path.unshift(current);
  }
  
  // Convert node sequence to edge sequence and calculate distance/time
  const edges: TaxiwayEdge[] = [];
  let totalDistance = 0;
  
  for (let i = 0; i < path.length - 1; i++) {
    const edge = graph.getEdgesFrom(path[i]).find(e => e.toNode === path[i + 1])!;
    edges.push(edge);
    totalDistance += edge.lengthMeters;
  }
  
  return {
    nodeIds: path,
    edgeIds: edges.map(e => e.id),
    totalDistanceMeters: totalDistance,
    estimatedTimeSeconds: estimateTravelTime(totalDistance),
  };
}
```

### 3.2 Alternative Path Generation (Future Enhancement)

For advanced gameplay, generate multiple route options:

```typescript
function findAlternativePaths(
  graph: TaxiwayGraph,
  start: string,
  end: string,
  constraints: AircraftConstraints,
  maxAlternatives: number = 3
): TaxiRoute[] {
  // Use Yen's algorithm or similar for k-shortest paths
  const primaryPath = findPath(graph, start, end, constraints);
  if (!primaryPath) return [];
  
  const alternatives: TaxiRoute[] = [primaryPath];
  
  // Iteratively find paths that differ from existing ones
  for (let i = 1; i < maxAlternatives; i++) {
    const alt = findDeviantPath(graph, start, end, constraints, alternatives[i - 1]);
    if (alt) alternatives.push(alt);
  }
  
  return alternatives;
}
```

**MVP Decision:** Defer alternative path generation to Phase 6+. Start with single shortest-path solution.

---

## 4. Taxi Execution Model

### 4.1 Waypoint Following

Aircraft follow the assigned route by navigating to each waypoint in sequence:

```typescript
class TaxiExecutor {
  update(aircraft: AircraftState, dt: number): AircraftState {
    if (!aircraft.taxiRoute || aircraft.taxiRoute.nodeIds.length === 0) {
      return aircraft; // No active route
    }
    
    const currentNodeId = aircraft.taxiRoute.nodeIds[0];
    const currentNode = this.graph.getNode(currentNodeId)!;
    
    // Calculate bearing to next waypoint (or current if last)
    const nextNodeId = aircraft.taxiRoute.nodeIds[1] || currentNodeId;
    const nextNode = this.graph.getNode(nextNodeId)!;
    
    const bearingToNext = calculateBearing(aircraft.position, nextNode.position);
    
    // Update heading toward waypoint (with turn rate limit)
    const newHeading = this.updateGroundTurn(
      aircraft.heading,
      bearingToNext,
      aircraft.speed,
      dt
    );
    
    // Move forward along path
    const newPos = updateHorizontalPosition(
      aircraft.position,
      aircraft.speed,
      newHeading,
      dt
    );
    
    // Check if reached current waypoint
    const distToCurrent = calculateDistance(newPos, currentNode.position);
    let updatedRoute = aircraft.taxiRoute;
    
    if (distToCurrent < meters(15)) { // Within 15 meters
      updatedRoute = {
        ...aircraft.taxiRoute,
        nodeIds: aircraft.taxiRoute.nodeIds.slice(1),
        edgeIds: aircraft.taxiRoute.edgeIds.slice(1),
      };
      
      // Emit event if route complete
      if (updatedRoute.nodeIds.length === 0) {
        this.eventBus.emit({
          type: 'TAXI_ROUTE_COMPLETED',
          aircraftId: aircraft.id,
          destination: aircraft.taxiDestination,
        });
      }
    }
    
    return {
      ...aircraft,
      position: newPos,
      heading: newHeading,
      taxiRoute: updatedRoute,
    };
  }
}
```

### 4.2 Ground Turn Model

Turns on the ground are slower and tighter than in flight:

```typescript
function updateGroundTurn(
  currentHeading: HeadingDegrees,
  targetBearing: HeadingDegrees,
  speed: SpeedKnots,
  dt: number,
  profile: AircraftPerformanceProfile
): HeadingDegrees {
  // Calculate heading difference (shortest path)
  let headingDiff = normalizeHeading(targetBearing - currentHeading);
  if (headingDiff > 180) headingDiff -= 360;
  if (headingDiff < -180) headingDiff += 360;
  
  // Maximum turn rate on ground (degrees per second)
  const maxTurnRate = profile.ground.maxTurnRateOnGround; // e.g., 15°/sec
  
  // Limit turn rate
  const maxChange = maxTurnRate * dt;
  const actualChange = Math.max(-maxChange, Math.min(maxChange, headingDiff));
  
  return normalizeHeading(currentHeading + actualChange);
}
```

### 4.3 Speed Control During Taxi

Speed adjusts based on phase and proximity to critical points:

```typescript
function getTargetTaxiSpeed(
  aircraft: AircraftState,
  graph: TaxiwayGraph,
  profile: AircraftPerformanceProfile
): SpeedKnots {
  // Pushback: very slow
  if (aircraft.phase === 'PUSHBACK') {
    return profile.ground.pushbackSpeed; // 3-5 kt
  }
  
  // Approaching runway holding point: reduce speed
  const distToNextNode = calculateDistanceToNextWaypoint(aircraft, graph);
  if (distToNextNode < meters(100) && isHoldingPoint(aircraft.taxiRoute.nodeIds[1])) {
    return knots(10); // Slow near runway
  }
  
  // Approaching gate: reduce speed
  if (isGateDestination(aircraft.taxiDestination) && distToNextNode < meters(50)) {
    return knots(8); // Very slow near gate
  }
  
  // Normal taxi speed
  return profile.ground.maxTaxiSpeed; // e.g., 25 kt
}
```

---

## 5. Congestion Management

### 5.1 Congestion Detection

Detect when aircraft are too close on the same taxiway:

```typescript
function detectGroundConflict(
  aircraft1: AircraftState,
  aircraft2: AircraftState,
  graph: TaxiwayGraph
): GroundConflict | null {
  // Both must be taxiing
  const bothTaxiing = 
    ['TAXI_OUT', 'TAXI_IN'].includes(aircraft1.phase) &&
    ['TAXI_OUT', 'TAXI_IN'].includes(aircraft2.phase);
  
  if (!bothTaxiing) return null;
  
  // Check if on same or intersecting taxiway
  const sameTaxiway = areOnSameTaxiway(aircraft1, aircraft2, graph);
  const intersectingPaths = doPathsIntersect(aircraft1.taxiRoute, aircraft2.taxiRoute, graph);
  
  if (!sameTaxiway && !intersectingPaths) return null;
  
  // Calculate distance along path (not just Euclidean)
  const pathDistance = calculatePathDistance(aircraft1, aircraft2, graph);
  
  const MIN_GROUND_SEPARATION_METERS = 100; // ~300 feet
  
  if (pathDistance < MIN_GROUND_SEPARATION_METERS) {
    return {
      type: sameTaxiway ? 'FOLLOWING_TOO_CLOSE' : 'INTERSECTION_CONFLICT',
      aircraft1: aircraft1.id,
      aircraft2: aircraft2.id,
      distanceMeters: pathDistance,
      severity: pathDistance < 50 ? 'SEVERE' : 'MODERATE',
    };
  }
  
  return null;
}
```

### 5.2 Player Actions for Congestion Resolution

When congestion detected, player can:

| Action | Command | Effect |
|--------|---------|--------|
| **Hold position** | `HOLD_POSITION` | Aircraft stops until released |
| **Reroute** | `TAXI_CLEARANCE` (new route) | Assign alternative path |
| **Speed adjustment** | `CHANGE_SPEED` | Slow down following aircraft |
| **Cancel clearance** | `CANCEL_TAXI` | Return to previous state |

### 5.3 Deadlock Prevention

Detect and prevent deadlocks where two aircraft block each other:

```typescript
function detectDeadlock(
  aircraft: readonly AircraftState[],
  graph: TaxiwayGraph
): DeadlockWarning | null {
  // Build dependency graph: A waits for B, B waits for C, etc.
  const waitingGraph = new Map<AircraftId, AircraftId[]>();
  
  for (const ac of aircraft) {
    if (!['TAXI_OUT', 'TAXI_IN'].includes(ac.phase)) continue;
    
    const blockers = findBlockers(ac, aircraft, graph);
    if (blockers.length > 0) {
      waitingGraph.set(ac.id, blockers.map(b => b.id));
    }
  }
  
  // Detect cycles in waiting graph
  const cycle = detectCycle(waitingGraph);
  
  if (cycle) {
    return {
      type: 'DEADLOCK',
      involvedAircraft: cycle,
      message: `Deadlock detected: ${cycle.join(' → ')}`,
      suggestion: 'Reroute one aircraft to break the deadlock',
    };
  }
  
  return null;
}
```

---

## 6. Ground Traffic Rules

### 6.1 Right-of-Way Rules (Simplified)

Real ATC has complex right-of-way rules. For MVP, simplify:

| Situation | Rule | Rationale |
|-----------|------|-----------|
| **Two aircraft approaching intersection** | First to arrive has priority | Intuitive, matches real procedures |
| **Aircraft entering runway vs taxiing aircraft** | Runway operations have priority | Safety critical |
| **Pushback vs taxiing** | Taxiing aircraft yields to pushback | Limited maneuverability during pushback |

**Implementation:** These rules are advisory (warnings only), not enforced automatically. Player decides who yields.

### 6.2 Runway Crossing Restrictions

Aircraft cannot cross an active runway without explicit clearance:

```typescript
function canCrossRunway(
  aircraft: AircraftState,
  crossingPoint: WorldPosition,
  activeRunways: RunwayData[]
): boolean {
  for (const runway of activeRunways) {
    if (isPointOnRunway(crossingPoint, runway)) {
      // Check if aircraft has clearance to cross this runway
      const hasCrossingClearance = 
        aircraft.clearance?.type === 'CROSS_RUNWAY' &&
        aircraft.clearance.runway === runway.id;
      
      if (!hasCrossingClearance) {
        return false; // Cannot cross without clearance
      }
    }
  }
  
  return true;
}
```

**MVP Note:** Runway crossing commands deferred to Phase 6+. Initial scope assumes no runway crossings needed.

---

## 7. Pushback Procedures

### 7.1 Pushback Sequence

```
AT_GATE → PUSHBACK_APPROVED → PUSHBACK_IN_PROGRESS → PUSHBACK_COMPLETE → TAXI_OUT
              (player command)    (30-60 sec duration)   (automatic)      (ready for taxi)
```

### 7.2 Implementation

```typescript
class PushbackExecutor {
  startPushback(aircraft: AircraftState, direction: 'LEFT' | 'RIGHT'): AircraftState {
    return {
      ...aircraft,
      phase: 'PUSHBACK',
      pushbackDirection: direction,
      pushbackStartTime: this.clock.getTime(),
      // Position remains at gate initially
    };
  }
  
  update(aircraft: AircraftState, dt: number): AircraftState {
    if (aircraft.phase !== 'PUSHBACK') return aircraft;
    
    const elapsed = this.clock.getTime() - aircraft.pushbackStartTime;
    const PUSHBACK_DURATION_SECONDS = 45; // Typical pushback time
    
    if (elapsed >= PUSHBACK_DURATION_SECONDS) {
      // Pushback complete, transition to taxi phase
      return {
        ...aircraft,
        phase: 'TAXI_OUT',
        position: this.calculatePushbackEndPosition(aircraft),
      };
    }
    
    // Move backward slowly during pushback
    const pushbackSpeed = knots(4); // Very slow
    const backwardHeading = normalizeHeading(aircraft.heading + 180);
    
    const newPos = updateHorizontalPosition(
      aircraft.position,
      pushbackSpeed,
      backwardHeading,
      dt
    );
    
    return {
      ...aircraft,
      position: newPos,
      speed: pushbackSpeed,
    };
  }
}
```

### 7.3 Pushback Constraints

- **Duration**: Fixed 30-60 seconds (simulates tug operation)
- **Direction**: Limited by gate geometry (LEFT or RIGHT only)
- **No turning during pushback**: Aircraft moves straight backward
- **Cannot cancel mid-pushback**: Must complete before taxi clearance

---

## Appendix A: Testing Strategy

### Unit Tests for Pathfinding

```typescript
describe('Taxiway pathfinding', () => {
  it('finds shortest path between gate and runway holding point', () => {
    const graph = createTestTaxiwayGraph();
    
    const route = findPath(
      graph,
      'GATE_5_EXIT',
      'RWY34R_HOLDING_RIGHT',
      { wingspan: meters(36), category: 'MEDIUM' }
    );
    
    expect(route).not.toBeNull();
    expect(route.nodeIds[0]).toBe('GATE_5_EXIT');
    expect(route.nodeIds[route.nodeIds.length - 1]).toBe('RWY34R_HOLDING_RIGHT');
  });
  
  it('respects one-way restrictions', () => {
    const graph = createTestTaxiwayGraphWithOneWayEdges();
    
    // Try to traverse one-way edge in wrong direction
    const route = findPath(graph, 'NODE_A', 'NODE_B', constraints);
    
    // Should find alternative path or return null
    expect(route?.edgeIds.every(e => canTraverseEdge(graph.getEdge(e), /* ... */))).toBe(true);
  });
});
```

### Integration Tests for Ground Flow

```typescript
describe('Ground traffic management', () => {
  it('handles two aircraft taxiing to same runway without conflict', () => {
    const engine = createSimulationEngine();
    
    engine.spawnAircraft({ id: 'AC001', gate: 'GATE_1', phase: 'TAXI_OUT' });
    engine.spawnAircraft({ id: 'AC002', gate: 'GATE_3', phase: 'TAXI_OUT' });
    
    // Issue taxi clearances
    engine.executeCommand({ type: 'TAXI_CLEARANCE', aircraftId: 'AC001', /* ... */ });
    engine.executeCommand({ type: 'TAXI_CLEARANCE', aircraftId: 'AC002', /* ... */ });
    
    // Advance simulation
    advanceSimulation(engine, 300); // 5 minutes
    
    // Both should reach holding points without conflict
    const ac1 = engine.getAircraft('AC001');
    const ac2 = engine.getAircraft('AC002');
    
    expect(ac1.phase).toBe('WAITING_BEFORE_RUNWAY');
    expect(ac2.phase).toBe('WAITING_BEFORE_RUNWAY');
    
    // No ground conflicts should be active
    const conflicts = engine.getSafetyChecker().getActiveGroundConflicts();
    expect(conflicts.length).toBe(0);
  });
});
```

---

## Appendix B: Future Enhancements

Planned for later phases:

| Feature | Description | Phase |
|---------|-------------|-------|
| **Alternative routing** | Offer 2-3 path options to player | Phase 6+ |
| **Traffic-dependent costing** | Factor congestion into path cost | Phase 7+ |
| **Hold short positions** | Multiple hold points per runway | Phase 6+ |
| **Taxiway closures** | Temporary restrictions (construction, incidents) | Phase 8+ |
| **Wake turbulence on ground** | Jet blast effects behind preceding aircraft | Phase 9+ |

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Implement taxiway graph and pathfinding in Phase 3, validate through integration tests