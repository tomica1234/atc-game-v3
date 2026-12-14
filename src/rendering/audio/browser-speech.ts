import { speakCallsign } from '../../core/radio/phraseology';
import type { RadioMessage } from '../../core/radio/radio-message';
import type {
  SpeechOutput,
  SpeechSynthesisLike,
  UtteranceFactory,
} from '../../core/radio/speech-output';

/** Keep fast-forward from building up minutes of stale radio traffic. */
export const MAX_SPEECH_QUEUE = 4;

export interface BrowserRadioVoiceOptions {
  readonly muted: boolean;
  readonly volume: number;
  readonly rate: number;
  readonly towerVoice?: string;
  readonly pilotVoice?: string;
}

export const DEFAULT_VOICE_OPTIONS: BrowserRadioVoiceOptions = {
  muted: false,
  volume: 1,
  rate: 0.9,
};

function voiceIndexFor(callsign: string, voiceCount: number): number {
  let hash = 0;
  for (const letter of callsign) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return hash % voiceCount;
}

/** Expand callsigns for speech while preserving their short form in the log and flight strips. */
export function radioSpeechText(message: RadioMessage): string {
  return message.text.replace(/\b[A-Z]{2,5}\d{1,4}[A-Z]?\b/g, (token) =>
    token === message.from || token === message.to ? speakCallsign(token) : token,
  );
}

export function englishVoices(
  initial: readonly SpeechSynthesisVoice[] = [],
): SpeechSynthesisVoice[] {
  let voices = initial;
  try {
    const available = globalThis.speechSynthesis?.getVoices();
    if (available?.length) voices = available;
  } catch {
    // The initial list is still usable if a browser cannot refresh it.
  }

  // macOS exposes novelty effects as ordinary English voices through Web Speech.
  const effects =
    /^(albert|bad news|bahh|bells|boing|bubbles|cellos|wobble|fred|good news|jester|junior|kathy|organ|ralph|superstar|trinoids|whisper|zarvox|grandma|grandpa|rocko|reed|shelley|eddy|flo|sandy)(?:$|\s*\()/i;
  const quality = (voice: SpeechSynthesisVoice): number => {
    const enhanced = /premium|enhanced|natural|neural/i.test(voice.name);
    const locale = /^(en-US|en-GB)$/i.test(voice.lang);
    return (
      Number(enhanced) * 8 +
      Number(locale) * 4 +
      Number(voice.default) * 2 +
      Number(voice.localService)
    );
  };

  return voices
    .filter((voice) => /^en(?:[-_]|$)/i.test(voice.lang) && !effects.test(voice.name.trim()))
    .sort((a, b) => quality(b) - quality(a) || a.name.localeCompare(b.name));
}

export function voiceKey(v: SpeechSynthesisVoice): string {
  return v.voiceURI || v.lang + ' / ' + v.name;
}

export function selectRadioVoice(
  voices: readonly SpeechSynthesisVoice[],
  controller: boolean,
  callsign: string,
  options: Pick<BrowserRadioVoiceOptions, 'towerVoice' | 'pilotVoice'>,
): SpeechSynthesisVoice | undefined {
  const find = (key?: string): SpeechSynthesisVoice | undefined =>
    key ? voices.find((v) => voiceKey(v) === key) : undefined;
  const tower = find(options.towerVoice) ?? voices[0];
  if (controller) return tower;
  const chosen = find(options.pilotVoice);
  if (chosen) return chosen;
  const alternatives = voices.filter((v) => v !== tower);
  // Use a small pool of clear voices. Avoid assigning an obscure low-quality
  // system effect to one particular flight when many voices are installed.
  const enhanced = alternatives.filter((v) => /premium|enhanced|natural|neural/i.test(v.name));
  const pool = enhanced.length ? enhanced : alternatives.slice(0, 4);
  return pool.length ? pool[voiceIndexFor(callsign, pool.length)] : tower;
}

export class BrowserRadioSpeech implements SpeechOutput {
  private readonly queue: RadioMessage[] = [];
  private active: object | null = null;
  private watchdog: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly synthesis: SpeechSynthesisLike | null,
    private readonly createUtterance: UtteranceFactory | null,
    private readonly voices: readonly SpeechSynthesisVoice[],
    private options: BrowserRadioVoiceOptions = DEFAULT_VOICE_OPTIONS,
  ) {}

  get isSpeaking(): boolean {
    return this.active !== null;
  }

  setOptions(options: Partial<BrowserRadioVoiceOptions>): void {
    this.options = { ...this.options, ...options };
    if (this.options.muted) this.cancel();
  }

  speak(message: RadioMessage): void {
    if (this.options.muted || !this.synthesis || !this.createUtterance) return;
    if (this.queue.length >= MAX_SPEECH_QUEUE) this.queue.shift();
    this.queue.push(message);
    this.drainQueue();
  }

  /** User-initiated replay takes precedence over waiting traffic. */
  replay(message: RadioMessage): void {
    this.cancel();
    this.speak(message);
  }

  private drainQueue(): void {
    if (this.active !== null || !this.synthesis || !this.createUtterance) return;
    const message = this.queue.shift();
    if (!message) return;

    const text = radioSpeechText(message);
    const token = {};
    this.active = token;
    const done = (): void => {
      if (this.active !== token) return;
      this.active = null;
      clearTimeout(this.watchdog);
      this.drainQueue();
    };

    try {
      const utterance = this.createUtterance(text) as SpeechSynthesisUtterance;
      const controller = message.type === 'CONTROLLER_INSTRUCTION';
      const voice = selectRadioVoice(
        englishVoices(this.voices),
        controller,
        message.from,
        this.options,
      );
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang ?? 'en-US';
      utterance.pitch = controller ? 0.94 : 1.02;
      utterance.volume = this.options.volume;
      utterance.rate = Math.min(2, Math.max(0.5, this.options.rate + (controller ? 0 : 0.04)));
      utterance.onend = done;
      utterance.onerror = done;

      // Some platforms omit both events on audio-device or synthesis failure.
      this.watchdog = setTimeout(
        () => {
          if (this.active !== token) return;
          this.active = null;
          this.cancelSynthesis();
          this.drainQueue();
        },
        Math.max(15000, text.length * 130),
      );
      this.synthesis.speak(utterance);
    } catch {
      done();
    }
  }

  cancel(): void {
    this.queue.length = 0;
    this.active = null;
    clearTimeout(this.watchdog);
    this.cancelSynthesis();
  }

  private cancelSynthesis(): void {
    try {
      this.synthesis?.cancel();
    } catch {
      // A failed audio device must not interrupt the simulation.
    }
  }
}

/**
 * Build the browser radio voice, or null when speech synthesis is unavailable.
 *
 * Voices load asynchronously in most browsers, so this reads whatever is present at startup and
 * leaves per-utterance selection to selectRadioVoice, using a new snapshot of the
 * list on every transmission. A missing API yields null and the game stays text-only.
 */
export function createRadioSpeech(): BrowserRadioSpeech | null {
  const synth = typeof window !== 'undefined' ? (window.speechSynthesis ?? null) : null;
  if (synth === null) return null;

  const speechSynthesisLike: SpeechSynthesisLike = {
    speak: (u) => synth.speak(u as SpeechSynthesisUtterance),
    cancel: () => synth.cancel(),
    get speaking() {
      return synth.speaking;
    },
  };

  const createUtterance: UtteranceFactory = (text) => new SpeechSynthesisUtterance(text);

  // The voice list is usually empty this early; the getter re-reads it per transmission.
  const voices = englishVoices();

  return new BrowserRadioSpeech(speechSynthesisLike, createUtterance, voices);
}
