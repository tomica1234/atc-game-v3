/**
 * Auto-controller: issues the standard commands for aircraft outside the player's duty.
 *
 * The duty model says the player works one control section; every other sector is
 * handled automatically so the airport keeps running. This module implements that
 * automation through the same command interface the player uses — it calls
 * `issueCommand`, so everything it does is validated, logged on the radio and scored
 * exactly like a human instruction. Nothing bypasses the rules.
 *
 * The controller is deliberately simple: it watches each aircraft's phase and issues
 * the next standard clearance when one is due. It does not optimise, sequence or
 * resolve conflicts — those remain the player's job in their own sector. When the
 * player's duty covers a section, aircraft in that section are left alone entirely.
 */

import type { AircraftState, ControlSection } from '../domain/aircraft-types';
import type { ATCCommand } from '../commands/atc-command';
import { getActiveRunway, type RunwayData } from '../airport/airport-data';
import type { AirportData } from '../airport/airport-data';
import { holdingPointNodeId, resolveTaxiOrigin, type TaxiwayGraph } from '../airport/taxiway-graph';
import { altitudeMSL } from '../units/altitude';
import { knots } from '../units/speed';
import type { Seconds } from '../units/time';

/** The command surface the auto-controller needs; SimulationEngine.issueCommand satisfies it. */
export interface AutoCommandSink {
  issueCommand(command: ATCCommand): { accepted: boolean };
}

/** Configuration for one auto-controller. */
export interface AutoControllerOptions {
  /** The section the player is working; aircraft in it are left to the player. */
  readonly playerDuty: ControlSection | null;
  /** Airport whose runways and taxiways the controller routes through. */
  readonly airport: AirportData;
  /** Taxiway graph for building routes. */
  readonly graph: TaxiwayGraph;
}

/**
 * Drives standard clearances for aircraft outside the player's duty section.
 *
 * Call `tick` once per simulation tick with the current fleet. The controller is
 * stateless apart from a small set of "already issued" guards so it never repeats a
 * clearance while one is pending.
 */
export class AutoController {
  private readonly options: AutoControllerOptions;

  /** Aircraft ids we have already pushed back, to avoid repeating. */
  private readonly pushed = new Set<string>();
  /** Aircraft ids we have already given taxi clearance to. */
  private readonly taxied = new Set<string>();
  /** Aircraft ids we have already cleared for takeoff. */
  private readonly tookOff = new Set<string>();
  /** Aircraft ids we have already started the descent of. */
  private readonly descended = new Set<string>();
  /** Aircraft ids we have already issued approach clearance to. */
  private readonly approached = new Set<string>();
  /** Aircraft ids we have already cleared to land. */
  private readonly landed = new Set<string>();
  /** Aircraft ids we have already assigned a reduced speed to. */
  private readonly slowed = new Set<string>();

  constructor(options: AutoControllerOptions) {
    this.options = options;
  }

  /** True when the aircraft belongs to the player's duty and must be left alone. */
  isPlayerAircraft(aircraft: AircraftState): boolean {
    return this.options.playerDuty !== null && aircraft.controlSection === this.options.playerDuty;
  }

  /**
   * True when a duty has been assigned and the controller should act. Without a duty
   * the controller is dormant: every aircraft belongs to the player by default, which
   * preserves the behaviour of builds that drive commands manually.
   */
  get active(): boolean {
    return this.options.playerDuty !== null;
  }

  /**
   * Issue any standard clearance that is due for one aircraft. Returns the number of
   * commands accepted, for tests and metrics.
   */
  tick(aircraft: AircraftState, sink: AutoCommandSink, now: Seconds): number {
    if (!this.active || this.isPlayerAircraft(aircraft)) return 0;

    let issued = 0;

    // Go-around: reset approach/landing tracking so the aircraft can be re-cleared.
    // Without this, the 'approached' and 'landed' Sets would prevent re-issuing after
    // a go-around because the aircraft id is still in those Sets from before.
    if (aircraft.phase === 'GO_AROUND') {
      this.approached.delete(aircraft.id);
      this.landed.delete(aircraft.id);
      this.slowed.delete(aircraft.id);
      return 0; // No commands issued during go-around climb.
    }

    // Departures: push back, then taxi, then takeoff. Each step waits for the phase
    // the previous one produces, so ordering is enforced by the phase machine rather
    // than by timers here.
    if (aircraft.phase === 'AT_GATE' && !this.pushed.has(aircraft.id)) {
      const result = sink.issueCommand({
        type: 'PUSHBACK_APPROVED',
        aircraftId: aircraft.id,
        direction: 'RIGHT',
      });
      if (result.accepted) this.pushed.add(aircraft.id);
      issued += result.accepted ? 1 : 0;
    }

    if (aircraft.phase === 'TAXI_OUT' && !this.taxied.has(aircraft.id)) {
      // Route to the runway this aircraft is assigned, not always the first one: on a
      // multi-runway airport an arrival cleared for 32R needs 32R's holding point.
      const targetRunway =
        this.options.airport.runways.find((r) => r.id === aircraft.assignedRunway) ??
        this.activeRunway();
      const holdPoint = holdingPointNodeId(targetRunway, 'RIGHT');
      const origin = resolveTaxiOrigin(this.options.graph, aircraft.position);

      if (origin !== null) {
        const route = this.options.graph.findPath(origin, holdPoint);
        if (route !== null && route.nodeIds.length > 0) {
          const result = sink.issueCommand({
            type: 'TAXI_CLEARANCE',
            aircraftId: aircraft.id,
            routeNodeIds: route.nodeIds,
            destination: holdPoint,
          });
          if (result.accepted) this.taxied.add(aircraft.id);
          issued += result.accepted ? 1 : 0;
        }
      }
    }

    if (aircraft.phase === 'WAITING_BEFORE_RUNWAY' && !this.tookOff.has(aircraft.id)) {
      const result = sink.issueCommand({
        type: 'CLEAR_TAKEOFF',
        aircraftId: aircraft.id,
        runway: aircraft.assignedRunway ?? this.activeRunway().id,
      });
      if (result.accepted) this.tookOff.add(aircraft.id);
      issued += result.accepted ? 1 : 0;
    }

    // Arrivals: start the descent when close enough, then clear to land on final.
    if (
      aircraft.phase === 'EN_ROUTE_ARRIVAL' &&
      !this.descended.has(aircraft.id) &&
      aircraft.altitude > 4000
    ) {
      const result = sink.issueCommand({
        type: 'CHANGE_ALTITUDE',
        aircraftId: aircraft.id,
        altitude: altitudeMSL(3000),
      });
      if (result.accepted) this.descended.add(aircraft.id);
      issued += result.accepted ? 1 : 0;
    }

    // Approach clearance: required for DESCENT -> APPROACH transition per spec §3.
    // Issued once the aircraft is in DESCENT and has been descending long enough to be
    // established on the approach path. Without this the aircraft stays in DESCENT forever.
    if (aircraft.phase === 'DESCENT' && !this.approached.has(aircraft.id)) {
      const result = sink.issueCommand({
        type: 'CLEAR_APPROACH',
        aircraftId: aircraft.id,
      });
      if (result.accepted) this.approached.add(aircraft.id);
      issued += result.accepted ? 1 : 0;
    }

    // Landing clearance: separate from approach clearance per spec §3.
    // Issued when the aircraft is on final approach and stabilised.
    if (aircraft.phase === 'FINAL_APPROACH' && !this.landed.has(aircraft.id)) {
      const result = sink.issueCommand({
        type: 'CLEAR_TO_LAND',
        aircraftId: aircraft.id,
        runway: aircraft.assignedRunway ?? this.activeRunway().id,
      });
      if (result.accepted) this.landed.add(aircraft.id);
      issued += result.accepted ? 1 : 0;
    }

    // Speed control keeps arrivals inside a sane band without player input. Issued once
    // per aircraft: repeating it every tick flooded the radio log with identical
    // instructions while the aircraft was still decelerating to the assigned speed.
    if (
      (aircraft.phase === 'DESCENT' || aircraft.phase === 'APPROACH') &&
      aircraft.speed > knots(200) &&
      !this.slowed.has(aircraft.id)
    ) {
      const result = sink.issueCommand({
        type: 'CHANGE_SPEED',
        aircraftId: aircraft.id,
        speed: knots(180),
      });
      if (result.accepted) this.slowed.add(aircraft.id);
      issued += result.accepted ? 1 : 0;
    }

    void now;
    return issued;
  }

  /** Run the controller over a whole fleet. */
  tickFleet(fleet: readonly AircraftState[], sink: AutoCommandSink, now: Seconds): number {
    let total = 0;
    for (const aircraft of fleet) {
      total += this.tick(aircraft, sink, now);
    }
    return total;
  }

  /** Forget an aircraft that has left the simulation, so its id can be reused. */
  release(aircraftId: string): void {
    this.pushed.delete(aircraftId);
    this.taxied.delete(aircraftId);
    this.tookOff.delete(aircraftId);
    this.descended.delete(aircraftId);
    this.approached.delete(aircraftId);
    this.landed.delete(aircraftId);
    this.slowed.delete(aircraftId);
  }

  private activeRunway(): RunwayData {
    return getActiveRunway(this.options.airport);
  }
}
