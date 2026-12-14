/**
 * Tests for the browser radio voice.
 *
 * The Web Speech API is faked here: a synthesis object that records calls and an utterance
 * factory that produces inspectable objects. That keeps these tests deterministic and runnable
 * in Node, which the real API is not.
 */

import { describe, it, expect } from 'vitest';
import {
  BrowserRadioSpeech,
  MAX_SPEECH_QUEUE,
  type BrowserRadioVoiceOptions,
} from '../../src/rendering/audio/browser-speech';
import type { RadioMessage } from '../../src/core/radio/radio-message';
import { seconds } from '../../src/core/units/time';

/** A synthesis object that records what was spoken. */
class FakeSynthesis {
  readonly spoken: unknown[] = [];
  speaking = false;

  speak(utterance: unknown): void {
    this.spoken.push(utterance);
  }

  cancel(): void {
    this.speaking = false;
  }
}

/** Build a minimal radio message. */
function makeMessage(overrides: Partial<RadioMessage> = {}): RadioMessage {
  return {
    id: 'msg-1',
    atSeconds: seconds(0),
    type: 'CONTROLLER_INSTRUCTION',
    from: 'TWR',
    to: 'JAL123',
    text: 'Japan Airlines 123, cleared for takeoff runway two seven.',
    priority: 'NORMAL',
    acknowledged: false,
    ...overrides,
  };
}

function makeSpeech(options: Partial<BrowserRadioVoiceOptions> = {}): {
  speech: BrowserRadioSpeech;
  synthesis: FakeSynthesis;
} {
  const synthesis = new FakeSynthesis();
  const speech = new BrowserRadioSpeech(
    {
      speak: (u) => synthesis.speak(u),
      cancel: () => synthesis.cancel(),
      get speaking() {
        return synthesis.speaking;
      },
    },
    (text) => ({ text }),
    [],
    { muted: false, volume: 1, rate: 0.9, ...options },
  );
  return { speech, synthesis };
}

describe('BrowserRadioSpeech', () => {
  it('uses a clear English voice and expands the airline callsign', () => {
    const synthesis = new FakeSynthesis();
    const enhanced = { name: 'Samantha (Enhanced)', lang: 'en-US', localService: true };
    const effects = { name: 'Whisper', lang: 'en-US', localService: true };
    const japanese = { name: 'Kyoko', lang: 'ja-JP', localService: true };
    const speech = new BrowserRadioSpeech(synthesis, (text) => ({ text }), [
      japanese,
      effects,
      enhanced,
    ] as SpeechSynthesisVoice[]);
    try {
      speech.speak(makeMessage({ text: 'JAL123, runway two seven, cleared for takeoff.' }));
      expect(synthesis.spoken[0]).toMatchObject({
        text: 'Japan Air one two three, runway two seven, cleared for takeoff.',
        voice: enhanced,
        lang: 'en-US',
        volume: 1,
        pitch: 0.94,
        rate: 0.9,
      });
      speech.replay(
        makeMessage({
          from: 'ANA909',
          to: 'Osaka Tower',
          type: 'PILOT_READBACK',
          text: 'Runway three two left, cleared to land, ANA909.',
        }),
      );
      expect(synthesis.spoken[1]).toMatchObject({
        text: 'Runway three two left, cleared to land, All Nippon niner zero niner.',
        voice: enhanced,
      });
    } finally {
      speech.cancel();
    }
  });

  it('starts the next message on completion and drops only the oldest waiting traffic', () => {
    const { speech, synthesis } = makeSpeech();
    try {
      for (let i = 0; i < MAX_SPEECH_QUEUE + 2; i++) {
        speech.speak(makeMessage({ id: `msg-${i}`, text: `message number ${i}` }));
      }
      expect(synthesis.spoken).toHaveLength(1);
      const first = synthesis.spoken[0] as { onend(): void };
      first.onend();
      expect(synthesis.spoken[1]).toMatchObject({ text: 'message number 2' });
      speech.cancel();
      first.onend();
      expect(speech.isSpeaking).toBe(false);
      expect(synthesis.spoken).toHaveLength(2);
    } finally {
      speech.cancel();
    }
  });

  it('speaks nothing when muted', () => {
    const { speech, synthesis } = makeSpeech({ muted: true });

    speech.speak(makeMessage());

    // Muted output must not reach the synthesiser.
    return Promise.resolve().then(() => {
      expect(synthesis.spoken).toHaveLength(0);
    });
  });

  it('cancel clears the queue without throwing', () => {
    const { speech } = makeSpeech();

    speech.speak(makeMessage());
    expect(() => speech.cancel()).not.toThrow();
  });

  it('setOptions toggles mute at runtime', () => {
    const { speech, synthesis } = makeSpeech();

    speech.setOptions({ muted: true });
    speech.speak(makeMessage());

    return Promise.resolve().then(() => {
      expect(synthesis.spoken).toHaveLength(0);
    });
  });

  it('survives a synthesis object that throws', () => {
    const throwingSynthesis = {
      speak: () => {
        throw new Error('synthesis unavailable');
      },
      cancel: () => {},
      speaking: false,
    };

    const speech = new BrowserRadioSpeech(throwingSynthesis, (text) => ({ text }), []);

    expect(() => speech.speak(makeMessage())).not.toThrow();
  });

  it('works with no synthesis at all (text-only fallback)', () => {
    const speech = new BrowserRadioSpeech(null, null, []);

    expect(() => speech.speak(makeMessage())).not.toThrow();
    expect(speech.isSpeaking).toBe(false);
  });
});

it('keeps explicit controller and pilot voices and falls back gracefully when a choice disappears', () => {
  const synth = new FakeSynthesis();
  const voices = ['Whisper (English)', 'Daniel', 'Samantha (Enhanced)', 'Ava (Premium)'].map(
    (name) => ({ voiceURI: name, name, lang: 'en-US', localService: true }),
  ) as SpeechSynthesisVoice[];
  const speech = new BrowserRadioSpeech(synth, (text) => ({ text }), voices);
  try {
    speech.setOptions({ towerVoice: 'Daniel', pilotVoice: 'Samantha (Enhanced)', rate: 0.89 });
    speech.speak(makeMessage({ type: 'CONTROLLER_INSTRUCTION' }));
    expect(synth.spoken[0]).toMatchObject({ voice: voices[1], rate: 0.89, pitch: 0.94 });
    speech.replay(makeMessage({ type: 'PILOT_READBACK', from: 'ANA202' }));
    expect(synth.spoken[1]).toMatchObject({ voice: voices[2] });
    speech.setOptions({ towerVoice: 'removed', pilotVoice: 'Whisper (English)' });
    speech.replay(makeMessage({ type: 'CONTROLLER_INSTRUCTION' }));
    expect(synth.spoken[2]).toMatchObject({ voice: voices[3] });
    speech.replay(makeMessage({ type: 'PILOT_REQUEST', from: 'ANA202' }));
    expect(synth.spoken[3]).toMatchObject({ voice: voices[2] });
  } finally {
    speech.cancel();
  }
});
