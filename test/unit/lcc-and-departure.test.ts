import * as T from 'three';
import { afterEach, describe, expect, test } from 'vitest';
import { getAircraftDefinition } from '../../src/content/aircraft/catalog';
import { selectAirport } from '../../src/content/airports/kansai';
import { speakCallsign } from '../../src/core/radio/phraseology';
import { computeScoreBreakdown } from '../../src/tower/achievements';
import { pose } from '../../src/tower/itami';
import { Tower, days, timing } from '../../src/tower/operations';
import { liveryForCallsign, viewerAircraftParts } from '../../src/tower/real-aircraft';

afterEach(() => {
  selectAirport('ITM');
});

describe('Airbus A320 & Japan/Korea/Asia LCC livery and telephony suite', () => {
  test('registers A320 airframe dimensions and maps all 12 A320/B738 LCC & value liveries', () => {
    const a320 = getAircraftDefinition('A320');
    expect(a320.name).toBe('A320-200');
    expect(a320.length).toBeCloseTo(37.6, 1);
    expect(a320.span).toBeCloseTo(34.1, 1);

    // A320 LCC & domestic fleet
    expect(liveryForCallsign('MM701', 'A320')).toBe('APJ');
    expect(liveryForCallsign('APJ211', 'A320')).toBe('APJ');
    expect(liveryForCallsign('GK230', 'A320')).toBe('JST');
    expect(liveryForCallsign('JST513', 'A320')).toBe('JST');
    expect(liveryForCallsign('VJ938', 'A320')).toBe('VJC');
    expect(liveryForCallsign('VJC958', 'A320')).toBe('VJC');
    expect(liveryForCallsign('SFJ024', 'A320')).toBe('SFJ');
    expect(liveryForCallsign('7G44', 'A320')).toBe('SFJ');
    expect(liveryForCallsign('CEB512', 'A320')).toBe('CEB');
    expect(liveryForCallsign('5J544', 'A320')).toBe('CEB');
    expect(liveryForCallsign('ANA1712', 'A320')).toBe('ANA');

    // B738 LCC & regional value carriers
    expect(liveryForCallsign('SKY008', 'B738')).toBe('SKY');
    expect(liveryForCallsign('BC503', 'B738')).toBe('SKY');
    expect(liveryForCallsign('SNJ065', 'B738')).toBe('SNJ');
    expect(liveryForCallsign('6J68', 'B738')).toBe('SNJ');
    expect(liveryForCallsign('JJA1302', 'B738')).toBe('JJA');
    expect(liveryForCallsign('7C1402', 'B738')).toBe('JJA');
    expect(liveryForCallsign('TWB282', 'B738')).toBe('TWB');
    expect(liveryForCallsign('TW292', 'B738')).toBe('TWB');
    expect(liveryForCallsign('NU121', 'B738')).toBe('JTA');
    expect(liveryForCallsign('JTA057', 'B738')).toBe('JTA');
    expect(liveryForCallsign('KAL789', 'B738')).toBe('KAL');
  });

  test('expands ICAO radiotelephony callsigns for new LCC operators', () => {
    expect(speakCallsign('MM701')).toBe('Air Peach seven zero one');
    expect(speakCallsign('GK230')).toBe('Orange Liner two three zero');
    expect(speakCallsign('CEB512')).toBe('Cebu Air five one two');
    expect(speakCallsign('5J544')).toBe('Cebu Air five four four');
    expect(speakCallsign('JJA1302')).toBe('Jeju Air one three zero two');
    expect(speakCallsign('TWB282')).toBe('Tee Way two eight two');
    expect(speakCallsign('SFJ024')).toBe('Starflyer zero two four');
    expect(speakCallsign('SKY008')).toBe('Skymark zero zero eight');
    expect(speakCallsign('SNJ065')).toBe('Newsky zero six five');
    expect(speakCallsign('NU121')).toBe('Jai Ocean one two one');
  });

  test('collects retracted-wheel assemblies in viewerAircraftParts for gear-retracted wheel-well sealing', () => {
    const root = new T.Group();
    const leftWell = new T.Group();
    leftWell.name = 'retracted-wheel';
    const rightWell = new T.Group();
    rightWell.name = 'retracted-wheel';
    root.add(leftWell, rightWell);
    const parts = viewerAircraftParts(root);
    expect(parts.retractedWheels).toHaveLength(2);
  });
});

describe('Expanded ATC controls: Delivery clearance, Climb & Departure handoff, Vectors, Spot change, Expedite, FUK 34R crossing', () => {
  test('issues pre-departure IFR Delivery clearance (+15 pt) and Departure handoff (+25 pt) with C1-continuous 30-degree climb vector', () => {
    selectAirport('KIX');
    const game = new Tower(days[1]!);
    const peach = game.planes.find((p) => p.id === 'MM701')!;
    expect(peach.type).toBe('A320');
    expect(peach.squawk).toMatch(/^[1-6][0-7]{3}$/);
    expect(peach.sid).toBeTruthy();

    // Advance to MM701 release and issue IFR Delivery clearance before pushback
    game.advanceTo(peach.release);
    expect(game.options(peach)).toContain('clearance');
    expect(game.options(peach)).toContain('push');
    expect(game.phrase(peach, 'clearance')).toContain('cleared to Seoul Incheon via');
    expect(game.command(peach, 'clearance')).toBe(true);
    expect(peach.clearedDelivery).toBe(true);
    expect(game.deliveryBonus).toBe(15);
    expect(game.options(peach)).not.toContain('clearance');

    // Pushback -> taxi -> takeoff -> climb
    expect(game.command(peach, 'push')).toBe(true);
    game.advance(timing.push);
    expect(game.command(peach, 'taxiW2')).toBe(true);
    game.advance(timing.taxi);
    expect(game.command(peach, 'depart')).toBe(true);
    game.advance(timing.depart);
    expect(peach.phase).toBe('climb');
    expect(game.occupied(peach.strip)).toBeUndefined();
    expect(game.options(peach)).toEqual(['handoff', 'turnLeft', 'turnRight']);

    // Advance 4 seconds into climb and issue left 30-degree climb vector with zero position jump
    game.advance(4);
    const beforeTurn = pose(peach, game.time);
    expect(beforeTurn.alt).toBeGreaterThan(20);
    expect(game.command(peach, 'turnLeft')).toBe(true);
    const afterTurn = pose(peach, game.time);
    expect(
      Math.hypot(
        beforeTurn.x - afterTurn.x,
        beforeTurn.z - afterTurn.z,
        beforeTurn.alt - afterTurn.alt,
      ),
    ).toBeLessThan(1e-6);

    // Advance 18s to complete smooth 30-degree turn and verify lateral displacement & wings-level rollout
    const straightZ = beforeTurn.z;
    game.advance(18);
    const turned = pose(peach, game.time);
    expect(Math.abs(turned.z - straightZ)).toBeGreaterThan(300);
    expect(Math.abs(turned.bank)).toBeLessThan(1e-4);

    // Handoff to Kansai Departure on 119.2 awards +25 pt and completes immediately
    expect(game.phrase(peach, 'handoff')).toContain(
      'contact Kansai Departure on one one niner decimal two',
    );
    expect(game.command(peach, 'handoff')).toBe(true);
    expect(peach.phase).toBe('done');
    expect(game.handoffBonus).toBe(25);
    expect(computeScoreBreakdown(game).procedureBonus).toBe(40);
  });

  test('supports expedite rollout without teleportation and arrival spot reassignment', () => {
    const game = new Tower(days[0]!);
    const arr = game.planes.find((p) => p.arriving)!;
    game.advanceTo(arr.eta - 180);
    expect(game.command(arr, 'clear')).toBe(true);
    game.advanceTo(arr.eta + 6);
    expect(arr.phase).toBe('land');
    expect(game.options(arr)).toContain('expedite');

    const beforeExp = pose(arr, game.time);
    const endBefore = arr.end;
    expect(game.command(arr, 'expedite')).toBe(true);
    const afterExp = pose(arr, game.time);
    expect(Math.hypot(beforeExp.x - afterExp.x, beforeExp.z - afterExp.z)).toBeLessThan(1e-7);
    expect(arr.end).toBeLessThan(endBefore - 10);

    // Finish rollout into exit and reassign arrival stand
    game.advanceTo(arr.end + 0.1);
    expect(arr.phase).toBe('exit');
    expect(game.options(arr)).toContain('spotChange');
    const oldSpot = arr.spot;
    const exitPoseBefore = pose(arr, game.time);
    expect(game.command(arr, 'spotChange')).toBe(true);
    expect(arr.spot).not.toBe(oldSpot);
    const exitPoseAfter = pose(arr, game.time);
    expect(
      Math.hypot(exitPoseBefore.x - exitPoseAfter.x, exitPoseBefore.z - exitPoseAfter.z),
    ).toBeLessThan(1e-7);
  });

  test('offers Fukuoka 34L Domestic arrivals both central C2 34R crossing and perimeter bypass', () => {
    selectAirport('FUK');
    const game = new Tower(days[0]!);
    const domArr = game.planes.find((p) => p.arriving && p.id === 'ANA241')!;
    expect(domArr.spot).toBeLessThan(40);
    expect(domArr.strip).toBe('32L');

    game.advanceTo(domArr.eta - 180);
    expect(game.command(domArr, 'clear')).toBe(true);
    game.advanceTo(domArr.eta + timing.land + 0.5);
    expect(domArr.phase).toBe('returnWait');
    expect(game.options(domArr)).toContain('cross');
    expect(game.options(domArr)).toContain('far');
    expect(game.phrase(domArr, 'cross')).toContain('cross runway three four right at Charlie two');
    expect(game.phrase(domArr, 'far')).toContain('via perimeter taxiway');

    // Verify perimeter bypass starts from exact C2 holding position with zero jump
    const holdPose = pose(domArr, game.time);
    expect(game.command(domArr, 'far')).toBe(true);
    expect(domArr.phase).toBe('park');
    expect(domArr.perimeterBypass).toBe(true);
    const bypassStartPose = pose(domArr, game.time);
    expect(Math.hypot(holdPose.x - bypassStartPose.x, holdPose.z - bypassStartPose.z)).toBeLessThan(
      1e-5,
    );
  });
});
