import { speakCallsign } from '../../core/radio/phraseology';
import type { RadioMessage } from '../../core/radio/radio-message';
import type {
  SpeechOutput,
  SpeechSynthesisLike,
  UtteranceFactory,
} from '../../core/radio/speech-output';
import { sharedNeuralTts, type NeuralTtsClient } from './neural-tts';
import {
  playVhfTransmission,
  selectNeuralVoice,
  type ActiveVhfTransmission,
} from './vhf-radio-dsp';

/** Keep fast-forward from building up minutes of stale radio traffic. */
export const MAX_SPEECH_QUEUE = 6;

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
  return message.text.replace(/\b(?:[0-9][A-Z]|[A-Z]{2,5})\d{1,4}[A-Z]?\b/g, (token) =>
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
 * On-the-fly Neural TTS radio synthesizer with Web Audio VHF airband DSP.
 *
 * Pre-synthesizes hovered clearances and upcoming pilot reports in the background,
 * plays synthesized waveforms through a 310–3,200 Hz VHF radio filter with PTT
 * click and squelch tail, and seamlessly falls back to Web Speech while weights
 * cache or on browsers without WebGPU.
 */
export class NeuralRadioSpeech implements SpeechOutput {
  private readonly queue: RadioMessage[] = [];
  private active: object | null = null;
  private activeVhf: ActiveVhfTransmission | null = null;
  private watchdog: ReturnType<typeof setTimeout> | undefined;
  private options: BrowserRadioVoiceOptions = DEFAULT_VOICE_OPTIONS;
  private audioContext: AudioContext | null = null;

  constructor(
    private readonly fallback: BrowserRadioSpeech | null,
    private readonly neural: NeuralTtsClient,
    private readonly makeContext: () => AudioContext | null = () =>
      typeof AudioContext === 'undefined' ? null : new AudioContext(),
  ) {}

  get isSpeaking(): boolean {
    return this.active !== null || this.fallback?.isSpeaking === true;
  }

  get engineStatus(): 'webgpu' | 'loading' | 'fallback' {
    if (this.useBrowserOnly()) return 'fallback';
    if (this.neural.status === 'ready') return 'webgpu';
    if (this.neural.status === 'loading') return 'loading';
    return 'fallback';
  }

  private useBrowserOnly(): boolean {
    return this.options.towerVoice === 'browser';
  }

  setOptions(options: Partial<BrowserRadioVoiceOptions>): void {
    this.options = { ...this.options, ...options };
    this.fallback?.setOptions(options);
    this.activeVhf?.setVolume(this.options.volume);
    if (!this.options.muted && this.options.volume > 0 && !this.useBrowserOnly()) {
      void this.neural.ensureLoaded();
    }
    if (this.options.muted) this.cancel();
  }

  /** Pre-synthesize an upcoming transmission into the LRU cache without playing it. */
  prefetch(message: RadioMessage): void {
    if (this.options.muted || this.options.volume <= 0 || this.useBrowserOnly()) return;
    if (this.neural.status !== 'ready' && this.neural.status !== 'loading') {
      void this.neural.ensureLoaded();
      return;
    }
    const controller = message.type === 'CONTROLLER_INSTRUCTION';
    const callsign = controller ? message.to : message.from;
    const voice = selectNeuralVoice(
      controller,
      callsign,
      this.options.towerVoice,
      this.options.pilotVoice,
    );
    const text = radioSpeechText(message);
    if (!this.neural.getCached(text, voice)) {
      void this.neural.synthesize(text, voice, false);
    }
  }

  speak(message: RadioMessage): void {
    if (this.options.muted || this.options.volume <= 0) return;
    if (this.queue.length >= MAX_SPEECH_QUEUE) this.queue.shift();
    this.queue.push(message);
    this.drainQueue();
  }

  replay(message: RadioMessage): void {
    this.cancel();
    this.speak(message);
  }

  private getContext(): AudioContext | null {
    if (this.audioContext) {
      if (this.audioContext.state === 'suspended') {
        void this.audioContext.resume().catch(() => {});
      }
      return this.audioContext;
    }
    try {
      this.audioContext = this.makeContext();
      return this.audioContext;
    } catch {
      return null;
    }
  }

  private drainQueue(): void {
    if (this.active !== null) return;
    const message = this.queue.shift();
    if (!message) return;
    const token = {};
    this.active = token;
    void this.play(message, token);
  }

  private async play(message: RadioMessage, token: object): Promise<void> {
    if (this.useBrowserOnly()) {
      this.playFallback(message, token);
      return;
    }
    const controller = message.type === 'CONTROLLER_INSTRUCTION';
    const callsign = controller ? message.to : message.from;
    const voice = selectNeuralVoice(
      controller,
      callsign,
      this.options.towerVoice,
      this.options.pilotVoice,
    );
    const text = radioSpeechText(message);

    // If weights are still downloading on first visit, warm up in background and
    // avoid stalling live ATC gameplay by speaking immediately via fallback.
    let pcm = this.neural.getCached(text, voice) ?? null;
    if (!pcm) {
      if (this.neural.status === 'ready') {
        pcm = await this.neural.synthesize(text, voice, true);
      } else {
        void this.neural.ensureLoaded();
      }
    }
    if (this.active !== token) return;

    const ctx = pcm ? this.getContext() : null;
    if (!pcm || !ctx) {
      this.playFallback(message, token);
      return;
    }

    const done = (): void => {
      if (this.active !== token) return;
      clearTimeout(this.watchdog);
      this.activeVhf = null;
      this.active = null;
      this.drainQueue();
    };

    try {
      const rate = Math.min(1.25, Math.max(0.75, this.options.rate));
      const expectedMs = (pcm.length / this.neural.sampleRate / rate) * 1000 + 1400;
      this.watchdog = setTimeout(done, Math.max(2500, expectedMs));
      this.activeVhf = playVhfTransmission(ctx, pcm, this.neural.sampleRate, {
        volume: this.options.volume,
        rate,
        controller,
        callsign,
        onEnded: done,
      });
    } catch {
      this.playFallback(message, token);
    }
  }

  private playFallback(message: RadioMessage, token: object): void {
    if (!this.fallback) {
      this.active = null;
      this.drainQueue();
      return;
    }
    this.fallback.replay(message);
    const check = (): void => {
      if (this.active !== token) return;
      if (!this.fallback?.isSpeaking) {
        this.active = null;
        this.drainQueue();
        return;
      }
      this.watchdog = setTimeout(check, 120);
    };
    this.watchdog = setTimeout(check, 120);
  }

  cancel(): void {
    this.queue.length = 0;
    this.active = null;
    clearTimeout(this.watchdog);
    this.activeVhf?.stop();
    this.activeVhf = null;
    this.fallback?.cancel();
  }
}

export type RecordedRadioSpeech = NeuralRadioSpeech;

function createBrowserRadioSpeech(): BrowserRadioSpeech | null {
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
  const voices = englishVoices();
  return new BrowserRadioSpeech(speechSynthesisLike, createUtterance, voices);
}

/** Create the real-time Neural TTS + VHF radio speech output with Web Speech fallback. */
export function createRadioSpeech(): NeuralRadioSpeech | null {
  if (typeof window === 'undefined') return null;
  const fallback = createBrowserRadioSpeech();
  return new NeuralRadioSpeech(fallback, sharedNeuralTts());
}
