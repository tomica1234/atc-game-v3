/**
 * Tests for the safety-finding display mapping.
 *
 * The panel renderers need a DOM, which this project's Node test environment does not
 * provide; the pure conversion function is what carries the logic, so that is tested here.
 */

import { describe, it, expect } from 'vitest';
import { findingToView } from '../../src/ui/panels';

const callsignOf = (id: string): string => `CS-${id}`;

describe('findingToView', () => {
  it('formats a ground conflict with distance and both callsigns', () => {
    const view = findingToView(
      { type: 'GROUND_CONFLICT', aircraft1: 'A1', aircraft2: 'A2', distanceMeters: 83.4 },
      callsignOf,
    );

    expect(view.type).toBe('GROUND_CONFLICT');
    expect(view.text).toContain('CS-A1');
    expect(view.text).toContain('CS-A2');
    expect(view.text).toContain('83m');
  });

  it('formats a separation violation with lateral and vertical distances', () => {
    const view = findingToView(
      {
        type: 'SEPARATION_VIOLATION',
        aircraft1: 'A1',
        aircraft2: 'A2',
        lateralDistanceNM: 2.34,
        verticalDistanceFT: 950,
      },
      callsignOf,
    );

    expect(view.text).toContain('2.3NM');
    expect(view.text).toContain('950ft');
  });

  it('formats a landing spacing violation with the gap in seconds', () => {
    const view = findingToView(
      { type: 'LANDING_SPACING_VIOLATION', aircraft1: 'A1', aircraft2: 'A2', spacingSeconds: 95 },
      callsignOf,
    );

    expect(view.text).toContain('95秒');
  });

  it('formats an unauthorized entry with the runway', () => {
    const view = findingToView(
      { type: 'UNAUTHORIZED_RUNWAY_ENTRY', aircraft1: 'A1', runway: 'RWY27' },
      callsignOf,
    );

    expect(view.text).toContain('RWY27');
  });

  it('falls back to a question mark for missing aircraft', () => {
    const view = findingToView({ type: 'SEPARATION_WARNING' }, callsignOf);

    expect(view.text).toContain('?');
  });

  it('handles an unknown finding type', () => {
    const view = findingToView({ type: 'SOMETHING_NEW' }, callsignOf);

    expect(view.type).toBe('UNKNOWN');
  });
});
