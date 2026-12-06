import { describe, it, expect } from 'vitest';
import { setStripSectionFilter } from '../../src/ui/panels';

describe('strip section filter', () => {
  it('accepts every control section and ALL', () => {
    // The filter is module state; exercising each value proves the type accepts them.
    const sections = ['ALL', 'DELIVERY', 'GROUND', 'TOWER', 'DEPARTURE', 'APPROACH'] as const;

    for (const section of sections) {
      expect(() => setStripSectionFilter(section)).not.toThrow();
    }

    // Reset to a known state.
    setStripSectionFilter('ALL');
  });
});
