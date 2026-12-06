import { describe, it, expect } from 'vitest';
import { buildMessage, type MessageDraft } from '../../src/core/radio/radio-message';
import { seconds } from '../../src/core/units/time';

describe('radio message section', () => {
  it('carries the section when provided', () => {
    const draft: MessageDraft = {
      type: 'PILOT_REQUEST',
      from: 'JAL123',
      to: 'Sakura Ground',
      text: 'requesting pushback',
      atSeconds: seconds(0),
      section: 'GROUND',
    };

    const message = buildMessage('m1', draft);
    expect(message.section).toBe('GROUND');
  });

  it('omits the section when not provided', () => {
    const draft: MessageDraft = {
      type: 'PILOT_REQUEST',
      from: 'JAL123',
      to: 'Sakura Ground',
      text: 'requesting pushback',
      atSeconds: seconds(0),
    };

    const message = buildMessage('m2', draft);
    expect(message.section).toBeUndefined();
  });
});
