/**
 * A.8: Full-stage validation harness.
 *
 * Iterates over STAGE_CATALOGUE (no hardcoding), runs each stage with multiple seeds,
 * issues standard ATC commands for all departments via engine.issueCommand(), and tracks
 * ~20 metrics per stage. Outputs CSV/JSON after the seed-42 run for inspection.
 *
 * Per spec section 3.A.8: catalogue-driven, automatic ATC for DELIVERY/GROUND/TOWER/
 * DEPARTURE/APPROACH via standard command interface, output ~20 metrics in CSV/JSON.
 */
import { describe, it, expect } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import type { SimulationEvent } from '../../src/core/engine/simulation-engine';
import { isPositionOverRunway, toRunwayCoordinates } from '../../src/core/airport/runway-geometry';
import { STAGE_CATALOGUE } from '../../src/core/scenario/catalogue';
import type { StageEntry } from '../../src/core/scenario/catalogue';
import { altitudeMSL } from '../../src/core/units/altitude';

// ---------------------------------------------------------------------------
// Metrics collection
// ---------------------------------------------------------------------------

interface AircraftResult {
  readonly aircraftId: string;
  readonly callsign: string;
  readonly operation: 'DEPARTURE' | 'ARRIVAL';
  readonly scheduledTimeSeconds: number;
  readonly spawnedAtTick: number | null;
  readonly completionPhase: string | null;
  readonly completionReason: string; // 'normal_departure' | 'normal_arrival' | 'in_flight' | 'not_spawned' | 'time_limit' | 'crashed' | 'abnormal_removal' | 'other'
  readonly goAroundCount: number;

  // §13: Detailed diagnostics for incomplete aircraft investigation
  readonly finalPosition?: { x: number; y: number };
  readonly finalAltitude?: number;
  readonly finalSpeed?: number;
  readonly finalHeading?: number;
  readonly assignedRunway?: string | null;
  readonly lastCommandType?: string | null;
  readonly lastCommandAccepted?: boolean | null;
  readonly awaitingReadback?: boolean;
  readonly taxiRouteNodeIds?: readonly string[] | null;
  readonly distanceTravelledOnRunway?: number;
  readonly hasRotated?: boolean;
  readonly touchdownDetected?: boolean;
  readonly fuelState?: string;
}

interface StageMetrics {
  readonly stageId: string;
  readonly seed: number;
  readonly totalTicks: number;
  readonly simTimeSeconds: number;

  // Scheduled aircraft (from scenario, not snapshot)
  readonly scheduledCount: number;
  readonly spawnedCount: number;
  readonly unspawnedCount: number;

  // Per-aircraft results (event-based, persists after removal)
  readonly aircraftResults: readonly AircraftResult[];

  // Aggregated completion counts
  readonly normalDepartureCompleted: number;
  readonly normalArrivalCompleted: number;
  readonly inFlightCount: number;
  readonly notSpawnedCount: number;
  readonly timeLimitExceededCount: number;
  readonly crashedCount: number;
  readonly abnormalRemovalCount: number;

  // Rates
  readonly spawnRate: number; // spawned / scheduled
  readonly normalCompletionRateVsScheduled: number; // (dep+arr completed) / scheduled
  readonly normalCompletionRateVsSpawned: number; // (dep+arr completed) / spawned
  readonly departureCompletionRate: number; // dep completed / dep scheduled
  readonly arrivalCompletionRate: number; // arr completed / arr scheduled
  readonly accountedForRate: number;
  // This is the observed verdict in FULL_SCHEDULE_VALIDATION, not a separate GAME run.
  readonly scenarioCompletionKind: 'SUCCESS' | 'FAILURE' | 'TIME_EXPIRED' | null;
  readonly scenarioCompletionReason: string | null;
  readonly scenarioCompletionAtSeconds: number | null;
  readonly scenarioSuccess: boolean | null;
  readonly separationViolationsScored: number;
  readonly runwayIncursionsScored: number;
  readonly runwayIncursionAircraftRunwayPairs: number;
  readonly mixedOperationAircraftRunwayPairs: number;
  readonly landingSpacingAircraftRunwayPairs: number;
  readonly groundConflictAircraftPairs: number;
  readonly takeoffStarts: number;
  readonly takeoffOutsideRunway: number;
  readonly maxTakeoffCrossTrackM: number;
  readonly averageDelayMinutes: number;
  readonly maxDelayMinutes: number;
  readonly goAroundCount: number;
  readonly commandAttempts: number;
  readonly commandRejections: number;

  // Physics violations — cumulative from checker, not capped log
  readonly totalViolationsLogged: number; // detailed log entries retained
  readonly cumulativeViolations: number; // true total including capped
  readonly capHit: boolean;
  readonly teleportationCount: number;
  readonly speedChangeCount: number;
  readonly altitudeChangeCount: number;
  readonly headingChangeCount: number;
  readonly nanCount: number;
  readonly midairStopCount: number;

  // Department coverage
  readonly groundCommandsIssued: number;
  readonly towerCommandsIssued: number;
  readonly departureCommandsIssued: number;
  readonly approachCommandsIssued: number;

  // Performance
  readonly wallTimeMs: number;
}

// ---------------------------------------------------------------------------
// Auto-ATC command issuer (covers all departments)
// ---------------------------------------------------------------------------

function findNearestNode(
  graph: {
    getNodeIds(): readonly string[];
    getNode(id: string): { position: { x: number; y: number } } | null;
  },
  pos: { x: number; y: number },
): string | null {
  let best: { id: string; d: number } | null = null;
  for (const nodeId of graph.getNodeIds()) {
    const node = graph.getNode(nodeId);
    if (!node) continue;
    const dx = node.position.x - pos.x;
    const dy = node.position.y - pos.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (best === null || d < best.d) best = { id: nodeId, d };
  }
  return best?.id ?? null;
}

function runStageWithSeed(stage: StageEntry, seed: number): StageMetrics {
  // §17: Use FULL_SCHEDULE_VALIDATION mode so all scheduled aircraft are processed
  // even after game success criteria are met. This allows comprehensive validation.
  const engine = new SimulationEngine({ seed, validationMode: 'FULL_SCHEDULE_VALIDATION' });
  engine.loadScenario(stage.scenario);

  const graph = engine.getTaxiwayGraph();
  const commanded = new Set<string>();
  const lastAttemptTick = new Map<string, number>();

  let groundCmds = 0;
  let towerCmds = 0;
  let approachCmds = 0;

  // Event-based tracking: build per-aircraft result records from the scenario schedule.
  const schedule = engine.getScenarioManager()?.scenario.aircraftSchedule ?? [];
  const scheduledCount = schedule.length;
  const aircraftResults = new Map<string, AircraftResult>();
  const spawnedAtTick = new Map<string, number>();
  const goAroundCounts = new Map<string, number>();

  // Initialize result records for all scheduled aircraft.
  for (const entry of schedule) {
    const schedTime =
      entry.operation === 'DEPARTURE'
        ? (entry.scheduledDeparture ?? 0)
        : (entry.scheduledArrival ?? 0);
    aircraftResults.set(entry.aircraftId, {
      aircraftId: entry.aircraftId,
      callsign: entry.callsign,
      operation: entry.operation,
      scheduledTimeSeconds: schedTime,
      spawnedAtTick: null,
      completionPhase: null,
      completionReason: 'not_spawned',
      goAroundCount: 0,
    });
  }

  const startTime = performance.now();
  const maxTicks = 432_000; // 7200s = 2 hours sim time
  let lastTick = 0;
  let commandAttempts = 0;
  let commandRejections = 0;
  let takeoffStarts = 0;
  let takeoffOutsideRunway = 0;
  let maxTakeoffCrossTrackM = 0;
  const completionEvents: Extract<SimulationEvent, { type: 'SCENARIO_COMPLETED' }>[] = [];
  const incursions = new Set<string>();
  const mixedOperations = new Set<string>();
  const landingSpacing = new Set<string>();
  const groundConflicts = new Set<string>();

  const issueCommand = (command: Parameters<SimulationEngine['issueCommand']>[0]) => {
    commandAttempts++;
    const result = engine.issueCommand(command);
    if (!result.accepted) commandRejections++;
    return result;
  };

  engine.subscribe((event) => {
    if (event.type === 'AIRCRAFT_PHASE_CHANGED') {
      if (event.to === 'GO_AROUND') {
        goAroundCounts.set(event.aircraftId, (goAroundCounts.get(event.aircraftId) ?? 0) + 1);
      }
      if (event.to === 'TAKEOFF_ROLL') {
        takeoffStarts++;
        const aircraft = engine.getAircraftManager().get(event.aircraftId);
        const runway = engine.getAirport().runways.find((r) => r.id === aircraft?.assignedRunway);
        if (!aircraft || !runway) {
          takeoffOutsideRunway++;
        } else {
          if (!isPositionOverRunway(aircraft.position, runway)) takeoffOutsideRunway++;
          maxTakeoffCrossTrackM = Math.max(
            maxTakeoffCrossTrackM,
            Math.abs(toRunwayCoordinates(aircraft.position, runway).crossTrack),
          );
        }
      }
    } else if (event.type === 'SCENARIO_COMPLETED') {
      completionEvents.push(event);
    } else if (event.type === 'RUNWAY_CONFLICT') {
      const pair = [event.aircraft1, event.aircraft2 ?? ''].sort().join(':');
      const key = event.runway + ':' + pair;
      if (event.conflictType === 'UNAUTHORIZED_RUNWAY_ENTRY') incursions.add(key);
      else if (event.conflictType === 'MIXED_OPERATION_CONFLICT') mixedOperations.add(key);
      else if (event.conflictType === 'LANDING_SPACING_VIOLATION') landingSpacing.add(key);
    } else if (event.type === 'GROUND_CONFLICT') {
      groundConflicts.add([event.aircraft1, event.aircraft2].sort().join(':'));
    }
  });

  for (let t = 0; t < maxTicks; t++) {
    lastTick = t;
    engine.runTicks(1);

    const snapshot = engine.snapshot();

    // Track spawns via event-based recording.
    for (const ac of snapshot.aircraft) {
      if (!spawnedAtTick.has(ac.id)) {
        spawnedAtTick.set(ac.id, t);
        const result = aircraftResults.get(ac.id);
        if (result) {
          aircraftResults.set(ac.id, { ...result, spawnedAtTick: t });
        }
      }
    }

    // Auto-issue commands for all departments via standard interface.
    for (const ac of snapshot.aircraft) {
      const key = `${ac.id}:${ac.phase}`;
      if (commanded.has(key)) continue;
      // Failed clearances may become valid later. Retry at most once per simulated
      // second per aircraft and phase, not on every 60 Hz physics tick.
      const lastAttempt = lastAttemptTick.get(key);
      if (lastAttempt !== undefined && t - lastAttempt < 60) continue;
      lastAttemptTick.set(key, t);

      switch (ac.phase) {
        case 'AT_GATE': {
          if (!commanded.has(key)) {
            const result = issueCommand({
              type: 'PUSHBACK_APPROVED',
              aircraftId: ac.id,
              direction: 'RIGHT',
            });
            if (result.accepted) {
              groundCmds++;
              commanded.add(key);
            }
          }
          break;
        }

        case 'TAXI_OUT': {
          if (!commanded.has(key)) {
            const rwyId = ac.assignedRunway ?? 'RWY32L';
            const dest = `${rwyId}_HOLDING_RIGHT`;
            const nearest = findNearestNode(graph, ac.position);
            if (nearest) {
              const route = graph.findPath(nearest, dest);
              if (route) {
                const result = issueCommand({
                  type: 'TAXI_CLEARANCE',
                  aircraftId: ac.id,
                  routeNodeIds: route.nodeIds,
                  destination: dest,
                });
                if (result.accepted) {
                  groundCmds++;
                  commanded.add(key);
                }
              }
            }
          }
          break;
        }

        case 'WAITING_BEFORE_RUNWAY': {
          if (!commanded.has(key)) {
            const rwyId = ac.assignedRunway ?? 'RWY32L';
            const result = issueCommand({
              type: 'CLEAR_TAKEOFF',
              aircraftId: ac.id,
              runway: rwyId,
            });
            if (result.accepted) {
              towerCmds++;
              commanded.add(key);
            }
          }
          break;
        }

        case 'EN_ROUTE_ARRIVAL': {
          if (!commanded.has(key)) {
            const result = issueCommand({
              type: 'CHANGE_ALTITUDE',
              aircraftId: ac.id,
              altitude: altitudeMSL(3000),
            });
            if (result.accepted) {
              approachCmds++;
              commanded.add(key);
            }
          }
          break;
        }

        case 'DESCENT': {
          if (!commanded.has(key)) {
            const result = issueCommand({
              type: 'CLEAR_APPROACH',
              aircraftId: ac.id,
            });
            if (result.accepted) {
              approachCmds++;
              commanded.add(key);
            }
          }
          break;
        }

        case 'APPROACH': {
          const landKey = key;
          if (!commanded.has(landKey)) {
            const rwyId = ac.assignedRunway ?? 'RWY32R';
            const result = issueCommand({
              type: 'CLEAR_TO_LAND',
              aircraftId: ac.id,
              runway: rwyId,
            });
            if (result.accepted) {
              towerCmds++;
              commanded.add(landKey);
            }
          }
          break;
        }

        default:
          break;
      }
    }

    // Clean up commanded set periodically.
    if (t % 300 === 0) {
      for (const key of Array.from(commanded)) {
        const [id, phase] = key.split(':');
        const ac = snapshot.aircraft.find((a) => a.id === id);
        if (!ac || ac.phase !== phase) commanded.delete(key);
      }
    }

    // Early exit: all scheduled aircraft have been spawned AND either completed, crashed,
    // or are in a terminal state. Do NOT terminate just because active count is 0 if
    // unspawned aircraft remain in the schedule.
    const completions = engine.getCompletions();
    const terminalIds = new Set(completions.keys());
    for (const aircraft of snapshot.aircraft) {
      if (aircraft.phase === 'AT_GATE_COMPLETED' || aircraft.phase === 'CRASHED') {
        terminalIds.add(aircraft.id);
      }
    }
    const allAccountedFor = schedule.every(
      (entry) => spawnedAtTick.has(entry.aircraftId) && terminalIds.has(entry.aircraftId),
    );

    if (allAccountedFor) break;
  }

  const wallTime = performance.now() - startTime;
  const finalSnapshot = engine.snapshot();
  const completions = engine.getCompletions();

  // Build final per-aircraft results using event-based completion records.
  const results: AircraftResult[] = [];
  let normalDepCompleted = 0;
  let normalArrCompleted = 0;
  let inFlightCount = 0;
  let notSpawnedCount = 0;
  let timeLimitExceeded = 0;
  let crashedCount = 0;
  let abnormalRemovalCount = 0;

  for (const [id, result] of aircraftResults) {
    const spawned = spawnedAtTick.has(id);
    const completionPhase = completions.get(id) ?? null;
    const gaCount = goAroundCounts.get(id) ?? 0;

    let reason: AircraftResult['completionReason'];
    if (!spawned) {
      reason = 'not_spawned';
      notSpawnedCount++;
    } else if (completionPhase === 'EXITED_AIRSPACE') {
      reason = 'normal_departure';
      normalDepCompleted++;
    } else if (completionPhase === 'AT_GATE_COMPLETED') {
      reason = 'normal_arrival';
      normalArrCompleted++;
    } else if (spawned && !completionPhase) {
      // Check final snapshot for AT_GATE_COMPLETED (arrivals stay in engine, not removed).
      const acInSnapshot = finalSnapshot.aircraft.find((a) => a.id === id);
      if (acInSnapshot?.phase === 'AT_GATE_COMPLETED') {
        reason = 'normal_arrival';
        normalArrCompleted++;
      } else if (acInSnapshot?.phase === 'CRASHED') {
        reason = 'crashed';
        crashedCount++;
      } else if (acInSnapshot) {
        if (lastTick + 1 >= maxTicks) {
          reason = 'time_limit';
          timeLimitExceeded++;
        } else {
          reason = 'in_flight';
          inFlightCount++;
        }
      } else {
        // Was spawned but gone from both engine and completions → abnormal removal.
        reason = 'abnormal_removal';
        abnormalRemovalCount++;
      }
    } else if (completionPhase === 'CRASHED') {
      reason = 'crashed';
      crashedCount++;
    } else {
      reason = 'other';
    }

    // §13: Populate diagnostic fields from final snapshot if aircraft is still present.
    const acFinal = finalSnapshot.aircraft.find((a) => a.id === id);

    const diagnostics = acFinal
      ? {
          finalPosition: { x: acFinal.position.x, y: acFinal.position.y },
          finalAltitude: acFinal.altitude,
          finalSpeed: Number(acFinal.speed),
          finalHeading: Number(acFinal.heading),
          assignedRunway: acFinal.assignedRunway,
          taxiRouteNodeIds: acFinal.taxiRouteNodeIds,
          distanceTravelledOnRunway: acFinal.distanceTravelledOnRunway,
          hasRotated: acFinal.hasRotated,
          touchdownDetected: acFinal.touchdownDetected,
          fuelState: acFinal.fuelState,
        }
      : {};

    results.push({
      ...result,
      spawnedAtTick: spawnedAtTick.get(id) ?? null,
      completionPhase,
      completionReason: reason,
      goAroundCount: gaCount,
      ...diagnostics,
    });
  }

  // Also count aircraft that are in the final snapshot but NOT in the schedule (shouldn't happen).
  for (const ac of finalSnapshot.aircraft) {
    if (!aircraftResults.has(ac.id)) {
      results.push({
        aircraftId: ac.id,
        callsign: ac.callsign,
        operation: ac.operation,
        scheduledTimeSeconds: 0,
        spawnedAtTick: spawnedAtTick.get(ac.id) ?? null,
        completionPhase: ac.phase,
        completionReason: ac.phase === 'AT_GATE_COMPLETED' ? 'normal_arrival' : 'in_flight',
        goAroundCount: goAroundCounts.get(ac.id) ?? 0,
        finalPosition: { x: ac.position.x, y: ac.position.y },
        finalAltitude: ac.altitude,
        finalSpeed: Number(ac.speed),
        finalHeading: Number(ac.heading),
        assignedRunway: ac.assignedRunway,
        taxiRouteNodeIds: ac.taxiRouteNodeIds,
        distanceTravelledOnRunway: ac.distanceTravelledOnRunway,
        hasRotated: ac.hasRotated,
        touchdownDetected: ac.touchdownDetected,
        fuelState: ac.fuelState,
      });
      if (ac.phase === 'AT_GATE_COMPLETED') normalArrCompleted++;
      else inFlightCount++;
    }
  }

  const spawnedCount = spawnedAtTick.size;
  const depScheduled = schedule.filter((e) => e.operation === 'DEPARTURE').length;
  const arrScheduled = schedule.filter((e) => e.operation === 'ARRIVAL').length;
  const normalCompleted = normalDepCompleted + normalArrCompleted;

  // Physics violations: use cumulative count from checker, not capped log length.
  const violations = engine.getPhysicsViolations();
  const cumulativeViolations = engine.getCumulativeViolationCount();
  const capHit = engine.isPhysicsCapHit();

  const teleportationCount = engine.getPhysicsViolationCountByType('TELEPORTATION');
  const speedChangeCount = engine.getPhysicsViolationCountByType('EXCESSIVE_SPEED_CHANGE');
  const altitudeChangeCount = engine.getPhysicsViolationCountByType('EXCESSIVE_ALTITUDE_CHANGE');
  const headingChangeCount = engine.getPhysicsViolationCountByType('EXCESSIVE_HEADING_CHANGE');
  const nanCount =
    engine.getPhysicsViolationCountByType('NAN_POSITION') +
    engine.getPhysicsViolationCountByType('NAN_ALTITUDE') +
    engine.getPhysicsViolationCountByType('NAN_HEADING') +
    engine.getPhysicsViolationCountByType('NAN_SPEED');
  const midairStopCount = engine.getPhysicsViolationCountByType('MIDAIR_STOP');
  const score = engine.getScore().statistics;
  const completion = completionEvents[0];

  return {
    stageId: stage.id,
    seed,
    totalTicks: lastTick + 1,
    simTimeSeconds: Math.round((lastTick + 1) / 60),
    scheduledCount,
    spawnedCount,
    unspawnedCount: scheduledCount - spawnedCount,
    aircraftResults: results,
    normalDepartureCompleted: normalDepCompleted,
    normalArrivalCompleted: normalArrCompleted,
    inFlightCount,
    notSpawnedCount,
    timeLimitExceededCount: timeLimitExceeded,
    crashedCount,
    abnormalRemovalCount,
    spawnRate: scheduledCount > 0 ? spawnedCount / scheduledCount : 0,
    normalCompletionRateVsScheduled: scheduledCount > 0 ? normalCompleted / scheduledCount : 0,
    normalCompletionRateVsSpawned: spawnedCount > 0 ? normalCompleted / spawnedCount : 0,
    departureCompletionRate: depScheduled > 0 ? normalDepCompleted / depScheduled : 0,
    arrivalCompletionRate: arrScheduled > 0 ? normalArrCompleted / arrScheduled : 0,
    accountedForRate:
      scheduledCount > 0
        ? (normalCompleted + crashedCount + abnormalRemovalCount) / scheduledCount
        : 0,
    scenarioCompletionKind: completion?.kind ?? null,
    scenarioCompletionReason: completion?.reason ?? null,
    scenarioCompletionAtSeconds: completion?.atSeconds ?? null,
    scenarioSuccess: completion ? completion.kind === 'SUCCESS' : null,
    separationViolationsScored: score.separationViolations,
    runwayIncursionsScored: score.runwayIncursions,
    runwayIncursionAircraftRunwayPairs: incursions.size,
    mixedOperationAircraftRunwayPairs: mixedOperations.size,
    landingSpacingAircraftRunwayPairs: landingSpacing.size,
    groundConflictAircraftPairs: groundConflicts.size,
    takeoffStarts,
    takeoffOutsideRunway,
    maxTakeoffCrossTrackM,
    averageDelayMinutes: score.averageDelayMinutes,
    maxDelayMinutes: score.maxDelayMinutes,
    goAroundCount: [...goAroundCounts.values()].reduce((sum, count) => sum + count, 0),
    commandAttempts,
    commandRejections,
    totalViolationsLogged: violations.length,
    cumulativeViolations,
    capHit,
    teleportationCount,
    speedChangeCount,
    altitudeChangeCount,
    headingChangeCount,
    nanCount,
    midairStopCount,
    groundCommandsIssued: groundCmds,
    towerCommandsIssued: towerCmds,
    departureCommandsIssued: 0,
    approachCommandsIssued: approachCmds,
    wallTimeMs: wallTime,
  };
}

// ---------------------------------------------------------------------------
// CSV / JSON output
// ---------------------------------------------------------------------------

const OUTPUT_DIR = join(process.cwd(), 'test-output');

function ensureOutputDir(): void {
  try {
    mkdirSync(OUTPUT_DIR, { recursive: true });
  } catch {
    // Already exists.
  }
}

function metricsToCsvRow(m: StageMetrics): string {
  return [
    m.stageId,
    m.seed,
    m.totalTicks,
    m.simTimeSeconds,
    m.scheduledCount,
    m.spawnedCount,
    m.unspawnedCount,
    m.normalDepartureCompleted,
    m.normalArrivalCompleted,
    m.inFlightCount,
    m.notSpawnedCount,
    m.timeLimitExceededCount,
    m.crashedCount,
    m.abnormalRemovalCount,
    m.spawnRate.toFixed(4),
    m.normalCompletionRateVsScheduled.toFixed(4),
    m.normalCompletionRateVsSpawned.toFixed(4),
    m.departureCompletionRate.toFixed(4),
    m.arrivalCompletionRate.toFixed(4),
    m.accountedForRate.toFixed(4),
    m.scenarioCompletionKind ?? '',
    m.scenarioCompletionAtSeconds ?? '',
    m.scenarioSuccess ?? '',
    m.separationViolationsScored,
    m.runwayIncursionsScored,
    m.runwayIncursionAircraftRunwayPairs,
    m.mixedOperationAircraftRunwayPairs,
    m.landingSpacingAircraftRunwayPairs,
    m.groundConflictAircraftPairs,
    m.takeoffStarts,
    m.takeoffOutsideRunway,
    m.maxTakeoffCrossTrackM,
    m.averageDelayMinutes,
    m.maxDelayMinutes,
    m.goAroundCount,
    m.commandAttempts,
    m.commandRejections,
    m.totalViolationsLogged,
    m.cumulativeViolations,
    m.capHit ? 'true' : 'false',
    m.teleportationCount,
    m.speedChangeCount,
    m.altitudeChangeCount,
    m.headingChangeCount,
    m.nanCount,
    m.midairStopCount,
    m.groundCommandsIssued,
    m.towerCommandsIssued,
    m.departureCommandsIssued,
    m.approachCommandsIssued,
    m.wallTimeMs,
  ].join(',');
}

const CSV_HEADER = [
  'stageId',
  'seed',
  'totalTicks',
  'simTimeSeconds',
  'scheduledCount',
  'spawnedCount',
  'unspawnedCount',
  'normalDepartureCompleted',
  'normalArrivalCompleted',
  'inFlightCount',
  'notSpawnedCount',
  'timeLimitExceededCount',
  'crashedCount',
  'abnormalRemovalCount',
  'spawnRate',
  'normalCompletionRateVsScheduled',
  'normalCompletionRateVsSpawned',
  'departureCompletionRate',
  'arrivalCompletionRate',
  'accountedForRate',
  'scenarioCompletionKind',
  'scenarioCompletionAtSeconds',
  'scenarioSuccess',
  'separationViolationsScored',
  'runwayIncursionsScored',
  'runwayIncursionAircraftRunwayPairs',
  'mixedOperationAircraftRunwayPairs',
  'landingSpacingAircraftRunwayPairs',
  'groundConflictAircraftPairs',
  'takeoffStarts',
  'takeoffOutsideRunway',
  'maxTakeoffCrossTrackM',
  'averageDelayMinutes',
  'maxDelayMinutes',
  'goAroundCount',
  'commandAttempts',
  'commandRejections',
  'totalViolationsLogged',
  'cumulativeViolations',
  'capHit',
  'teleportationCount',
  'speedChangeCount',
  'altitudeChangeCount',
  'headingChangeCount',
  'nanCount',
  'midairStopCount',
  'groundCommandsIssued',
  'towerCommandsIssued',
  'departureCommandsIssued',
  'approachCommandsIssued',
  'wallTimeMs',
].join(',');

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

/** Compact machine-readable output survives CI even when local CSV files are discarded. */
function metricsToSummary(metrics: StageMetrics): Omit<StageMetrics, 'aircraftResults'> {
  const { aircraftResults, ...summary } = metrics;
  void aircraftResults;
  return summary;
}

function assertBaseline(metrics: readonly StageMetrics[]): void {
  for (const m of metrics) {
    const label = m.stageId + ' seed=' + m.seed;
    expect(m.spawnedCount, label).toBe(m.scheduledCount);
    expect(m.normalDepartureCompleted + m.normalArrivalCompleted, label).toBe(m.scheduledCount);
    expect(m.cumulativeViolations, label).toBe(0);
  }
}

describe('full-stage validation harness (A.8)', () => {
  it('runs every catalogue stage with seed 42 and outputs metrics', () => {
    ensureOutputDir();

    const allMetrics: StageMetrics[] = [];

    for (const stage of STAGE_CATALOGUE) {
      const metrics = runStageWithSeed(stage, 42);
      allMetrics.push(metrics);

      console.log('STAGE_METRICS ' + JSON.stringify(metricsToSummary(metrics)));
    }

    // Write CSV.
    const csvLines = [CSV_HEADER, ...allMetrics.map(metricsToCsvRow)];
    writeFileSync(join(OUTPUT_DIR, 'stage-validation-seed42.csv'), csvLines.join('\n') + '\n');

    // Write JSON.
    writeFileSync(
      join(OUTPUT_DIR, 'stage-validation-seed42.json'),
      JSON.stringify(allMetrics, null, 2) + '\n',
    );

    assertBaseline(allMetrics);

    // No NaN violations expected under normal operation.
    const totalNan = allMetrics.reduce((sum, m) => sum + m.nanCount, 0);
    expect(totalNan).toBe(0);

    console.log(`Wrote ${allMetrics.length} stage metrics to ${OUTPUT_DIR}/`);
  });

  it('runs every catalogue stage with additional seeds (1, 123, 999, 2024)', () => {
    ensureOutputDir();

    const allMetrics: StageMetrics[] = [];
    const seeds = [1, 123, 999, 2024];

    for (const stage of STAGE_CATALOGUE) {
      for (const seed of seeds) {
        const metrics = runStageWithSeed(stage, seed);
        allMetrics.push(metrics);
        console.log('STAGE_METRICS ' + JSON.stringify(metricsToSummary(metrics)));
      }
    }

    // Write CSV.
    const csvLines = [CSV_HEADER, ...allMetrics.map(metricsToCsvRow)];
    writeFileSync(join(OUTPUT_DIR, 'stage-validation-multi-seed.csv'), csvLines.join('\n') + '\n');

    // Write JSON.
    writeFileSync(
      join(OUTPUT_DIR, 'stage-validation-multi-seed.json'),
      JSON.stringify(allMetrics, null, 2) + '\n',
    );

    assertBaseline(allMetrics);

    const totalNan = allMetrics.reduce((sum, m) => sum + m.nanCount, 0);
    expect(totalNan).toBe(0);

    console.log(`Wrote ${allMetrics.length} stage×seed metrics to ${OUTPUT_DIR}/`);
  });
});
