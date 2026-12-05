import { describe, it, expect } from 'vitest';

import {
  achievableTurnRate,
  accelerationLimitForPhase,
  checkTouchdown,
  clampAltitude,
  glidePathAltitude,
  glidePathVerticalRate,
  hasReachedTargetHeading,
  isStopped,
  shortestDiff,
  turnRadius,
  updateGroundTurn,
  updateHeadingDuringTurn,
  updateHorizontalPosition,
  updateSpeed,
  updateVerticalSpeed,
  ALTITUDE_CAPTURE_BAND_FT,
  HEADING_TOLERANCE_DEG,
} from '../../src/core/physics/flight-model';

import { A320_PROFILE, B777_PROFILE } from '../../src/core/domain/performance-profile';
import { degrees, normalizeHeading } from '../../src/core/units/angle';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { position } from '../../src/core/math/vector2d';
import { FIXED_DT } from '../../src/core/clock/constants';

describe('physics: flight model', () => {
  describe('speed control', () => {
    it('holds the current speed when no target is set', () => {
      const result = updateSpeed(knots(200), null, 'EN_ROUTE_DEPARTURE', A320_PROFILE, FIXED_DT);
      expect(result).toBe(knots(200));
    });

    it('accelerates toward the target at a rate-limited pace', () => {
      // In-flight limit is 1.5 m/s², so one tick can change speed by ~0.025 m/s.
      const result = updateSpeed(
        knots(200),
        knots(300),
        'EN_ROUTE_DEPARTURE',
        A320_PROFILE,
        FIXED_DT,
      );

      expect(result).toBeGreaterThan(knots(200));
      expect(result).toBeLessThan(knots(201));
    });

    it('decelerates toward a lower target', () => {
      const result = updateSpeed(
        knots(300),
        knots(200),
        'EN_ROUTE_DEPARTURE',
        A320_PROFILE,
        FIXED_DT,
      );

      expect(result).toBeLessThan(knots(300));
      expect(result).toBeGreaterThan(knots(299));
    });

    it('snaps exactly onto the target when within one step', () => {
      // A tiny gap must close completely rather than oscillate around the target.
      const result = updateSpeed(
        knots(200),
        knots(200.01),
        'EN_ROUTE_DEPARTURE',
        A320_PROFILE,
        FIXED_DT,
      );
      expect(result).toBe(knots(200.01));
    });

    it('uses the type-specific acceleration during the takeoff roll', () => {
      const limit = accelerationLimitForPhase('TAKEOFF_ROLL', A320_PROFILE);
      expect(limit).toBe(A320_PROFILE.takeoff.accelerationRate);

      // The same tick produces a larger change than in flight.
      const onRunway = updateSpeed(knots(0), knots(150), 'TAKEOFF_ROLL', A320_PROFILE, 1);
      const inFlight = updateSpeed(knots(0), knots(150), 'EN_ROUTE_DEPARTURE', A320_PROFILE, 1);

      expect(onRunway).toBeGreaterThan(inFlight);
    });

    it('uses a firmer deceleration during the landing roll', () => {
      const limit = accelerationLimitForPhase('LANDING_ROLL', A320_PROFILE);
      expect(limit).toBe(4.0);
    });

    it('never exceeds Vne regardless of the commanded target', () => {
      // Command an absurd speed; the physical limit must still bind.
      const result = updateSpeed(knots(300), knots(500), 'EN_ROUTE_DEPARTURE', A320_PROFILE, 10);
      expect(result).toBeLessThanOrEqual(A320_PROFILE.vneMax);
    });

    it('never produces a negative speed', () => {
      const result = updateSpeed(knots(10), knots(0), 'LANDING_ROLL', A320_PROFILE, 1000);
      expect(result).toBeGreaterThanOrEqual(0);
    });

    it('reaches the target in a bounded number of ticks', () => {
      // 100 kt of acceleration at 1.5 m/s² is about 34 m/s, so ~2040 ticks.
      let speed = knots(150);
      const target = knots(250);

      for (let i = 0; i < 5000 && speed !== target; i++) {
        speed = updateSpeed(speed, target, 'EN_ROUTE_DEPARTURE', A320_PROFILE, FIXED_DT);
      }

      expect(speed).toBe(target);
    });
  });

  describe('vertical movement', () => {
    it('levels off when no target altitude is set', () => {
      const result = updateVerticalSpeed(
        altitudeMSL(10000),
        null,
        'EN_ROUTE_DEPARTURE',
        A320_PROFILE,
        FIXED_DT,
      );

      expect(result.newAltitude).toBe(altitudeMSL(10000));
      expect(result.verticalSpeed).toBe(verticalSpeedFPM(0));
    });

    it('climbs at the initial climb rate during initial climb', () => {
      const result = updateVerticalSpeed(
        altitudeMSL(1000),
        altitudeMSL(6000),
        'INITIAL_CLIMB',
        A320_PROFILE,
        1,
      );

      // 1800 fpm is 30 ft per second, so one second of climb gains 30 ft.
      expect(result.newAltitude).toBeCloseTo(altitudeMSL(1030), 6);
      expect(result.verticalSpeed).toBe(A320_PROFILE.climb.initialRate);
    });

    it('gains exactly the profile rate over one minute', () => {
      const result = updateVerticalSpeed(
        altitudeMSL(1000),
        altitudeMSL(60000),
        'INITIAL_CLIMB',
        A320_PROFILE,
        60,
      );

      expect(result.newAltitude).toBeCloseTo(altitudeMSL(1000 + 1800), 6);
    });

    it('descends at a negative rate on approach', () => {
      const result = updateVerticalSpeed(
        altitudeMSL(6000),
        altitudeMSL(1000),
        'APPROACH',
        A320_PROFILE,
        1,
      );

      expect(result.newAltitude).toBeLessThan(altitudeMSL(6000));
      expect(result.verticalSpeed).toBeLessThan(verticalSpeedFPM(0));
    });

    it('eases the rate near the target to avoid overshoot', () => {
      // 50 ft from target is inside the capture band.
      const result = updateVerticalSpeed(
        altitudeMSL(5950),
        altitudeMSL(6000),
        'EN_ROUTE_DEPARTURE',
        A320_PROFILE,
        1,
      );

      expect(Math.abs(result.verticalSpeed)).toBe(verticalSpeedFPM(500));
    });

    it('captures the target exactly rather than oscillating around it', () => {
      let altitude = altitudeMSL(0);
      const target = altitudeMSL(1000);

      for (let i = 0; i < 20000 && altitude !== target; i++) {
        const result = updateVerticalSpeed(
          altitude,
          target,
          'EN_ROUTE_DEPARTURE',
          A320_PROFILE,
          FIXED_DT,
        );
        altitude = result.newAltitude;
      }

      // The capture band guarantees convergence without hunting across the target.
      expect(Math.abs(altitude - target)).toBeLessThan(ALTITUDE_CAPTURE_BAND_FT);
    });

    it('clamps altitude to a non-negative floor on the ground', () => {
      const result = updateVerticalSpeed(
        altitudeMSL(10),
        altitudeMSL(0),
        'LANDING_ROLL',
        A320_PROFILE,
        1,
      );
      expect(result.newAltitude).toBeGreaterThanOrEqual(altitudeMSL(0));
    });
  });

  describe('turn dynamics', () => {
    it('holds heading when no target is set', () => {
      const result = updateHeadingDuringTurn(degrees(90), null, knots(250), A320_PROFILE, FIXED_DT);
      expect(result).toBe(normalizeHeading(90));
    });

    it('turns toward the target heading in the shorter direction', () => {
      // 10° to 80°: turning right is 70°, left is 290°. Right must win.
      const result = updateHeadingDuringTurn(degrees(10), degrees(80), knots(250), A320_PROFILE, 1);
      expect(result).toBeGreaterThan(degrees(10));
      expect(result).toBeLessThan(degrees(80));
    });

    it('turns left when the target is counter-clockwise', () => {
      const result = updateHeadingDuringTurn(degrees(90), degrees(10), knots(250), A320_PROFILE, 1);
      expect(result).toBeLessThan(degrees(90));
    });

    it('changes heading by at most the standard rate over one tick', () => {
      // A 3°/s turn cannot move more than 3° in a second.
      const result = updateHeadingDuringTurn(degrees(0), degrees(180), knots(250), A320_PROFILE, 1);
      expect(Math.abs(result)).toBeLessThanOrEqual(3.0001);
    });

    it('limits turn rate by maximum bank angle at high speed', () => {
      // At 25° bank the achievable rate falls below standard rate as speed rises.
      const slow = achievableTurnRate(knots(200), A320_PROFILE);
      const fast = achievableTurnRate(knots(400), A320_PROFILE);

      expect(slow).toBeGreaterThan(fast);
      // Standard rate is attainable at the profile's reference speed.
      expect(slow).toBeCloseTo(3, 0);
    });

    it('returns a zero turn rate for a stationary aircraft', () => {
      expect(achievableTurnRate(knots(0), A320_PROFILE)).toBe(0);
    });

    it('holds heading when stationary even with a target set', () => {
      const result = updateHeadingDuringTurn(
        degrees(45),
        degrees(180),
        knots(0),
        A320_PROFILE,
        FIXED_DT,
      );
      expect(result).toBe(normalizeHeading(45));
    });

    it('converges on the target heading and stays there', () => {
      let heading = normalizeHeading(0);
      const target = degrees(90);

      for (let i = 0; i < 5000 && !hasReachedTargetHeading(heading, target); i++) {
        heading = updateHeadingDuringTurn(heading, target, knots(250), A320_PROFILE, FIXED_DT);
      }

      expect(hasReachedTargetHeading(heading, target)).toBe(true);
    });

    it('does not overshoot past the target heading', () => {
      // Start one degree short and let it run many ticks.
      let heading = normalizeHeading(89);
      const target = degrees(90);

      for (let i = 0; i < 600; i++) {
        heading = updateHeadingDuringTurn(heading, target, knots(250), A320_PROFILE, FIXED_DT);
      }

      // Should settle at or just before the target, never a full revolution past.
      expect(shortestDiff(target, heading)).toBeGreaterThanOrEqual(-HEADING_TOLERANCE_DEG - 0.001);
    });

    it('keeps heading within [0, 360)', () => {
      // Turn left through north repeatedly; the value must stay normalised.
      let heading = normalizeHeading(5);
      for (let i = 0; i < 200; i++) {
        heading = updateHeadingDuringTurn(
          heading,
          degrees(350),
          knots(250),
          A320_PROFILE,
          FIXED_DT,
        );
        expect(heading).toBeGreaterThanOrEqual(0);
        expect(heading).toBeLessThan(360);
      }
    });

    it('computes turn radius consistent with R = V²/(g·tan φ)', () => {
      // At 25° bank and 250 kt the radius should be a few kilometres.
      const radius = turnRadius(knots(250), 25);

      expect(radius).toBeGreaterThan(1000);
      expect(radius).toBeLessThan(10000);

      // Doubling speed quadruples the radius at a fixed bank angle.
      const doubled = turnRadius(knots(500), 25);
      expect(doubled / radius).toBeCloseTo(4, 6);
    });

    it('returns an infinite radius for zero bank angle', () => {
      expect(turnRadius(knots(250), 0)).toBe(Number.POSITIVE_INFINITY);
    });
  });

  describe('heading arithmetic', () => {
    it('computes the shortest signed difference', () => {
      expect(shortestDiff(degrees(350), degrees(10))).toBeCloseTo(20, 9);
      expect(shortestDiff(degrees(10), degrees(350))).toBeCloseTo(-20, 9);
      expect(shortestDiff(degrees(0), degrees(180))).toBeCloseTo(180, 9);
    });

    it('detects heading arrival within tolerance', () => {
      expect(hasReachedTargetHeading(degrees(90), degrees(90.5))).toBe(true);
      expect(hasReachedTargetHeading(degrees(90), degrees(92))).toBe(false);
    });

    it('wraps correctly across north', () => {
      // 359° to 1° is a 2° gap, so it is outside the default 1° tolerance...
      expect(hasReachedTargetHeading(degrees(359), degrees(1))).toBe(false);
      // ...but within a wider one, proving the difference wrapped rather than
      // being computed as 358°.
      expect(hasReachedTargetHeading(degrees(359), degrees(1), 2)).toBe(true);
      expect(shortestDiff(degrees(359), degrees(1))).toBeCloseTo(2, 9);
    });
  });

  describe('horizontal movement', () => {
    it('moves north when heading is 0°', () => {
      const result = updateHorizontalPosition(position(0, 0), knots(100), normalizeHeading(0), 1);

      expect(result.x).toBeCloseTo(0, 6);
      expect(result.y).toBeGreaterThan(0);
    });

    it('moves east when heading is 90°', () => {
      const result = updateHorizontalPosition(position(0, 0), knots(100), normalizeHeading(90), 1);

      expect(result.x).toBeGreaterThan(0);
      expect(result.y).toBeCloseTo(0, 6);
    });

    it('moves south when heading is 180°', () => {
      const result = updateHorizontalPosition(position(0, 0), knots(100), normalizeHeading(180), 1);
      expect(result.y).toBeLessThan(0);
    });

    it('covers exactly one second of travel at the given speed', () => {
      // 100 kt for 60 s should be about 3086 m (100 * 0.5144 * 60).
      const result = updateHorizontalPosition(position(0, 0), knots(100), normalizeHeading(90), 60);
      expect(result.x).toBeCloseTo(3086.67, 0);
    });

    it('does not move when speed is zero', () => {
      const result = updateHorizontalPosition(
        position(100, 200),
        knots(0),
        normalizeHeading(45),
        FIXED_DT,
      );

      expect(result.x).toBeCloseTo(100, 9);
      expect(result.y).toBeCloseTo(200, 9);
    });

    it('preserves distance regardless of tick subdivision', () => {
      // One 60 s step must cover the same ground as 3600 one-second steps.
      const single = updateHorizontalPosition(position(0, 0), knots(240), normalizeHeading(90), 60);

      let subdivided = position(0, 0);
      for (let i = 0; i < 3600; i++) {
        subdivided = updateHorizontalPosition(
          subdivided,
          knots(240),
          normalizeHeading(90),
          FIXED_DT,
        );
      }

      expect(single.x).toBeCloseTo(subdivided.x, 6);
      expect(single.y).toBeCloseTo(subdivided.y, 6);
    });
  });

  describe('ground turning', () => {
    it('turns toward the taxiway bearing at a rate-limited pace', () => {
      const result = updateGroundTurn(normalizeHeading(0), normalizeHeading(90), A320_PROFILE, 1);

      // The ground limit is 15°/s for an A320.
      expect(result).toBeCloseTo(15, 6);
    });

    it('snaps onto the bearing when close enough', () => {
      const result = updateGroundTurn(normalizeHeading(88), normalizeHeading(90), A320_PROFILE, 1);
      expect(result).toBe(normalizeHeading(90));
    });

    it('turns left for a counter-clockwise bearing change', () => {
      const result = updateGroundTurn(normalizeHeading(90), normalizeHeading(0), A320_PROFILE, 1);
      expect(result).toBeCloseTo(75, 6);
    });

    it('uses the tighter ground rate for a regional jet', () => {
      // E190 has an 18°/s limit versus the A320's 15°/s.
      const e190 = { ...A320_PROFILE, ground: { ...A320_PROFILE.ground, maxTurnRateOnGround: 18 } };
      const result = updateGroundTurn(normalizeHeading(0), normalizeHeading(90), e190, 1);
      expect(result).toBeCloseTo(18, 6);
    });
  });

  describe('approach geometry', () => {
    it('computes a glide path altitude above the threshold', () => {
      // A 3° path descends roughly 318 ft per NM, so at 3 NM the aircraft is
      // about 955 ft above the threshold elevation.
      const threeNmMeters = 3 * 1852;
      const result = glidePathAltitude(threeNmMeters, altitudeMSL(100), 3.0);

      expect(result).toBeCloseTo(altitudeMSL(100 + 955), 0);
    });

    it('scales linearly with distance from the threshold', () => {
      const near = glidePathAltitude(1852, altitudeMSL(0), 3.0);
      const far = glidePathAltitude(2 * 1852, altitudeMSL(0), 3.0);

      expect(far).toBeCloseTo(near * 2, 6);
    });

    it('returns the threshold elevation at zero distance', () => {
      const result = glidePathAltitude(0, altitudeMSL(100), 3.0);
      expect(result).toBe(altitudeMSL(100));
    });

    it('produces a negative vertical rate on the glide path', () => {
      const rate = glidePathVerticalRate(knots(140), 3.0);
      expect(rate).toBeLessThan(verticalSpeedFPM(0));
    });

    it('requires a steeper descent at higher speed', () => {
      const slow = glidePathVerticalRate(knots(120), 3.0);
      const fast = glidePathVerticalRate(knots(180), 3.0);

      // More speed on the same slope means more feet per minute downward.
      expect(Math.abs(fast)).toBeGreaterThan(Math.abs(slow));
    });
  });

  describe('altitude clamping', () => {
    it('floors altitude at zero during the takeoff roll', () => {
      expect(clampAltitude(altitudeMSL(-50), 'TAKEOFF_ROLL')).toBe(altitudeMSL(0));
      expect(clampAltitude(altitudeMSL(100), 'TAKEOFF_ROLL')).toBe(altitudeMSL(100));
    });

    it('floors altitude at zero during the landing roll', () => {
      expect(clampAltitude(altitudeMSL(-20), 'LANDING_ROLL')).toBe(altitudeMSL(0));
    });

    it('leaves final approach altitude untouched so glide tracking owns it', () => {
      // Even a nonsensical value passes through: the glide path controller is
      // responsible, and clamping here would fight it.
      expect(clampAltitude(altitudeMSL(-30), 'FINAL_APPROACH')).toBe(altitudeMSL(-30));
    });

    it('caps airborne altitude at the service ceiling', () => {
      expect(clampAltitude(altitudeMSL(60000), 'EN_ROUTE_DEPARTURE')).toBe(altitudeMSL(45000));
    });

    it('floors airborne altitude at zero', () => {
      expect(clampAltitude(altitudeMSL(-100), 'DESCENT')).toBe(altitudeMSL(0));
    });

    it('passes a normal cruise altitude through unchanged', () => {
      expect(clampAltitude(altitudeMSL(35000), 'EN_ROUTE_DEPARTURE')).toBe(altitudeMSL(35000));
    });
  });

  describe('touchdown detection', () => {
    it('accepts a touchdown low over the runway with no climb', () => {
      expect(checkTouchdown(altitudeMSL(150), verticalSpeedFPM(-700), true, 100)).toBe(true);
    });

    it('rejects an aircraft still well above the ground', () => {
      expect(checkTouchdown(altitudeMSL(600), verticalSpeedFPM(-700), true, 100)).toBe(false);
    });

    it('rejects an aircraft not over the runway surface', () => {
      expect(checkTouchdown(altitudeMSL(150), verticalSpeedFPM(-700), false, 100)).toBe(false);
    });

    it('rejects an aircraft with a positive climb rate (bounce)', () => {
      // Low but climbing: must not be counted as landed.
      expect(checkTouchdown(altitudeMSL(120), verticalSpeedFPM(500), true, 100)).toBe(false);
    });

    it('accounts for field elevation when judging height above ground', () => {
      // A 300 ft airport with the aircraft at 350 MSL is only 50 ft AGL.
      expect(checkTouchdown(altitudeMSL(350), verticalSpeedFPM(-600), true, 300)).toBe(true);
      // The same MSL altitude at a sea-level field is far too high.
      expect(checkTouchdown(altitudeMSL(350), verticalSpeedFPM(-600), true, 0)).toBe(false);
    });
  });

  describe('stopped detection', () => {
    it('reports stopped below the threshold speed', () => {
      expect(isStopped(knots(0))).toBe(true);
      expect(isStopped(knots(4))).toBe(true);
      expect(isStopped(knots(20))).toBe(false);
    });
  });

  describe('aircraft type differences', () => {
    it('gives the heavy jet a wider turn radius than the regional jet', () => {
      const wide = turnRadius(knots(280), B777_PROFILE.turn.maxBankAngle);
      const regional = turnRadius(knots(240), A320_PROFILE.turn.maxBankAngle);

      expect(wide).toBeGreaterThan(regional);
    });

    it('gives the heavy jet a slower acceleration', () => {
      expect(B777_PROFILE.takeoff.accelerationRate).toBeLessThan(
        A320_PROFILE.takeoff.accelerationRate,
      );
    });
  });
});
