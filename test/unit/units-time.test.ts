import { describe, it, expect } from 'vitest';
import type { Seconds } from '../../src/core/units/time';
import {
  seconds,
  msToSeconds,
  secondsToMs,
  minutesToSeconds,
  secondsToMinutes,
  hoursToSeconds,
  formatClockTime,
} from '../../src/core/units/time';

describe('time units', () => {
  it('converts between milliseconds and seconds', () => {
    expect(msToSeconds(1000)).toBe(1);
    expect(secondsToMs(seconds(1))).toBe(1000);
    // One 60 Hz tick is exactly 1000/60 ms.
    expect(msToSeconds(1000 / 60)).toBeCloseTo(1 / 60, 12);
  });

  it('round-trips ms → s → ms', () => {
    for (const ms of [0, 1, 250, 1000, 16_667]) {
      expect(secondsToMs(msToSeconds(ms))).toBeCloseTo(ms, 9);
    }
  });

  it('converts between minutes and seconds', () => {
    expect(minutesToSeconds(3)).toBe(180);
    expect(secondsToMinutes(seconds(180))).toBe(3);
    // The 3-minute landing spacing minimum from SAFETY_SPEC.md.
    expect(minutesToSeconds(3)).toBe(180);
  });

  it('converts hours to seconds', () => {
    expect(hoursToSeconds(1)).toBe(3600);
    expect(hoursToSeconds(2.5)).toBe(9000);
  });

  describe('formatClockTime', () => {
    it('formats midnight as 00:00:00', () => {
      expect(formatClockTime(seconds(0))).toBe('00:00:00');
    });

    it('pads each component to two digits', () => {
      expect(formatClockTime(seconds(5))).toBe('00:00:05');
      expect(formatClockTime(seconds(65))).toBe('00:01:05');
      expect(formatClockTime(seconds(3661))).toBe('01:01:01');
    });

    it('formats a realistic scenario time', () => {
      // 14:32:15 into the day.
      const total = 14 * 3600 + 32 * 60 + 15;
      expect(formatClockTime(seconds(total))).toBe('14:32:15');
    });

    it('floors fractional seconds', () => {
      expect(formatClockTime(seconds(59.999))).toBe('00:00:59');
    });

    it('clamps negative input to zero rather than emitting a broken string', () => {
      expect(formatClockTime(seconds(-30))).toBe('00:00:00');
    });

    it('wraps at midnight for values beyond 24 hours', () => {
      // Scenario clocks are offsets from an arbitrary start, so wrapping is
      // expected; the important property is that it never throws.
      expect(formatClockTime(seconds(25 * 3600))).toBe('01:00:00');
    });
  });

  it('keeps the Seconds brand distinct from plain numbers', () => {
    // @ts-expect-error a raw number is not a branded Seconds value
    const wrong: Seconds = 60;
    expect(wrong).toBe(60);
  });
});
