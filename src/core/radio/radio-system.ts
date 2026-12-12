/**
 * The radio system: message log, request generation and readback handling.
 *
 * This is the coordination point for everything in the radio layer. The engine calls
 * into it; it never calls back into the engine's internals beyond reading aircraft
 * state passed to it.
 *
 * Design note on ordering: requests are generated before readbacks are evaluated, so a
 * tick that both produces a new request and times out an old one emits them in that
 * order. That matches what a controller would experience — the new call arrives while
 * you are still dealing with the previous one.
 */

import type {
  AircraftId,
  AircraftState,
  Clearance,
  ControlSection,
} from '../domain/aircraft-types';
import type { AirportData, RunwayData } from '../airport/airport-data';
import type { Seconds } from '../units/time';
import type { SeededRandom } from '../rng/seeded-random';
import {
  buildMessage,
  isPilotTransmission,
  MessageIdGenerator,
  RadioMessageQueue,
  type LoggedMessage,
  type RadioMessage,
} from './radio-message';
import {
  createInstructionPhrases,
  createPositionCallsigns,
  createReadbackPhrases,
  createRequestPhrases,
  type InstructionPhrases,
  type PositionCallsigns,
  type ReadbackPhrases,
  type RequestPhrases,
} from './phraseology';
import {
  ReadbackSimulator,
  type PendingReadback,
  type ReadbackOutcome,
  type ReadbackResult,
} from './readback-simulator';
import { RequestGenerator, type PilotRequest } from './request-generator';
import { DEFAULT_SPEECH_OPTIONS, SilentSpeechOutput, type SpeechOutput } from './speech-output';

/** What the radio system produced during a tick. */
export interface RadioTickResult {
  /** New requests generated this tick. */
  readonly newRequests: readonly PilotRequest[];
  /** Readbacks that expired without a response. */
  readonly timeouts: readonly ReadbackOutcome[];
  /** Messages queued this tick. */
  readonly queuedMessages: readonly RadioMessage[];
}

/** Radio system options. */
export interface RadioSystemOptions {
  readonly airportName: string;
  readonly frequencies?: AirportData['frequencies'];
  readonly random: SeededRandom;
  readonly speech?: SpeechOutput;
  /** Wind for phraseology, in degrees and knots. */
  readonly windHeadingDegrees?: number;
  readonly windSpeedKnots?: number;
}

/** Default wind used when none is supplied. */
export const DEFAULT_WIND_HEADING_DEGREES = 270;
export const DEFAULT_WIND_SPEED_KNOTS = 10;

/** The radio system. */
export class RadioSystem {
  private readonly queue = new RadioMessageQueue();
  private readonly ids = new MessageIdGenerator();
  private readonly readbacks: ReadbackSimulator;
  private readonly requests: RequestGenerator;
  private readonly speech: SpeechOutput;

  /** Every message ever produced, in order. */
  private readonly log: LoggedMessage[] = [];
  private readonly reportedVacated = new Set<AircraftId>();

  /** Requests awaiting a controller response. */
  private readonly pendingRequests = new Map<AircraftId, PilotRequest>();

  private readonly phrases: InstructionPhrases;
  private readonly requestPhrases: RequestPhrases;
  private readonly readbackPhrases: ReadbackPhrases;
  private positions: PositionCallsigns;

  private windHeadingDegrees: number;
  private windSpeedKnots: number;

  constructor(options: RadioSystemOptions) {
    this.phrases = createInstructionPhrases();
    this.requestPhrases = createRequestPhrases();
    this.readbackPhrases = createReadbackPhrases();
    this.positions = createPositionCallsigns(options.airportName);
    this.setAirportName(options.airportName, options.frequencies);

    this.speech = options.speech ?? new SilentSpeechOutput(DEFAULT_SPEECH_OPTIONS);

    this.windHeadingDegrees = options.windHeadingDegrees ?? DEFAULT_WIND_HEADING_DEGREES;
    this.windSpeedKnots = options.windSpeedKnots ?? DEFAULT_WIND_SPEED_KNOTS;

    this.readbacks = new ReadbackSimulator({
      phrases: this.readbackPhrases,
      random: options.random,
    });

    this.requests = new RequestGenerator({
      phrases: this.requestPhrases,
      // A getter so an airport switch (setAirportName) is seen immediately; the
      // generator used to capture the object by value and kept the old callsigns.
      positions: () => this.positions,
      ids: this.ids,
    });
  }

  /** The full message log. */
  get messageLog(): readonly LoggedMessage[] {
    return [...this.log];
  }

  /** Messages awaiting delivery. */
  get pendingMessages(): readonly RadioMessage[] {
    return this.queue.getPending();
  }

  /** Number of messages awaiting delivery. */
  get pendingCount(): number {
    return this.queue.pendingCount;
  }

  /** Requests awaiting a controller response. */
  get pendingRequestsList(): readonly PilotRequest[] {
    return [...this.pendingRequests.values()];
  }

  /** The instruction phrase builder, for callers that need custom phrasing. */
  get instructionPhrases(): InstructionPhrases {
    return this.phrases;
  }

  /** Position callsigns for this airport. */
  get positionCallsigns(): PositionCallsigns {
    return this.positions;
  }

  /** Point the radio at a different airport (position callsigns derive from its name). */
  setAirportName(airportName: string, frequencies?: AirportData['frequencies']): void {
    const defaults = createPositionCallsigns(airportName);
    this.positions = {
      delivery: frequencies?.delivery?.name ?? defaults.delivery,
      ground: frequencies?.ground.name ?? defaults.ground,
      tower: frequencies?.tower.name ?? defaults.tower,
      approach: frequencies?.approach?.name ?? defaults.approach,
      departure: frequencies?.departure?.name ?? defaults.departure,
    };
  }

  /**
   * Apply the scenario's wind so clearance phraseology reports the actual conditions.
   *
   * The radio used to keep whatever wind it was constructed with, which for the engine meant the
   * default 270/10 regardless of what the scenario defined. Every takeoff and landing clearance
   * then read out a wind that did not match the weather on screen.
   */
  setWind(headingDegrees: number, speedKnots: number): void {
    this.windHeadingDegrees = headingDegrees;
    this.windSpeedKnots = speedKnots;
  }

  /** The readback simulator, for tests and inspection. */
  getReadbackSimulator(): ReadbackSimulator {
    return this.readbacks;
  }

  /** The speech output in use. */
  getSpeechOutput(): SpeechOutput {
    return this.speech;
  }

  /**
   * Advance the radio system one tick.
   *
   * Generates requests from aircraft state, evaluates readback timeouts, and drains
   * the queue into the log. Returns what changed so the engine can emit events.
   */
  tick(
    aircraft: readonly AircraftState[],
    runway: RunwayData | null,
    nowSeconds: Seconds,
    runways?: ReadonlyMap<string, RunwayData>,
  ): RadioTickResult {
    const newRequests: PilotRequest[] = [];

    // 1. Generate requests from current state.
    for (const state of aircraft) {
      const request = this.requests.considerAircraft(
        state,
        runways?.get(state.assignedRunway ?? '') ?? runway,
        nowSeconds,
      );
      if (!request) continue;

      newRequests.push(request);
      this.pendingRequests.set(request.aircraftId, request);
      this.enqueue(request.message);
    }

    // 2. Evaluate readback timeouts against simulation time.
    const timeouts = this.readbacks.checkTimeouts(nowSeconds);

    for (const outcome of timeouts) {
      if (outcome.kind !== 'TIMED_OUT') continue;

      // The controller repeats itself when a pilot goes silent.
      const repeat = buildMessage(this.ids.take(), {
        type: 'CONTROLLER_INSTRUCTION',
        from: this.positions.tower,
        to: outcome.callsign,
        text: `${outcome.callsign}, confirm cleared for ${describeClearance(outcome.clearanceType)}`,
        atSeconds: nowSeconds,
        priority: 'NORMAL',
        aircraftId: outcome.aircraftId,
      });

      this.enqueue(repeat);
    }

    return { newRequests, timeouts, queuedMessages: [] };
  }

  /**
   * Deliver pending messages into the log and speech output.
   *
   * Called after tick so that everything queued during the tick is delivered in order.
   */
  drainQueue(): readonly RadioMessage[] {
    const delivered: RadioMessage[] = [];

    while (!this.queue.isEmpty) {
      const message = this.queue.dequeue();
      if (!message) break;

      this.log.push({ message, acknowledged: false });
      this.speech.speak(message);
      delivered.push(message);
    }

    return delivered;
  }

  /** Queue a message for delivery. */
  enqueue(message: RadioMessage): void {
    this.queue.enqueue(message);
  }

  /**
   * Register that a clearance was issued and now expects a readback.
   *
   * Returns the pending readback, or null when this clearance needs none.
   */
  expectReadback(
    aircraftId: AircraftId,
    callsign: string,
    clearance: Clearance,
    runway: RunwayData | null,
    nowSeconds: Seconds,
  ): PendingReadback | null {
    return this.readbacks.expectReadback(aircraftId, callsign, clearance, runway, nowSeconds);
  }

  /** Process a pilot's readback response. */
  processReadback(
    aircraftId: AircraftId,
    receivedText: string,
    nowSeconds: Seconds,
  ): ReadbackResult {
    return this.readbacks.processResponse(aircraftId, receivedText, nowSeconds);
  }

  /** Mark a message as acknowledged by the player. */
  acknowledge(messageId: string): boolean {
    for (const entry of this.log) {
      if (entry.message.id === messageId) {
        entry.acknowledged = true;
        return true;
      }
    }

    // Also check pending, in case the message has not been delivered yet.
    const pending = this.queue.getPending().find((m) => m.id === messageId);
    if (pending) {
      // Pending messages are immutable, so acknowledgement is recorded on delivery.
      return false;
    }

    return false;
  }

  /** Unacknowledged messages in the log. */
  get unacknowledged(): readonly LoggedMessage[] {
    return this.log.filter((entry) => !entry.acknowledged);
  }

  /** Resolve a pending request, removing it from the list. */
  resolveRequest(aircraftId: AircraftId): PilotRequest | null {
    const request = this.pendingRequests.get(aircraftId) ?? null;
    if (request) this.pendingRequests.delete(aircraftId);
    return request;
  }

  deferPilotRequest(aircraftId: AircraftId, now: Seconds): void {
    const request = this.pendingRequests.get(aircraftId);
    if (request) this.requests.deferRetry(request, now);
  }

  requestRepeat(aircraftId: AircraftId, messageId: string, now: Seconds): boolean {
    let message: RadioMessage | undefined;
    for (let index = this.log.length - 1; index >= 0; index--) {
      const candidate = this.log[index]!.message;
      if (candidate.aircraftId === aircraftId && isPilotTransmission(candidate)) {
        message = candidate;
        break;
      }
    }
    if (message?.id !== messageId) return false;
    this.enqueue(
      this.buildInstruction(
        message.from,
        `${this.phrases.sayAgain(message.from)}.`,
        now,
        aircraftId,
        message.section,
        '直前の交信をもう一度送ってください。',
      ),
    );
    this.enqueue(
      buildMessage(this.ids.take(), {
        ...message,
        atSeconds: now,
        priority: 'NORMAL',
      }),
    );
    return true;
  }

  announceMissedApproach(aircraft: AircraftState, now: Seconds): void {
    this.resolveRequest(aircraft.id);
    this.enqueue(
      buildMessage(this.ids.take(), {
        type: 'PILOT_REPORT',
        from: aircraft.callsign,
        to: this.positions.tower,
        section: 'TOWER',
        aircraftId: aircraft.id,
        text: `Going around, ${aircraft.callsign}.`,
        textJa: '着陸許可が間に合わず、着陸をやり直します。',
        atSeconds: now,
        priority: 'URGENT',
      }),
    );
  }

  /** Build the takeoff clearance phrase, including current wind. */
  buildTakeoffPhrase(callsign: string, runway: RunwayData): string {
    return this.phrases.takeoff(callsign, runway, this.windHeadingDegrees, this.windSpeedKnots);
  }

  /** Build the landing clearance phrase, including current wind. */
  buildLandingPhrase(callsign: string, runway: RunwayData): string {
    return this.phrases.landing(callsign, runway, this.windHeadingDegrees, this.windSpeedKnots);
  }

  /** The wind used in clearance phraseology, in degrees and knots. */
  get wind(): { readonly headingDegrees: number; readonly speedKnots: number } {
    return {
      headingDegrees: this.windHeadingDegrees,
      speedKnots: this.windSpeedKnots,
    };
  }

  /** Build a controller instruction message. */
  buildInstruction(
    to: string,
    text: string,
    nowSeconds: Seconds,
    aircraftId?: AircraftId,
    section?: ControlSection,
    textJa?: string,
  ): RadioMessage {
    return buildMessage(this.ids.take(), {
      type: 'CONTROLLER_INSTRUCTION',
      from: this.station(section),
      to,
      text,
      ...(textJa !== undefined ? { textJa } : {}),
      atSeconds: nowSeconds,
      priority: 'NORMAL',
      ...(aircraftId !== undefined ? { aircraftId } : {}),
      ...(section !== undefined ? { section } : {}),
    });
  }

  buildPilotReadback(
    aircraft: AircraftState,
    text: string,
    nowSeconds: Seconds,
    textJa?: string,
    section = aircraft.controlSection,
  ): RadioMessage {
    return buildMessage(this.ids.take(), {
      type: 'PILOT_READBACK',
      from: aircraft.callsign,
      to: this.station(section),
      section,
      aircraftId: aircraft.id,
      text,
      atSeconds: nowSeconds,
      textJa: textJa ? `復唱 · ${textJa}` : '指示を復唱。',
    });
  }

  announceRunwayVacated(aircraft: AircraftState, runway: RunwayData, now: Seconds): void {
    if (this.reportedVacated.has(aircraft.id)) return;
    const report = this.requests.buildVacatedReport(aircraft, runway, now);
    if (!report) return;
    this.reportedVacated.add(aircraft.id);
    this.enqueue(report);
  }

  private station(section: ControlSection | undefined): string {
    switch (section) {
      case 'DELIVERY':
        return this.positions.delivery;
      case 'GROUND':
        return this.positions.ground;
      case 'APPROACH':
        return this.positions.approach;
      case 'DEPARTURE':
        return this.positions.departure;
      default:
        return this.positions.tower;
    }
  }

  /** Speak a message directly, bypassing the queue. */
  speakNow(message: RadioMessage): void {
    this.speech.speak(message);
  }

  /** Reset all radio state, for a new scenario. */
  reset(): void {
    this.queue.clear();
    this.ids.reset();
    this.readbacks.reset();
    this.requests.reset();
    this.log.length = 0;
    this.pendingRequests.clear();
    this.reportedVacated.clear();

    if (this.speech instanceof SilentSpeechOutput) {
      this.speech.clear();
    }
  }
}

/** Describe a clearance type for the "confirm cleared for X" prompt. */
function describeClearance(type: string): string {
  switch (type) {
    case 'TAKEOFF':
      return 'takeoff';
    case 'LANDING':
      return 'landing';
    default:
      return type.toLowerCase().replace(/_/g, ' ');
  }
}
