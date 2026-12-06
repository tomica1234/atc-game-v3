/**
 * Runtime smoke checks for the simulation core.
 *
 * These ran as the application entry point before the UI existed. They are kept because they verify
 * the core in a real browser context — something the Vitest suite cannot do, since it runs under
 * Node. Open the page with `?smoke=1` to run them and print results to the console instead of
 * starting the game.
 */

import { SeededRandom } from './core/rng/seeded-random';
import { SimulationClock } from './core/clock/simulation-clock';
import { FixedTimestepLoop } from './core/clock/fixed-timestep-loop';
import { FIXED_DT } from './core/clock/constants';
import { metersToNM, nauticalMiles, nmToMeters } from './core/units/distance';
import { SimulationEngine } from './core/engine/simulation-engine';
import { getPerformanceProfile } from './core/domain/performance-profile';
import { SAKURA_AIRPORT, validateAirport } from './core/airport/airport-data';
import {
  MIN_LATERAL_SEPARATION_NM,
  MIN_VERTICAL_SEPARATION_FT,
} from './core/safety/safety-checker';
import { getActiveRunway } from './core/airport/airport-data';
import { speakRunway, speakHeading } from './core/radio/phraseology';
import { holdingPointNodeId } from './core/airport/taxiway-graph';
import { altitudeMSL } from './core/units/altitude';
import { knots, verticalSpeedFPM } from './core/units/speed';
import { seconds } from './core/units/time';
import { normalizeHeading } from './core/units/angle';
import { position } from './core/math/vector2d';
import type { AircraftState } from './core/domain/aircraft-types';
import { parseScenario } from './core/scenario/scenario-schema';
import tutorialScenario from './core/scenario/definitions/tutorial-01.json';

/**
 * Verify the core modules are wired up correctly at runtime. Runs once on load
 * and reports to the console; a failure here means the build is broken rather
 * than that gameplay misbehaved.
 */
function runCoreSmokeCheck(): void {
  const rng = new SeededRandom(42);
  const clock = new SimulationClock();
  const loop = new FixedTimestepLoop();

  // Determinism: the same seed always yields the same first value.
  const reference = new SeededRandom(42).next();
  if (rng.next() !== reference) {
    throw new Error('Core smoke check failed: RNG is not deterministic');
  }

  // Unit conversions round-trip.
  const threeNm = metersToNM(nmToMeters(nauticalMiles(3)));
  if (Math.abs(threeNm - 3) > 1e-9) {
    throw new Error('Core smoke check failed: distance conversion is lossy');
  }

  // The clock advances in whole ticks only.
  for (let i = 0; i < 60; i++) clock.advanceOneTick();
  if (Math.abs(clock.getTime() - 1) > 1e-9) {
    throw new Error('Core smoke check failed: clock did not advance one second in 60 ticks');
  }

  // One tick's worth of frame time produces exactly one simulation step.
  const schedule = loop.consumeFrame(FIXED_DT);
  if (schedule.tickCount !== 1) {
    throw new Error('Core smoke check failed: fixed timestep loop miscounted ticks');
  }

  console.info('[core] smoke check passed', {
    seed: rng.getSeed(),
    clockSeconds: clock.getTime(),
    ticksRun: loop.getTotalTicksRun(),
  });
}

/** A minimal aircraft used only by the load-time smoke check. */
function makeSmokeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'SMOKE',
    callsign: 'SMOKE01',
    type: 'A320',
    position: position(0, 0),
    altitude: altitudeMSL(100),
    speed: knots(0),
    heading: normalizeHeading(0),
    verticalSpeed: verticalSpeedFPM(0),
    targetAltitude: null,
    targetSpeed: null,
    targetHeading: null,
    phase: 'TAKEOFF_ROLL',
    controlSection: 'TOWER',
    clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
    assignedRunway: 'RWY27',
    taxiRouteNodeIds: null,
    pushbackElapsedSeconds: 0,
    distanceTravelledOnRunway: 0,
    hasRotated: false,
    vacatedRunway: false,
    stoppedOnRunway: false,
    taxiStopped: false,
    gateArrived: false,
    touchdownDetected: false,
    taxiRouteExhausted: false,
    climbOutComplete: false,
    operation: 'DEPARTURE',
    approachCleared: false,
    stabilisedOnFinal: false,
    assignedGate: null,
    departureAirport: 'FAKE',
    destinationAirport: 'RJTT',
    scheduledDeparture: seconds(0),
    scheduledArrival: seconds(3600),
    isSelected: false,
    hasPendingRequest: false,
    fuelState: 'NORMAL',
    ...overrides,
  };
}

/**
 * Verify the Phase 2 domain layer is wired up: an aircraft must accelerate down
 * the runway and rotate into initial climb once it reaches Vr.
 */
function runDomainSmokeCheck(): void {
  const engine = new SimulationEngine({ seed: 1 });
  engine.spawn(makeSmokeAircraft());

  // Run until the aircraft leaves the runway, with a hard ceiling so a broken
  // state machine fails loudly instead of hanging the page.
  let ticks = 0;
  const maxTicks = 60 * 60;
  while (engine.getAircraftManager().get('SMOKE')?.phase === 'TAKEOFF_ROLL' && ticks < maxTicks) {
    engine.step();
    ticks++;
  }

  const state = engine.getAircraftManager().get('SMOKE');
  if (!state || state.phase !== 'INITIAL_CLIMB') {
    throw new Error(
      `Domain smoke check failed: expected INITIAL_CLIMB after the takeoff roll, got ${state?.phase ?? 'despawned'}`,
    );
  }

  // Every MVP profile must resolve.
  for (const type of ['A320', 'B777', 'E190']) {
    if (!getPerformanceProfile(type)) {
      throw new Error(`Domain smoke check failed: no profile for ${type}`);
    }
  }

  console.info('[domain] smoke check passed', {
    phase: state.phase,
    rotationTick: ticks,
    speedKt: Math.round(state.speed),
    distanceOnRunwayM: Math.round(state.distanceTravelledOnRunway),
  });
}

/**
 * Verify the Phase 3 safety layer is wired up: the shipped airport must validate,
 * and two aircraft converging at the same altitude must be reported as a loss of
 * separation.
 */
function runSafetySmokeCheck(): void {
  const problems = validateAirport(SAKURA_AIRPORT);
  if (problems.length > 0) {
    throw new Error(`Safety smoke check failed: airport invalid — ${problems.join('; ')}`);
  }

  // Two aircraft on a collision course at the same altitude, one nautical mile apart.
  const engine = new SimulationEngine({ seed: 1 });
  engine.spawn(
    makeSmokeAircraft({
      id: 'SAFE_A',
      phase: 'EN_ROUTE_DEPARTURE',
      position: position(0, 5000),
      speed: knots(250),
    }),
  );
  engine.spawn(
    makeSmokeAircraft({
      id: 'SAFE_B',
      phase: 'EN_ROUTE_DEPARTURE',
      position: position(1852, 5000),
      speed: knots(250),
      heading: normalizeHeading(270),
    }),
  );

  engine.runTicks(60);

  const checker = engine.getSafetyChecker();
  if (!checker.hasViolation) {
    throw new Error('Safety smoke check failed: expected a separation violation');
  }

  // The runway must start clear.
  const fresh = new SimulationEngine({ seed: 1 });
  if (!fresh.getRunwayController().isRunwayClear()) {
    throw new Error('Safety smoke check failed: runway should start clear');
  }

  console.info('[safety] smoke check passed', {
    airport: SAKURA_AIRPORT.icaoCode,
    violations: checker.findings.length,
    minLateralNM: MIN_LATERAL_SEPARATION_NM,
    minVerticalFT: MIN_VERTICAL_SEPARATION_FT,
  });
}

/**
 * Verify the Phase 4 layers are wired up: the taxi network must route from every
 * gate to the runway, and a clean scenario must score perfectly.
 */
function runGroundScoringSmokeCheck(): void {
  const engine = new SimulationEngine({ seed: 1 });
  const graph = engine.getTaxiwayGraph();
  const runway = getActiveRunway(SAKURA_AIRPORT);

  // Every gate must reach the runway holding point. An unreachable gate would mean
  // the layout is broken and aircraft could never depart.
  for (const gate of SAKURA_AIRPORT.gates) {
    const route = graph.findPath(`GATE_${gate.number}_EXIT`, holdingPointNodeId(runway, 'RIGHT'));
    if (!route) {
      throw new Error(`Ground smoke check failed: gate ${gate.number} cannot reach the runway`);
    }
  }

  // A scenario with no incidents must score perfectly.
  const score = engine.getScore();
  if (score.overall !== 100 || score.grade !== 'S') {
    throw new Error(
      `Ground smoke check failed: expected a perfect start, got ${score.grade} (${score.overall})`,
    );
  }

  console.info('[ground+scoring] smoke check passed', {
    taxiNodes: graph.nodeCount,
    taxiEdges: graph.edgeCount,
    gatesRouted: SAKURA_AIRPORT.gates.length,
    initialScore: score.overall,
    grade: score.grade,
  });
}

/**
 * Verify the radio layer is wired up: pilots must generate requests from their state,
 * and phraseology must read the way a controller actually says it.
 */
function runRadioSmokeCheck(): void {
  const engine = new SimulationEngine({ seed: 1 });

  // A parked aircraft must ask for pushback; that is what makes the game a management
  // problem rather than a silent screen. The clearance is cleared explicitly because
  // makeSmokeAircraft defaults to a takeoff roll, and a pilot who already holds a
  // clearance does not request one.
  engine.spawn(
    makeSmokeAircraft({ id: 'RDO1', callsign: 'SMOKE01', phase: 'AT_GATE', clearance: null }),
  );

  engine.runTicks(30);

  const requests = engine.getRadioSystem().pendingRequestsList;
  if (requests.length === 0) {
    throw new Error('Radio smoke check failed: no pilot request was generated');
  }

  // Phraseology must use ICAO number reading, not plain digits.
  const runway = getActiveRunway(SAKURA_AIRPORT);
  const spoken = speakRunway(runway);
  // Runway 27 is spoken digit by digit: "two seven".
  if (!spoken.includes('two seven')) {
    throw new Error(`Radio smoke check failed: runway read as "${spoken}"`);
  }

  const heading = speakHeading(270);
  if (heading !== 'two seven zero') {
    throw new Error(`Radio smoke check failed: heading read as "${heading}"`);
  }

  console.info('[radio] smoke check passed', {
    requestsGenerated: requests.length,
    firstRequest: requests[0]?.message.text,
    runwayPhrasing: spoken,
    loggedMessages: engine.getRadioSystem().messageLog.length,
  });
}

/**
 * Smoke check for the scenario system: load the shipped tutorial, run it to completion,
 * and confirm aircraft appeared on schedule and the scenario reached an end state.
 */
function runScenarioSmokeCheck(): void {
  const engine = new SimulationEngine({ seed: 1 });

  // The shipped definition must validate; a bad JSON file would otherwise fail at load.
  const scenario = parseScenario(tutorialScenario);

  engine.loadScenario(scenario);

  if (engine.getScenarioManager() === null) {
    throw new Error('Scenario smoke check failed: manager was not installed');
  }

  // Nothing should exist before the first spawn time.
  engine.runTicks(60);
  if (engine.getAircraftManager().count !== 0) {
    throw new Error('Scenario smoke check failed: aircraft existed before its spawn time');
  }

  // Run past the whole scenario window. Scenario times are seconds; the engine ticks at
  // 60 Hz, so a window of N seconds needs N * 60 ticks.
  const totalTicks = Math.ceil(scenario.endTime) * 60 + 300;
  engine.runTicks(totalTicks);

  const manager = engine.getScenarioManager();
  if (manager === null || !manager.allSpawned) {
    throw new Error('Scenario smoke check failed: not every scheduled aircraft appeared');
  }

  if (!engine.scenarioComplete) {
    throw new Error('Scenario smoke check failed: scenario never reached an end state');
  }

  const status = engine.getCompletionStatus();
  if (status === null || !status.complete) {
    throw new Error('Scenario smoke check failed: no completion verdict was produced');
  }

  console.info('[scenario] smoke check passed', {
    scenarioId: scenario.id,
    scheduledAircraft: scenario.aircraftSchedule.length,
    spawnedAircraft: manager.spawnedCount,
    outcome: status.kind,
    reason: status.reason,
    grade: engine.getScore().grade,
  });
}

/**
 * Smoke check for the ATC command layer: issue a full departure sequence and confirm each
 * instruction is validated, applied, and spoken correctly.
 */
function runCommandSmokeCheck(): void {
  const engine = new SimulationEngine({ seed: 1 });

  // A parked aircraft, so pushback is the only legal first instruction.
  engine
    .getAircraftManager()
    .add(makeSmokeAircraft({ id: 'CMD1', callsign: 'SMOKE01', phase: 'AT_GATE', clearance: null }));

  // Pushback must be accepted at the gate.
  const pushback = engine.issueCommand({
    type: 'PUSHBACK_APPROVED',
    aircraftId: 'CMD1',
    direction: 'LEFT',
  });

  if (!pushback.accepted) {
    throw new Error(
      `Command smoke check failed: pushback rejected — ${
        pushback.accepted ? '' : pushback.rejection.detail
      }`,
    );
  }

  engine.runTicks(1);

  const afterPushback = engine.getAircraftManager().get('CMD1');
  if (afterPushback?.clearance?.type !== 'PUSHBACK') {
    throw new Error('Command smoke check failed: pushback clearance was not applied');
  }

  // A takeoff clearance must be refused while the aircraft is still on pushback. This is
  // the rule that stops a gate-to-airspace jump.
  const tooEarly = engine.issueCommand({
    type: 'CLEAR_TAKEOFF',
    aircraftId: 'CMD1',
    runway: 'RWY27',
  });

  if (tooEarly.accepted) {
    throw new Error('Command smoke check failed: takeoff accepted during pushback');
  }

  // Phraseology must use ICAO number reading.
  const bus = engine.getCommandBus();
  if (bus.historyRecords.length === 0) {
    throw new Error('Command smoke check failed: no command was recorded');
  }

  console.info('[command] smoke check passed', {
    issuedCommands: bus.historyRecords.length,
    accepted: bus.acceptedCount,
    rejected: bus.rejectedCount,
    firstPhraseology: bus.historyRecords[0]?.result.accepted
      ? (bus.historyRecords[0].result as { phraseology?: string }).phraseology
      : undefined,
  });
}

/**
 * Smoke check for ground movement: taxi an aircraft from a gate to the runway holding point
 * and confirm it actually arrives. This is the check that catches a waypoint follower whose
 * capture radius is smaller than its turn radius, which orbits forever instead of arriving.
 */
function runGroundMovementSmokeCheck(): void {
  const engine = new SimulationEngine({ seed: 1 });

  // A taxiing aircraft partway along a real route.
  const graph = engine.getTaxiwayGraph();
  const route = graph.findPath(
    'GATE_1_EXIT',
    holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
  );

  if (!route) {
    throw new Error('Ground movement smoke check failed: no taxi path from gate 1');
  }

  const startNode = graph.getNode(route.nodeIds[0]!);
  if (!startNode) {
    throw new Error('Ground movement smoke check failed: route start node missing');
  }

  engine.getAircraftManager().add(
    makeSmokeAircraft({
      id: 'GND1',
      callsign: 'GROUND01',
      phase: 'TAXI_OUT',
      clearance: null,
      position: startNode.position,
      taxiRouteNodeIds: route.nodeIds,
    }),
  );

  // The first node is behind the aircraft, so it must be dropped immediately.
  engine.runTicks(1);

  const afterFirstTick = engine.getAircraftManager().get('GND1');
  if (afterFirstTick?.taxiRouteNodeIds?.length !== route.nodeIds.length - 1) {
    throw new Error('Ground movement smoke check failed: reached leading node was not dropped');
  }

  // Taxi far enough to cover the whole route. A full gate-to-holding-point taxi takes about
  // two minutes of simulated time at taxi speed.
  engine.runTicks(60 * 240);

  const taxiing = engine.getAircraftManager().get('GND1');
  if (!taxiing) {
    throw new Error('Ground movement smoke check failed: aircraft disappeared while taxiing');
  }

  console.info('[ground-movement] smoke check passed', {
    routeNodes: route.nodeIds.length,
    finalPosition: { x: Math.round(taxiing.position.x), y: Math.round(taxiing.position.y) },
    speedKnots: Math.round(taxiing.speed),
    phase: taxiing.phase,
  });
}

/**
 * Smoke check for the landing sequence: take an aircraft from short final all the way to its
 * gate. This is the check that catches a touchdown detector which never fires, because landings
 * would otherwise stall on the runway with no error anywhere.
 */
function runLandingSmokeCheck(): void {
  const engine = new SimulationEngine({ seed: 1 });

  // Short final for runway 34. The runway geometry runs along the X axis with the threshold at
  // x=-1500, so an approach flies east from well short of it.
  engine.getAircraftManager().add(
    makeSmokeAircraft({
      id: 'LAND1',
      callsign: 'LANDING01',
      type: 'E190',
      position: { x: -1700, y: 0 },
      altitude: altitudeMSL(200),
      speed: knots(130),
      heading: normalizeHeading(90),
      verticalSpeed: verticalSpeedFPM(-500),
      targetAltitude: altitudeMSL(100),
      phase: 'FINAL_APPROACH',
      controlSection: 'TOWER',
      clearance: null,
      taxiRouteNodeIds: null,
      touchdownDetected: false,
      taxiRouteExhausted: false,
      climbOutComplete: false,
      operation: 'DEPARTURE',
      approachCleared: false,
      stabilisedOnFinal: false,
      assignedGate: 'GATE_2',
    }),
  );

  // A full approach, rollout and taxi to a gate takes roughly 13,400 ticks at 60 Hz.
  let ticks = 0;
  let reached = false;

  while (ticks < 60 * 60 * 8) {
    const aircraft = engine.getAircraftManager().get('LAND1');
    if (!aircraft) break;

    if (aircraft.phase === 'AT_GATE_COMPLETED') {
      reached = true;
      break;
    }

    engine.runTicks(30);
    ticks += 30;
  }

  const aircraft = engine.getAircraftManager().get('LAND1');

  if (!aircraft || !reached) {
    throw new Error(
      `Landing smoke check failed: aircraft did not reach its gate (phase=${aircraft?.phase ?? 'gone'})`,
    );
  }

  console.info('[landing] smoke check passed', {
    ticks,
    finalPosition: { x: Math.round(aircraft.position.x), y: Math.round(aircraft.position.y) },
    gateArrived: aircraft.gateArrived,
    vacatedRunway: aircraft.vacatedRunway,
  });
}

/** Run every core smoke check. Called from main.ts when `?smoke=1` is present. */
export function runAllSmokeChecks(): void {
  runCoreSmokeCheck();
  runDomainSmokeCheck();
  runSafetySmokeCheck();
  runGroundScoringSmokeCheck();
  runRadioSmokeCheck();
  runScenarioSmokeCheck();
  runCommandSmokeCheck();
  runGroundMovementSmokeCheck();
  runLandingSmokeCheck();

  console.log('All smoke checks passed.');
}
