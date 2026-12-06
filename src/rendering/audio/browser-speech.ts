/**
 * Browser-backed speech output for the air radio.
 *
 * Lives in the presentation layer so the simulation core never touches `window`. Uses the
 * Web Speech API when available and degrades to silence when it is not — the game stays fully
 * playable with text alone, which matters both for environments without audio and for players
 * who prefer to read.
 *
 * Design constraints from docs/RADIO_SPEC.md §5:
 *
 * - Controller and pilot voices are distinct (different pitch and voice selection).
 * - Each aircraft gets a stable voice derived from its callsign, so JAL123 always sounds
 *   like the same aircraft within a session.
 * - A queue cap prevents audio backlog at high time scales: at x10 the radio produces
 *   messages far faster than they can be spoken, and an uncapped queue would lag minutes
 *   behind and then burst through stale transmissions after pausing.
 * - Radio static is synthesised with the Web Audio API (no asset files) and plays briefly
 *   before each transmission, which is what makes speech read as radio rather than TTS.
 */

import type { RadioMessage } from '../../core/radio/radio-message';
import type {
  SpeechOutput,
  SpeechSynthesisLike,
  UtteranceFactory,
} from '../../core/radio/speech-output';

/** How many transmissions may wait to be spoken before the oldest is dropped. */
export const MAX_SPEECH_QUEUE = 4;

/** Options controlling browser speech behaviour. */
export interface BrowserRadioVoiceOptions {
  /** Master mute. When true nothing is spoken and no static plays. */
  readonly muted: boolean;
  /** Volume, 0 to 1. */
  readonly volume: number;
  /** Speaking rate for pilot voices. */
  readonly rate: number;
}

export const DEFAULT_VOICE_OPTIONS: BrowserRadioVoiceOptions = {
  muted: false,
  volume: 0.9,
  rate: 1.05,
};

/** Pitch multipliers per speaker class. Pilots sit higher than the controller by design. */
const CONTROLLER_PITCH = 0.85;
const PILOT_PITCH = 1.15;

/**
 * Deterministic voice index for a callsign, so one aircraft keeps one voice.
 *
 * Hashes the string rather than using a random pick: two runs of the same scenario must sound
 * the same, and a player who notices JAL123 changed voice between reloads deserves an explanation.
 */
function voiceIndexFor(callsign: string, voiceCount: number): number {
  let hash = 0;
  for (let i = 0; i < callsign.length; i++) {
    hash = (hash * 31 + callsign.charCodeAt(i)) >>> 0;
  }
  return voiceCount === 0 ? 0 : hash % voiceCount;
}

/**
 * Speech output using window.speechSynthesis plus a Web Audio static bed.
 *
 * Every browser call is wrapped: a synthesis implementation that throws (Safari intermittently,
 * or when the audio device disappears) must not take the game loop with it.
 */
export class BrowserRadioSpeech implements SpeechOutput {
  private readonly synthesis: SpeechSynthesisLike | null;
  private readonly createUtterance: UtteranceFactory | null;
  private readonly voices: readonly SpeechSynthesisVoice[];
  private options: BrowserRadioVoiceOptions;

  /** Messages waiting to be spoken, oldest first. */
  private readonly queue: RadioMessage[] = [];

  private audioContext: AudioContext | null = null;
  private speaking = false;

  constructor(
    synthesis: SpeechSynthesisLike | null,
    createUtterance: UtteranceFactory | null,
    voices: readonly SpeechSynthesisVoice[],
    options: BrowserRadioVoiceOptions = DEFAULT_VOICE_OPTIONS,
  ) {
    this.synthesis = synthesis;
    this.createUtterance = createUtterance;
    this.voices = voices;
    this.options = options;
  }

  get isSpeaking(): boolean {
    return this.speaking || (this.synthesis?.speaking ?? false);
  }

  /** Replace the voice options, e.g. after the player toggles mute. */
  setOptions(options: Partial<BrowserRadioVoiceOptions>): void {
    this.options = { ...this.options, ...options };
    if (this.options.muted) this.cancel();
  }

  speak(message: RadioMessage): void {
    if (this.options.muted) return;
    if (!this.synthesis || !this.createUtterance) return;

    // Queue cap: drop the oldest waiting message rather than growing without bound. At x10 the
    // radio outpaces speech by an order of magnitude; without this the queue lags minutes behind
    // and then dumps stale transmissions after a pause.
    if (this.queue.length >= MAX_SPEECH_QUEUE) this.queue.shift();
    this.queue.push(message);

    this.drainQueue();
  }

  /** Speak queued messages while the synthesiser is idle. */
  private drainQueue(): void {
    if (this.speaking) return;
    const next = this.queue.shift();
    if (!next || !this.synthesis || !this.createUtterance) return;

    // Capture the narrowed values: the closure below would otherwise see them as possibly null.
    const synthesis = this.synthesis;
    const createUtterance = this.createUtterance;

    this.speaking = true;

    // Radio static first, then speech: the static is what marks a transmission as radio.
    this.playStatic(() => {
      try {
        const utterance = createUtterance(next.text);
        this.configureUtterance(utterance, next);
        synthesis.speak(utterance);

        // The browser fires no reliable completion event across engines, so the queue advances
        // on a timer sized to the text. A wrong estimate is tolerable: the cap drops stragglers.
        const estimatedMs = Math.min(8000, 900 + next.text.length * 55);
        window.setTimeout(() => {
          this.speaking = false;
          this.drainQueue();
        }, estimatedMs);
      } catch {
        // A throwing synthesis must not stop the game. Fall back to the next message.
        this.speaking = false;
        this.drainQueue();
      }
    });
  }

  /** Apply voice selection and pitch so controller and pilots sound different. */
  private configureUtterance(utterance: unknown, message: RadioMessage): void {
    const u = utterance as Record<string, unknown>;

    // Most browsers deliver the voice list asynchronously; an empty array at startup is normal.
    // Re-reading per transmission means a late-arriving list is used from the next message on.
    const voices = this.readVoices();

    const isController = message.type === 'CONTROLLER_INSTRUCTION';

    if (isController) {
      // Prefer an English voice for the controller; fall back to whatever exists.
      const english = voices.find((v) => v.lang.startsWith('en'));
      if (english) u['voice'] = english;
      u['pitch'] = CONTROLLER_PITCH;
    } else {
      // Each aircraft keeps a stable voice derived from its callsign.
      const index = voiceIndexFor(message.from, voices.length);
      const voice = voices[index];
      if (voice) u['voice'] = voice;
      u['pitch'] = PILOT_PITCH;
    }

    u['volume'] = this.options.volume;
    u['rate'] = this.options.rate;
    u['lang'] = 'en-US';
  }

  /** Current voice list, falling back to the one supplied at construction. */
  private readVoices(): readonly SpeechSynthesisVoice[] {
    try {
      const live = window.speechSynthesis?.getVoices();
      return live && live.length > 0 ? live : this.voices;
    } catch {
      return this.voices;
    }
  }

  /**
   * Play a short burst of synthesised static, then call `done`.
   *
   * Generated with an AudioBuffer rather than shipped as a file: the project has no asset
   * pipeline, and white noise needs none. When Web Audio is unavailable the callback fires
   * immediately and speech proceeds without the static bed.
   */
  private playStatic(done: () => void): void {
    try {
      this.audioContext ??= new AudioContext();
      const ctx = this.audioContext;

      const durationS = 0.12;
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * durationS), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        // Amplitude-modulated noise reads as radio hiss rather than a flat buzz.
        const envelope = Math.sin((Math.PI * i) / data.length);
        data[i] = (Math.random() * 2 - 1) * envelope * 0.12 * this.options.volume;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = done;
      source.start();
    } catch {
      done();
    }
  }

  cancel(): void {
    this.queue.length = 0;
    this.speaking = false;
    try {
      this.synthesis?.cancel();
    } catch {
      // Cancellation failures are not worth surfacing.
    }
  }
}
