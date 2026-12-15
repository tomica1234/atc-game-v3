import { describe, expect, it } from 'vitest';
import { speakCallsign } from '../../src/core/radio/phraseology';
import { Tower, days } from '../../src/tower/operations';
import { radioReadback } from '../../src/tower/radio-phrases';

describe('Itami radio phraseology', () => {
  it('distinguishes a normal taxi hold from an emergency stop', () => {
    const tower = new Tower(days[0]!);
    const p = tower.planes[0]!;
    expect(tower.phrase(p, 'groundHold')).toBe('hold position');
    expect(radioReadback(tower, p, 'groundHold')).toBe('holding');
    expect(tower.phrase(p, 'resumeGround')).toBe('continue taxi');
    expect(tower.phrase(p, 'around')).toBe('go around');
  });

  it('keeps the marketing flight and filed callsign separate', () => {
    const tower = new Tower(days[0]!);
    const p = tower.planes.find((plane) => plane.id === 'JAL121')!;
    expect(p.operator).toBe('JLJ');
    expect(p.radioCallsign).toBe('JLJ121');
    expect(speakCallsign(p.radioCallsign!)).toBe('J Air one two one');
    expect(speakCallsign('JAL121')).toBe('Japan Air one two one');
    expect(speakCallsign('AKX209')).toBe('Alfa Wing two zero niner');
  });
});
