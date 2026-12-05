/**
 * Tests for phraseology and the radio message queue.
 *
 * Phraseology is asserted against real ICAO wording because this game's core mechanic
 * is reading clearances correctly — "two seven right" instead of "thirty-four" is not
 * a cosmetic detail.
 */

import { describe, it, expect } from 'vitest';
import {
  buildMessage,
  MessageIdGenerator,
  RadioMessageQueue,
  type RadioMessage,
  type RadioPriority,
} from '../../src/core/radio/radio-message';
import {
  createInstructionPhrases,
  createPositionCallsigns,
  createReadbackPhrases,
  createRequestPhrases,
  expectedReadbackFor,
  speakAltitude,
  speakHeading,
  speakRunway,
  speakRunwayDesignation,
  speakSpeed,
  speakTaxiway,
  speakTaxiwayRoute,
  speakWind,
} from '../../src/core/radio/phraseology';
import { SAKURA_AIRPORT, getActiveRunway } from '../../src/core/airport/airport-data';
import { seconds } from '../../src/core/units/time';

const runway = getActiveRunway(SAKURA_AIRPORT);

describe('radio: spoken numbers', () => {
  it('reads a runway designation digit by digit', () => {
    expect(speakRunwayDesignation('34')).toBe('three four');
    expect(speakRunwayDesignation('09')).toBe('zero niner');
    expect(speakRunwayDesignation('18')).toBe('one eight');
  });

  it('reads a heading as three digits', () => {
    expect(speakHeading(90)).toBe('zero niner zero');
    expect(speakHeading(270)).toBe('two seven zero');
    expect(speakHeading(360)).toBe('zero zero zero');
  });

  it('reads an altitude in thousands', () => {
    expect(speakAltitude(5000)).toBe('five thousand feet');
    expect(speakAltitude(3000)).toBe('three thousand feet');
  });

  it('reads a flight level above eighteen thousand', () => {
    expect(speakAltitude(18000)).toContain('flight level');
    expect(speakAltitude(35000)).toContain('flight level');
  });

  it('reads a speed in knots', () => {
    expect(speakSpeed(250)).toBe('two five zero knots');
  });

  it('combines wind direction and speed', () => {
    expect(speakWind(270, 10)).toBe('wind two seven zero at one zero knots');
  });

  it('expands taxiway letters to the NATO alphabet', () => {
    expect(speakTaxiway('A')).toBe('Alpha');
    expect(speakTaxiway('B')).toBe('Bravo');
    expect(speakTaxiway('C')).toBe('Charlie');
    expect(speakTaxiway('H')).toBe('Hotel');
  });

  it('reads a numeric taxiway as letter then digit', () => {
    expect(speakTaxiway('B1')).toBe('Bravo one');
  });

  it('passes through an unknown taxiway name unchanged', () => {
    expect(speakTaxiway('Q9')).toBe('Quebec niner');
  });

  it('joins a taxi route with commas', () => {
    expect(speakTaxiwayRoute(['A', 'B'])).toBe('Alpha, Bravo');
  });

  it('reads the runway id including its L/R suffix', () => {
    // The shipped airport has no suffix, so this checks the bare form.
    expect(speakRunway(runway)).toBe('two seven');
  });

  it('appends left, right or center for a suffixed runway', () => {
    // The designation carries both the number and the suffix; overriding only the id
    // would test nothing about what is actually spoken.
    const rightRunway = { ...runway, designation: '34R' };
    expect(speakRunway(rightRunway)).toBe('three four right');

    const leftRunway = { ...runway, designation: '09L' };
    expect(speakRunway(leftRunway)).toBe('zero niner left');

    const centerRunway = { ...runway, designation: '27C' };
    expect(speakRunway(centerRunway)).toBe('two seven center');
  });

  it('ignores a stale id when the designation disagrees', () => {
    // Guards the bug where the base came from designation but the suffix from id.
    const inconsistent = { ...runway, id: 'RWY09L', designation: '27' };
    expect(speakRunway(inconsistent)).toBe('two seven');
  });
});

describe('radio: controller phrases', () => {
  const phrases = createInstructionPhrases();

  it('builds a pushback instruction', () => {
    expect(phrases.pushback('JAL123', 'LEFT')).toBe('JAL123, pushback approved, turn left');
  });

  it('builds a taxi instruction with a route', () => {
    const text = phrases.taxi('JAL123', 'holding point', runway, ['A', 'B']);
    expect(text).toContain('JAL123');
    expect(text).toContain('Alpha, Bravo');
  });

  it('builds a taxi instruction without a route', () => {
    const text = phrases.taxi('JAL123', 'holding point', runway, []);
    expect(text).not.toContain('via');
  });

  it('builds a hold short instruction', () => {
    expect(phrases.holdShort('JAL123', runway)).toContain('hold short of Runway two seven');
  });

  it('builds a takeoff clearance including wind', () => {
    const text = phrases.takeoff('JAL123', runway, 270, 10);
    expect(text).toContain('wind two seven zero at one zero knots');
    expect(text).toContain('cleared for takeoff');
  });

  it('builds a landing clearance including wind', () => {
    const text = phrases.landing('ANA456', runway, 270, 10);
    expect(text).toContain('cleared to land');
  });

  it('builds a go-around instruction', () => {
    expect(phrases.goAround('JAL789')).toBe('JAL789, go around');
  });

  it('builds heading, altitude and speed instructions', () => {
    expect(phrases.heading('JAL123', 270)).toContain('two seven zero');
    expect(phrases.altitude('JAL123', 5000, 'climb')).toContain('five thousand feet');
    expect(phrases.speed('JAL123', 250, 'reduce')).toContain('two five zero knots');
  });

  it('builds acknowledgement phrases', () => {
    expect(phrases.sayAgain('JAL123')).toBe('JAL123, say again');
    expect(phrases.roger('JAL123')).toBe('JAL123, roger');
    expect(phrases.wilco('JAL123')).toBe('JAL123, wilco');
  });

  it('always leads with the callsign', () => {
    // Every instruction must name who it is for; an unaddressed clearance is a real
    // hazard when two aircraft are on frequency.
    const texts = [
      phrases.pushback('JAL123', 'LEFT'),
      phrases.taxi('JAL123', 'holding point', runway, []),
      phrases.holdShort('JAL123', runway),
      phrases.takeoff('JAL123', runway, 270, 10),
      phrases.goAround('JAL123'),
    ];

    for (const text of texts) {
      expect(text.startsWith('JAL123')).toBe(true);
    }
  });
});

describe('radio: pilot request phrases', () => {
  const phrases = createRequestPhrases();

  it('builds a pushback request naming the position', () => {
    expect(phrases.pushbackRequest('Sakura Ground', 'JAL123')).toBe(
      'Sakura Ground, JAL123 requesting pushback',
    );
  });

  it('builds a taxi request', () => {
    const text = phrases.taxiRequest('Sakura Ground', 'JAL123', 'holding point', runway);
    expect(text).toContain('JAL123');
    expect(text).toContain('requesting taxi');
  });

  it('names the runway when no destination label is given', () => {
    const text = phrases.taxiRequest('Sakura Ground', 'JAL123', '', runway);
    expect(text).toContain('two seven');
  });

  it('builds a ready-for-departure call', () => {
    expect(phrases.readyForDeparture('JAL123')).toBe('JAL123 ready for departure');
  });

  it('builds an information request', () => {
    const text = phrases.informationRequest('Sakura Tower', 'JAL123', 'landing clearance');
    expect(text).toContain('request landing clearance');
  });

  it('builds position reports', () => {
    expect(phrases.vacatedRunway('JAL123', runway)).toContain('vacated Runway two seven');
    expect(phrases.reachingFinal('JAL123', runway)).toContain('short final');
  });
});

describe('radio: position callsigns', () => {
  const positions = createPositionCallsigns('Sakura International Airport');

  it('builds a callsign per position', () => {
    expect(positions.ground).toBe('Sakura International Airport Ground');
    expect(positions.tower).toBe('Sakura International Airport Tower');
    expect(positions.delivery).toContain('Delivery');
    expect(positions.departure).toContain('Departure');
    expect(positions.approach).toContain('Approach');
  });

  it('gives every position a distinct callsign', () => {
    const all = [
      positions.delivery,
      positions.ground,
      positions.tower,
      positions.departure,
      positions.approach,
    ];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('radio: readback expectations', () => {
  const phrases = createReadbackPhrases();

  it('expects a readback for takeoff clearance', () => {
    const text = expectedReadbackFor(
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      'JAL123',
      runway,
      phrases,
    );

    expect(text).toBe('JAL123, cleared for takeoff Runway two seven');
  });

  it('expects a readback for landing clearance', () => {
    const text = expectedReadbackFor(
      { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
      'ANA456',
      runway,
      phrases,
    );

    expect(text).toBe('ANA456, cleared to land Runway two seven');
  });

  it('expects no readback for a taxi clearance', () => {
    // MVP decision: only takeoff and landing require readback.
    const text = expectedReadbackFor(
      { type: 'TAXI', destination: 'holding point', routeNodeIds: [], issuedAt: seconds(0) },
      'JAL123',
      runway,
      phrases,
    );

    expect(text).toBeNull();
  });

  it('expects no readback for pushback or go-around', () => {
    expect(
      expectedReadbackFor(
        { type: 'PUSHBACK', direction: 'LEFT', issuedAt: seconds(0) },
        'JAL123',
        runway,
        phrases,
      ),
    ).toBeNull();

    expect(
      expectedReadbackFor({ type: 'GO_AROUND', issuedAt: seconds(0) }, 'JAL123', runway, phrases),
    ).toBeNull();
  });

  it('expects no readback when the runway is unknown', () => {
    expect(
      expectedReadbackFor(
        { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
        'JAL123',
        null,
        phrases,
      ),
    ).toBeNull();
  });
});

describe('radio: message queue ordering', () => {
  const makeMessage = (id: string, priority: RadioPriority, atSeconds: number): RadioMessage =>
    buildMessage(id, {
      type: 'CONTROLLER_INSTRUCTION',
      from: 'Tower',
      to: 'JAL123',
      text: `message ${id}`,
      atSeconds: seconds(atSeconds),
      priority,
    });

  it('delivers in insertion order when all are normal', () => {
    const queue = new RadioMessageQueue();

    queue.enqueue(makeMessage('A', 'NORMAL', 0));
    queue.enqueue(makeMessage('B', 'NORMAL', 1));
    queue.enqueue(makeMessage('C', 'NORMAL', 2));

    expect(queue.dequeue()?.id).toBe('A');
    expect(queue.dequeue()?.id).toBe('B');
    expect(queue.dequeue()?.id).toBe('C');
  });

  it('puts an emergency first regardless of arrival order', () => {
    const queue = new RadioMessageQueue();

    queue.enqueue(makeMessage('NORMAL_1', 'NORMAL', 0));
    queue.enqueue(makeMessage('EMERGENCY', 'EMERGENCY', 1));
    queue.enqueue(makeMessage('NORMAL_2', 'NORMAL', 2));

    expect(queue.dequeue()?.id).toBe('EMERGENCY');
    expect(queue.dequeue()?.id).toBe('NORMAL_1');
  });

  it('orders urgent ahead of normal but behind emergency', () => {
    const queue = new RadioMessageQueue();

    queue.enqueue(makeMessage('N1', 'NORMAL', 0));
    queue.enqueue(makeMessage('U1', 'URGENT', 1));
    queue.enqueue(makeMessage('E1', 'EMERGENCY', 2));
    queue.enqueue(makeMessage('N2', 'NORMAL', 3));

    expect(queue.dequeue()?.id).toBe('E1');
    expect(queue.dequeue()?.id).toBe('U1');
    expect(queue.dequeue()?.id).toBe('N1');
    expect(queue.dequeue()?.id).toBe('N2');
  });

  it('keeps several urgents in arrival order', () => {
    // The spec's sketch inserted each urgent before the first normal message, which
    // would reverse the order of successive urgents. This checks that does not happen.
    const queue = new RadioMessageQueue();

    queue.enqueue(makeMessage('U1', 'URGENT', 0));
    queue.enqueue(makeMessage('U2', 'URGENT', 1));
    queue.enqueue(makeMessage('U3', 'URGENT', 2));

    expect(queue.dequeue()?.id).toBe('U1');
    expect(queue.dequeue()?.id).toBe('U2');
    expect(queue.dequeue()?.id).toBe('U3');
  });

  it('keeps several emergencies in arrival order', () => {
    const queue = new RadioMessageQueue();

    queue.enqueue(makeMessage('E1', 'EMERGENCY', 0));
    queue.enqueue(makeMessage('E2', 'EMERGENCY', 1));

    expect(queue.dequeue()?.id).toBe('E1');
    expect(queue.dequeue()?.id).toBe('E2');
  });

  it('returns null when empty', () => {
    const queue = new RadioMessageQueue();

    expect(queue.dequeue()).toBeNull();
    expect(queue.peek()).toBeNull();
    expect(queue.isEmpty).toBe(true);
    expect(queue.pendingCount).toBe(0);
  });

  it('peeks without removing', () => {
    const queue = new RadioMessageQueue();
    queue.enqueue(makeMessage('A', 'NORMAL', 0));

    expect(queue.peek()?.id).toBe('A');
    expect(queue.peek()?.id).toBe('A');
    expect(queue.pendingCount).toBe(1);
  });

  it('reports pending messages in delivery order', () => {
    const queue = new RadioMessageQueue();

    queue.enqueue(makeMessage('N1', 'NORMAL', 0));
    queue.enqueue(makeMessage('E1', 'EMERGENCY', 1));

    expect(queue.getPending().map((m) => m.id)).toEqual(['E1', 'N1']);
    // Peeking must not consume.
    expect(queue.pendingCount).toBe(2);
  });

  it('clears everything', () => {
    const queue = new RadioMessageQueue();
    queue.enqueue(makeMessage('A', 'NORMAL', 0));
    queue.enqueue(makeMessage('B', 'URGENT', 1));

    queue.clear();

    expect(queue.isEmpty).toBe(true);
    expect(queue.getPending()).toEqual([]);
  });

  it('breaks same-priority ties on id when timestamps match', () => {
    const queue = new RadioMessageQueue();

    // Identical timestamps: order must still be deterministic.
    queue.enqueue(makeMessage('B', 'NORMAL', 5));
    queue.enqueue(makeMessage('A', 'NORMAL', 5));

    expect(queue.dequeue()?.id).toBe('A');
    expect(queue.dequeue()?.id).toBe('B');
  });
});

describe('radio: message construction', () => {
  it('defaults to normal priority and unacknowledged', () => {
    const message = buildMessage('MSG_1', {
      type: 'CONTROLLER_INSTRUCTION',
      from: 'Tower',
      to: 'JAL123',
      text: 'test',
      atSeconds: seconds(0),
    });

    expect(message.priority).toBe('NORMAL');
    expect(message.acknowledged).toBe(false);
  });

  it('carries an optional Japanese translation when supplied', () => {
    const message = buildMessage('MSG_1', {
      type: 'CONTROLLER_INSTRUCTION',
      from: 'Tower',
      to: 'JAL123',
      text: 'test',
      atSeconds: seconds(0),
      textJa: 'テスト',
    });

    expect(message.textJa).toBe('テスト');
  });

  it('omits the translation field when not supplied', () => {
    const message = buildMessage('MSG_1', {
      type: 'CONTROLLER_INSTRUCTION',
      from: 'Tower',
      to: 'JAL123',
      text: 'test',
      atSeconds: seconds(0),
    });

    // Under exactOptionalPropertyTypes the key should be absent, not undefined.
    expect('textJa' in message).toBe(false);
  });

  it('carries an aircraft id when supplied', () => {
    const message = buildMessage('MSG_1', {
      type: 'PILOT_REQUEST',
      from: 'JAL123',
      to: 'Tower',
      text: 'test',
      atSeconds: seconds(0),
      aircraftId: 'AC1',
    });

    expect(message.aircraftId).toBe('AC1');
  });
});

describe('radio: message id generator', () => {
  it('produces sequential ids', () => {
    const generator = new MessageIdGenerator();

    expect(generator.take()).toBe('MSG_1');
    expect(generator.take()).toBe('MSG_2');
    expect(generator.take()).toBe('MSG_3');
  });

  it('restarts from one after reset', () => {
    const generator = new MessageIdGenerator();

    generator.take();
    generator.take();
    generator.reset();

    expect(generator.take()).toBe('MSG_1');
  });

  it('never repeats an id within a run', () => {
    const generator = new MessageIdGenerator();
    const ids = new Set<string>();

    for (let i = 0; i < 100; i++) {
      ids.add(generator.take());
    }

    expect(ids.size).toBe(100);
  });
});
