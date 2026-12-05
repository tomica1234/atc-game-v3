/**
 * Speech output abstraction.
 *
 * The simulation must never touch the Web Speech API directly: that would make the
 * core non-deterministic, untestable in Node, and dependent on a browser feature that
 * may not exist. Instead the core defines this interface and emits messages; the
 * presentation layer supplies an implementation.
 *
 * Three implementations are provided:
 *
 * - SilentSpeechOutput: records what would have been spoken. Used by tests and by
 *   headless runs. Always available.
 * - BrowserSpeechOutput: uses window.speechSynthesis. Lives in the presentation layer,
 *   not here, so core stays environment-free.
 * - A text-only mode is simply SilentSpeechOutput plus rendering the message log.
 */

import type { RadioMessage } from './radio-message';

/** User-selectable speech options. */
export interface SpeechOptions {
  /** Speak controller instructions aloud. */
  readonly speakController: boolean;
  /** Speak pilot transmissions aloud. */
  readonly speakPilots: boolean;
  /** Speaking rate, 0.5 to 2. */
  readonly rate: number;
  /** Pitch, 0 to 2. */
  readonly pitch: number;
  /** Volume, 0 to 1. */
  readonly volume: number;
}

/** Defaults matching docs/RADIO_SPEC.md §5.3. */
export const DEFAULT_SPEECH_OPTIONS: SpeechOptions = {
  speakController: true,
  speakPilots: true,
  rate: 1,
  pitch: 1,
  volume: 1,
};

/** Something that can speak radio messages. */
export interface SpeechOutput {
  /** Speak a message, or ignore it per the options. */
  speak(message: RadioMessage): void;
  /** Stop any speech in progress. */
  cancel(): void;
  /** True when speech is currently active. */
  readonly isSpeaking: boolean;
}

/** A recorded transmission, for tests and headless runs. */
export interface SpokenRecord {
  readonly messageId: string;
  readonly text: string;
  readonly from: string;
  readonly to: string;
}

/**
 * Speech output that records instead of speaking.
 *
 * This is the default in tests and any headless context. It also serves as the
 * fallback when a browser lacks speech synthesis: the game remains fully playable with
 * text alone, which matters for accessibility as well as for environments without audio.
 */
export class SilentSpeechOutput implements SpeechOutput {
  private readonly spoken: SpokenRecord[] = [];
  private readonly options: SpeechOptions;

  constructor(options: SpeechOptions = DEFAULT_SPEECH_OPTIONS) {
    this.options = options;
  }

  /** Everything recorded so far. */
  get records(): readonly SpokenRecord[] {
    return [...this.spoken];
  }

  get isSpeaking(): boolean {
    return false;
  }

  speak(message: RadioMessage): void {
    // Respect the user's preference: a player who muted pilot chatter should not have
    // it recorded either, or the log would disagree with what they heard.
    if (!this.shouldSpeak(message)) return;

    this.spoken.push({
      messageId: message.id,
      text: message.text,
      from: message.from,
      to: message.to,
    });
  }

  cancel(): void {
    // Nothing to cancel.
  }

  /** Discard the record, for a reset. */
  clear(): void {
    this.spoken.length = 0;
  }

  /** Whether this message should be spoken given the options. */
  private shouldSpeak(message: RadioMessage): boolean {
    const isController = message.type === 'CONTROLLER_INSTRUCTION';

    if (isController) return this.options.speakController;
    return this.options.speakPilots;
  }
}

/** Options for a browser-backed speech output. */
export interface BrowserSpeechOptions extends SpeechOptions {
  /** Preferred voice language tag, e.g. "en-US". */
  readonly lang?: string;
}

/**
 * The subset of the Web Speech API this module needs.
 *
 * Declared structurally so the presentation layer can pass its own synthesis object
 * without this module importing DOM types, which would break headless type-checking.
 */
export interface SpeechSynthesisLike {
  speak(utterance: unknown): void;
  cancel(): void;
  readonly speaking: boolean;
}

/** An utterance factory matching the browser's constructor signature. */
export type UtteranceFactory = (text: string) => unknown;

/**
 * Speech output backed by a synthesis implementation.
 *
 * Takes its dependencies as parameters rather than reaching for globals, so it can be
 * tested with a fake synthesis object and used in any environment that provides one.
 */
export class InjectedSpeechOutput implements SpeechOutput {
  private readonly synthesis: SpeechSynthesisLike;
  private readonly createUtterance: UtteranceFactory;
  private readonly options: BrowserSpeechOptions;

  constructor(
    synthesis: SpeechSynthesisLike,
    createUtterance: UtteranceFactory,
    options: BrowserSpeechOptions = DEFAULT_SPEECH_OPTIONS,
  ) {
    this.synthesis = synthesis;
    this.createUtterance = createUtterance;
    this.options = options;
  }

  get isSpeaking(): boolean {
    return this.synthesis.speaking;
  }

  speak(message: RadioMessage): void {
    const isController = message.type === 'CONTROLLER_INSTRUCTION';

    if (isController ? !this.options.speakController : !this.options.speakPilots) {
      return;
    }

    this.synthesis.speak(this.createUtterance(message.text));
  }

  cancel(): void {
    this.synthesis.cancel();
  }
}

/**
 * Choose a speech output, falling back to text when synthesis is unavailable.
 *
 * Returns null when no synthesis implementation was supplied, which the caller
 * interprets as "text only". The game never depends on speech being available.
 */
export function resolveSpeechOutput(
  synthesis: SpeechSynthesisLike | null,
  createUtterance: UtteranceFactory | null,
  options: BrowserSpeechOptions = DEFAULT_SPEECH_OPTIONS,
): SpeechOutput {
  if (!synthesis || !createUtterance) {
    return new SilentSpeechOutput(options);
  }

  return new InjectedSpeechOutput(synthesis, createUtterance, options);
}
